// Copied from polyfills/events/grok-bot/worker/src/mcp-client.ts by sync-shared.mjs. Edit the original.
// SEP-3415 Streamable HTTP MCP Events client for Cloudflare Workers.
// Handles MCP 2026-07-28 (`server/discover` + `_meta` + `Mcp-Method`) and legacy `initialize` + `Mcp-Session-Id`,
// JSON and SSE responses, routing headers (Mcp-Name / Mcp-Param-*), manual redirect refusal, and pre-standard servers.

import { bytesToBase64 } from './crypto.ts';

export const EVENTS_EXTENSION = 'io.modelcontextprotocol/events';
const FIRST_REVISION = '2026-07-28';
const CLIENT_INFO = { name: 'mcp-events-grok-bot', version: '0.1.0' };
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20000;
/** How much of a server's list is kept to show, and how far a named event type is looked for past it. */
const MAX_TYPES = 200;
const MAX_LIST_PAGES = 20;
const MAX_FIND_PAGES = 100;

export type DeliveryMode = 'poll' | 'push' | 'webhook';

export type HeaderDeclaration = { path: string[]; header: string };

export type EventType = {
    name: string;
    description?: string;
    delivery: DeliveryMode[];
    inputSchema?: unknown;
    payloadSchema?: unknown;
    headers: HeaderDeclaration[];
};

export type UpstreamServerConfig = {
    url: string;
    bearer?: string;
    headers?: Record<string, string>;
};

export type Occurrence = {
    eventId: string;
    name: string;
    timestamp: string;
    data?: Record<string, unknown>;
    cursor?: string | null;
};

export type SessionInfo = {
    mode: 'v2026' | 'v2025';
    sessionId?: string;
    protocolVersion: string;
    declaration?: 'extensions' | 'pre-standard';
    outsideTheSpec?: string;
};

const V2026_META = {
    'io.modelcontextprotocol/protocolVersion': FIRST_REVISION,
    'io.modelcontextprotocol/clientCapabilities': { extensions: { [EVENTS_EXTENSION]: {} } },
    'io.modelcontextprotocol/clientInfo': CLIENT_INFO
};

const CODES: Record<number, string> = {
    [-32020]: 'the routing headers did not match',
    [-32023]: 'not found',
    [-32024]: 'forbidden',
    [-32025]: 'resource exhausted',
    [-32026]: 'not supported',
    [-32027]: 'the server could not reach or verify the webhook address',
    [-32600]: 'invalid request',
    [-32601]: 'method not found',
    [-32602]: 'invalid parameters',
    [-32603]: 'internal error'
};

/** What a server's error code says, in the client's own words. The server's text is never repeated: it would reach a model. */
export function describeCode(code: number): string {
    return `the server answered error ${code}${CODES[code] ? ` (${CODES[code]})` : ''}`;
}

export class RpcError extends Error {
    readonly code: number;
    constructor(code: number) {
        super(describeCode(code));
        this.name = 'RpcError';
        this.code = code;
    }
}

export class HttpStatusError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
        super(message);
        this.name = 'HttpStatusError';
        this.status = status;
    }
}

class ProtocolError extends Error {}

export const EventsError = {
    NotFound: -32023,
    Forbidden: -32024,
    ResourceExhausted: -32025,
    Unsupported: -32026,
    CallbackEndpointError: -32027,
    HeaderMismatch: -32020
} as const;

export function validateEndpointUrl(raw: string, allowDevHttp: boolean, label = 'Endpoint URL'): URL {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new Error(`${label} is not a valid URL.`);
    }
    if (url.username || url.password || url.hash) {
        throw new Error(`${label} must not contain credentials or a URL fragment.`);
    }
    const devLoopback =
        allowDevHttp &&
        url.protocol === 'http:' &&
        (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    if (url.protocol !== 'https:' && !devLoopback) {
        throw new Error(`${label} must use https://.`);
    }
    return url;
}

export function preStandardPolicy(value: string | undefined): (server: string) => boolean {
    const v = (value ?? '').trim();
    if (v === '' || /^(on|1|true|yes|all)$/i.test(v)) return () => true;
    if (/^(off|0|false|no|none)$/i.test(v)) return () => false;
    const named = new Set(v.split(',').map((x) => x.trim()).filter(Boolean));
    return (server) => named.has(server);
}

// ---- SEP-3415 Routing Headers (Mcp-Name / Mcp-Param-*) -----------------------------

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_TYPES = new Set(['string', 'integer', 'boolean']);
const ELSEWHERE = ['items', 'additionalItems', 'prefixItems', 'contains', 'contentSchema', 'dependencies', 'additionalProperties', 'unevaluatedProperties', 'unevaluatedItems', 'propertyNames', 'patternProperties', 'dependentSchemas', 'oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else', '$defs', 'definitions'];
const KEYED = new Set(['patternProperties', 'dependentSchemas', 'dependencies', '$defs', 'definitions']);
const enc = new TextEncoder();

export function scanHeaders(inputSchema: unknown): { declarations: HeaderDeclaration[] } | { invalid: string } {
    const declarations: HeaderDeclaration[] = [];
    const seen = new Set<string>();
    let budget = 5000;
    const visit = (node: unknown, path: string[], reachable: boolean): string | undefined => {
        if (node === null || typeof node !== 'object') return undefined;
        if (--budget < 0) return 'schema too large';
        const schema = node as Record<string, unknown>;
        if ('x-mcp-header' in schema) {
            const at = path.join('.') || '(root)';
            const raw = schema['x-mcp-header'];
            if (!reachable || path.length === 0) return `${at}: x-mcp-header only allowed under properties`;
            if (typeof raw !== 'string' || !TOKEN.test(raw)) return `${at}: invalid header name`;
            if (typeof schema.type !== 'string' || !HEADER_TYPES.has(schema.type)) return `${at}: unsupported type`;
            if (seen.has(raw.toLowerCase())) return `${at}: duplicate header`;
            seen.add(raw.toLowerCase());
            declarations.push({ path, header: raw });
        }
        const properties = schema.properties;
        if (properties !== null && typeof properties === 'object') {
            for (const [key, child] of Object.entries(properties)) {
                const fault = visit(child, [...path, key], reachable);
                if (fault) return fault;
            }
        }
        for (const k of ELSEWHERE) {
            const sub = schema[k];
            if (sub === undefined) continue;
            const branches = Array.isArray(sub) ? sub : sub !== null && typeof sub === 'object' && KEYED.has(k) ? Object.values(sub) : [sub];
            for (const branch of branches) {
                const fault = visit(branch, [...path, `<${k}>`], false);
                if (fault) return fault;
            }
        }
        return undefined;
    };
    const fault = visit(inputSchema, [], true);
    return fault ? { invalid: fault } : { declarations };
}

function encodeHeaderValue(value: string): string {
    const plain = value.length > 0 && value === value.trim() && !(value.startsWith('=?base64?') && value.endsWith('?=')) && /^[\x20-\x7e]*$/.test(value);
    return plain ? value : `=?base64?${bytesToBase64(enc.encode(value))}?=`;
}

function asText(v: unknown): string | undefined {
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number' && Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))) return String(v);
    return undefined;
}

export function buildRoutingHeaders(eventName: string, args: unknown, declarations: HeaderDeclaration[] = []): Record<string, string> {
    const out: Record<string, string> = { 'Mcp-Name': encodeHeaderValue(eventName) };
    for (const d of declarations) {
        let v: unknown = args;
        for (const key of d.path) v = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined;
        const text = v === undefined || v === null ? undefined : asText(v);
        if (text !== undefined) out[`Mcp-Param-${d.header}`] = encodeHeaderValue(text);
    }
    return out;
}

// ---- Streamable HTTP JSON-RPC helper -----------------------------------------------

async function readTextCapped(res: Response, limit = MAX_RESPONSE_BYTES): Promise<string> {
    if (!res.body) return '';
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
            await reader.cancel();
            throw new Error('Upstream response exceeded size limit.');
        }
        chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
    }
    return new TextDecoder().decode(merged);
}

function extractMessages(contentType: string, raw: string): unknown[] {
    const ct = contentType.split(';')[0]!.trim().toLowerCase();
    const messages: unknown[] = [];
    if (ct === 'text/event-stream') {
        const blocks = raw.replace(/\r\n/g, '\n').split('\n\n');
        for (const block of blocks) {
            const dataLines = block
                .split('\n')
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trimStart());
            if (!dataLines.length) continue;
            const payload = dataLines.join('\n').trim();
            if (!payload || payload === '[DONE]') continue;
            try {
                messages.push(JSON.parse(payload));
            } catch {
                // ignore non-JSON SSE comments/keepalives
            }
        }
    } else if (raw.trim()) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) messages.push(...parsed);
        else messages.push(parsed);
    }
    return messages;
}

function tryExtractRpcError(contentType: string, raw: string, expectedId?: number): RpcError | null {
    try {
        const messages = extractMessages(contentType, raw);
        const match = messages.find((m) => {
            if (typeof m !== 'object' || m === null) return false;
            const rec = m as { id?: unknown; error?: unknown };
            if (!rec.error || typeof rec.error !== 'object') return false;
            return expectedId === undefined || rec.id === expectedId || rec.id === null || rec.id === undefined;
        }) as { error?: { code?: unknown } } | undefined;
        if (!match?.error) return null;
        const code = typeof match.error.code === 'number' ? match.error.code : -32000;
        return new RpcError(code);
    } catch {
        return null;
    }
}

function parseJsonRpcResponse(contentType: string, raw: string, expectedId: number): unknown {
    let messages: unknown[];
    try {
        messages = extractMessages(contentType, raw);
    } catch {
        throw new ProtocolError('Upstream returned invalid JSON.');
    }
    const match = messages.find((m) => typeof m === 'object' && m !== null && (m as { id?: unknown }).id === expectedId) as
        | { result?: unknown; error?: { code?: number } }
        | undefined;
    if (!match) throw new ProtocolError('Upstream returned no JSON-RPC response for request.');
    if (match.error) {
        const code = typeof match.error.code === 'number' ? match.error.code : -32000;
        throw new RpcError(code);
    }
    if (!('result' in match)) throw new ProtocolError('Upstream returned no JSON-RPC result.');
    return match.result;
}

export function isAuthenticatedServer(cfg: UpstreamServerConfig): boolean {
    if (cfg.bearer?.trim()) return true;
    return Object.keys(cfg.headers ?? {}).some((k) => /^(authorization|x-api-key|api-key|cookie)$/i.test(k));
}

function authHeaders(cfg: UpstreamServerConfig): Record<string, string> {
    const out: Record<string, string> = { ...(cfg.headers ?? {}) };
    if (cfg.bearer?.trim() && !Object.keys(out).some((k) => k.toLowerCase() === 'authorization')) {
        out.Authorization = 'Bearer ' + cfg.bearer.trim();
    }
    return out;
}

export class UpstreamMcpClient {
    readonly name: string;
    readonly cfg: UpstreamServerConfig;
    readonly allowPreStandard: boolean;
    readonly allowDevHttp: boolean;
    readonly #signal?: AbortSignal;
    #nextId = 1;
    session?: SessionInfo;

    constructor(name: string, cfg: UpstreamServerConfig, allowPreStandard: boolean, allowDevHttp = false, signal?: AbortSignal) {
        this.name = name;
        this.cfg = cfg;
        this.allowPreStandard = allowPreStandard;
        this.allowDevHttp = allowDevHttp;
        this.#signal = signal;
    }

    async #post(
        body: { id?: number; method: string; [k: string]: unknown },
        extraHeaders: Record<string, string> = {},
        expectResponse = true
    ): Promise<{ res: Response; raw: string }> {
        const url = validateEndpointUrl(this.cfg.url, this.allowDevHttp, `Upstream server "${this.name}" URL`);
        const headers: Record<string, string> = {
            ...authHeaders(this.cfg),
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...extraHeaders
        };
        if (this.session?.sessionId) headers['mcp-session-id'] = this.session.sessionId;
        if (this.session?.protocolVersion) headers['mcp-protocol-version'] = this.session.protocolVersion;

        // Manual redirect mode prevents Cloudflare Workers from forwarding Bearer/Cookie headers across origins.
        const res = await fetch(url.href, {
            method: 'POST',
            redirect: 'manual',
            headers,
            body: JSON.stringify(body),
            signal: this.#signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        if (res.status >= 300 && res.status < 400) {
            await res.body?.cancel();
            throw new HttpStatusError(res.status, `Upstream returned HTTP ${res.status} redirect; redirects are not followed.`);
        }
        if (!expectResponse) {
            await res.body?.cancel();
            return { res, raw: '' };
        }
        if (res.status === 401 || (res.status === 404 && this.session?.sessionId)) {
            await res.body?.cancel();
            throw new HttpStatusError(res.status, `HTTP ${res.status} from upstream MCP server`);
        }
        const raw = await readTextCapped(res);
        if (!res.ok) {
            const rpcErr = tryExtractRpcError(res.headers.get('content-type') ?? 'application/json', raw, body.id);
            if (rpcErr) throw rpcErr;
            throw new HttpStatusError(res.status, `HTTP ${res.status} from upstream MCP server`);
        }
        return { res, raw };
    }

    #inspectCapabilities(protocolVersion: string, caps: Record<string, unknown>): Pick<SessionInfo, 'declaration' | 'outsideTheSpec'> {
        const ext = (caps.extensions as Record<string, unknown> | undefined)?.[EVENTS_EXTENSION];
        const hasExt = typeof ext === 'object' && ext !== null && protocolVersion >= FIRST_REVISION;
        const hasSketch = typeof caps.events === 'object' && caps.events !== null;
        if (hasExt) return { declaration: 'extensions' };
        if (hasSketch && this.allowPreStandard) return { declaration: 'pre-standard' };
        if (typeof ext === 'object' && ext !== null) {
            return { outsideTheSpec: `advertises Events on protocol ${protocolVersion}, older than ${FIRST_REVISION}` };
        }
        if (hasSketch) {
            return { outsideTheSpec: 'advertises pre-standard top-level events capability and MCP_EVENTS_PRE_STANDARD disabled it' };
        }
        return {};
    }

    async initialize(): Promise<SessionInfo> {
        if (this.session) return this.session;

        // Try MCP 2026-07-28 (`server/discover` + per-request _meta envelope + Mcp-Method header) first.
        try {
            const id = this.#nextId++;
            const { res, raw } = await this.#post(
                { jsonrpc: '2.0', id, method: 'server/discover', params: { _meta: V2026_META } },
                { 'mcp-protocol-version': FIRST_REVISION, 'mcp-method': 'server/discover' }
            );
            const result = parseJsonRpcResponse(res.headers.get('content-type') ?? 'application/json', raw, id) as {
                protocolVersion?: string;
                capabilities?: Record<string, unknown>;
            };
            const protocolVersion = typeof result?.protocolVersion === 'string' ? result.protocolVersion : FIRST_REVISION;
            const caps = (result?.capabilities ?? {}) as Record<string, unknown>;
            const { declaration, outsideTheSpec } = this.#inspectCapabilities(protocolVersion, caps);
            this.session = {
                mode: 'v2026',
                sessionId: res.headers.get('mcp-session-id') ?? undefined,
                protocolVersion,
                declaration,
                outsideTheSpec
            };
            return this.session;
        } catch (err) {
            // Only fall back to legacy `initialize` when the server clearly rejects the 2026-07-28 discovery method/version.
            // Never swallow auth failures (401/403), redirects (3xx), or transient/network errors.
            const shouldFallback =
                (err instanceof RpcError && (err.code === -32601 || err.code === -32600 || err.code === -32602)) ||
                (err instanceof HttpStatusError && (err.status === 400 || err.status === 404 || err.status === 405 || err.status === 501));
            if (!shouldFallback) throw err;
        }

        const id = this.#nextId++;
        const { res, raw } = await this.#post({
            jsonrpc: '2.0',
            id,
            method: 'initialize',
            params: {
                protocolVersion: FIRST_REVISION,
                capabilities: { extensions: { [EVENTS_EXTENSION]: {} } },
                clientInfo: CLIENT_INFO
            }
        });
        const result = parseJsonRpcResponse(res.headers.get('content-type') ?? 'application/json', raw, id) as {
            protocolVersion?: string;
            capabilities?: Record<string, unknown>;
        };
        const protocolVersion = typeof result?.protocolVersion === 'string' ? result.protocolVersion : FIRST_REVISION;
        const caps = (result?.capabilities ?? {}) as Record<string, unknown>;
        const { declaration, outsideTheSpec } = this.#inspectCapabilities(protocolVersion, caps);
        this.session = {
            mode: 'v2025',
            sessionId: res.headers.get('mcp-session-id') ?? undefined,
            protocolVersion,
            declaration,
            outsideTheSpec
        };
        // Send notifications/initialized best-effort per Streamable HTTP spec.
        await this.#post({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}, false).catch(() => {});
        return this.session;
    }

    async #request(method: string, params: Record<string, unknown>, extraHeaders: Record<string, string> = {}): Promise<unknown> {
        const s = await this.initialize();
        if (!s.declaration) {
            throw new Error(s.outsideTheSpec || 'Server does not advertise MCP Events.');
        }
        const id = this.#nextId++;
        const wireParams = s.mode === 'v2026' ? { ...params, _meta: V2026_META } : params;
        const wireHeaders = s.mode === 'v2026' ? { 'mcp-method': method, ...extraHeaders } : extraHeaders;
        try {
            const { res, raw } = await this.#post({ jsonrpc: '2.0', id, method, params: wireParams }, wireHeaders);
            return parseJsonRpcResponse(res.headers.get('content-type') ?? 'application/json', raw, id);
        } catch (err) {
            if (err instanceof ProtocolError ||
                (err instanceof HttpStatusError && [400, 401, 404, 405, 406, 410, 415, 426].includes(err.status)) ||
                (err instanceof RpcError && (err.code === -32600 || err.code === -32601))) {
                this.session = undefined;
            }
            if (err instanceof RpcError && s.declaration === 'pre-standard' && err.code <= -32011 && err.code >= -32015) {
                throw new RpcError(err.code - 12);
            }
            throw err;
        }
    }

    /**
     * The server's event types: the first 200, and `more` when it has others. With `find`, the pages
     * after those are read too until the event type of that name turns up, and it is included.
     */
    async listEventTypes(find?: string): Promise<{ declaration: 'extensions' | 'pre-standard'; eventTypes: EventType[]; more: boolean }> {
        const s = await this.initialize();
        if (!s.declaration) throw new Error(s.outsideTheSpec || 'Server does not advertise MCP Events.');
        const out: EventType[] = [];
        const seen = new Set<string>();
        let found = find === undefined;
        let more = false;
        let cursor: string | undefined;
        for (let page = 0; page < MAX_FIND_PAGES && !(found && more); page++) {
            let res;
            try {
                res = (await this.#request('events/list', cursor === undefined ? {} : { cursor })) as {
                    events?: Array<{ name?: unknown; description?: unknown; delivery?: unknown; inputSchema?: unknown; payloadSchema?: unknown }>;
                    nextCursor?: unknown;
                };
            } catch (err) {
                // An empty string is a cursor like any other. A server that means the end by it, and refuses it, has no more pages.
                if (cursor === '' && err instanceof RpcError) break;
                throw err;
            }
            for (const e of Array.isArray(res?.events) ? res.events : []) {
                const delivery = Array.isArray(e.delivery)
                    ? e.delivery.filter((d): d is DeliveryMode => d === 'poll' || d === 'push' || d === 'webhook')
                    : [];
                // eslint-disable-next-line no-control-regex
                if (!delivery.length || typeof e.name !== 'string' || !e.name.length || e.name.length > 128 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(e.name)) {
                    continue;
                }
                const scan = scanHeaders(e.inputSchema);
                if ('invalid' in scan || out.some((t) => t.name === e.name)) continue;
                const wanted = e.name === find;
                if (out.length >= MAX_TYPES) more = true;
                if (out.length >= MAX_TYPES && !wanted) continue;
                found ||= wanted;
                out.push({
                    name: e.name,
                    description: typeof e.description === 'string' ? e.description.slice(0, 2000) : undefined,
                    delivery: [...new Set(delivery)],
                    inputSchema: e.inputSchema,
                    payloadSchema: e.payloadSchema,
                    headers: scan.declarations
                });
            }
            const next = res?.nextCursor;
            if (typeof next !== 'string' || seen.has(next)) return { declaration: s.declaration, eventTypes: out, more };
            seen.add(next);
            cursor = next;
            if (page + 1 >= MAX_LIST_PAGES) more = true;
        }
        return { declaration: s.declaration, eventTypes: out, more };
    }

    async poll(
        p: { name: string; arguments: Record<string, unknown>; cursor: string | null; maxAgeMs?: number; maxEvents?: number },
        declarations?: HeaderDeclaration[]
    ): Promise<{ events: Occurrence[]; cursor?: string | null; truncated?: boolean; hasMore?: boolean; nextPollMs?: number }> {
        const routing = buildRoutingHeaders(p.name, p.arguments, declarations);
        const res = (await this.#request('events/poll', p, routing)) as {
            events?: Occurrence[];
            cursor?: string | null;
            truncated?: boolean;
            hasMore?: boolean;
            nextPollMs?: number;
        };
        return {
            events: Array.isArray(res?.events) ? res.events : [],
            cursor: res?.cursor,
            truncated: res?.truncated,
            hasMore: res?.hasMore,
            nextPollMs: res?.nextPollMs
        };
    }

    async subscribe(
        p: { name: string; arguments: Record<string, unknown>; delivery: { mode: 'webhook'; url: string; secret: string }; cursor: string | null; ttlMs?: number | null; maxAgeMs?: number },
        declarations?: HeaderDeclaration[]
    ): Promise<{ id: string; refreshBefore?: string | null; cursor?: string | null; truncated?: boolean }> {
        const routing = buildRoutingHeaders(p.name, p.arguments, declarations);
        return (await this.#request('events/subscribe', p, routing)) as {
            id: string;
            refreshBefore?: string | null;
            cursor?: string | null;
            truncated?: boolean;
        };
    }

    async unsubscribe(
        p: { name: string; arguments: Record<string, unknown>; delivery: { url: string } },
        declarations?: HeaderDeclaration[]
    ): Promise<void> {
        const routing = buildRoutingHeaders(p.name, p.arguments, declarations);
        await this.#request('events/unsubscribe', p, routing);
    }
}

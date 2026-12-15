// A connection of this polyfill's own to one MCP server, on protocol revision 2026-07-28, that
// declares the Tasks extension on every request it sends.
//
// Why its own: no host lets a plugin declare a client extension on the host's connection, or see a
// raw result there (docs/host-changes.md, change 4). Why not the SDK's `client.request()` for the
// task traffic: MCP SDK 2.4.0 rejects a result whose `resultType` is "task" ("Unsupported result
// type"), and the extension's own TypeScript client (`@modelcontextprotocol/ext-tasks`) expects its
// host to supply a raw request path for the same reason ("used when SDK wire codecs reject V2 task
// traffic"). So the SDK opens the connection and negotiates the revision (`server/discover`), lists
// tools, and owns the transport; `tools/call` and `tasks/*` are framed here, sent on that same
// transport, and their responses are taken off it before the SDK decodes them.
//
// Framing (the 2026-07-28 request envelope): every request's `_meta` carries the protocol revision,
// the client's identity and its capabilities, `extensions["io.modelcontextprotocol/tasks"]` among
// them (C0). Over Streamable HTTP, `tasks/get`, `tasks/update` and `tasks/cancel` carry
// `Mcp-Name: <taskId>` and `Mcp-Method: <method>` (C16).

import { TaskSubscriptions } from './subscriptions.ts';
import { TOOL_DEFINITION, ToolCatalog } from './catalog.ts';
import { createHash } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Transport } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { LocalOpening, watchCapabilities } from '../../../events/core/src/bundle/local-opening.ts';
import { classify, FIRST_REVISION, readGetResult, TASK_METHODS, TASKS_EXTENSION, type CallOutcome, type InputResponse, type TaskState, type TaskStatus } from './protocol.ts';
import { mergeHeaders, runHeadersHelper } from './headers-helper.ts';
import { isHttp, type UpstreamConfig } from './upstream.ts';
import { describeError, LocalError, secrets } from './untrusted.ts';
import { PLUGIN, type Identity } from './identity.ts';

type Json = Record<string, unknown>;
const REQUEST_TIMEOUT_MS = 30000;
/** The most one answer from a server may weigh. */
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A JSON-RPC error from the server, kept apart from failures of this client's own. */
export class ServerError extends Error {
    readonly code: number;
    readonly data?: unknown;
    constructor(code: number, data?: unknown) {
        super(`server error ${code}`);
        this.code = code;
        this.data = data;
    }
}

export type ToolInfo = { name: string; appUri?: string; description?: string; inputSchema?: unknown; annotations?: Json };

/** The capabilities this client declares: Tasks, and form elicitation (for a task's inputRequests). Never sampling or roots. */
export const CLIENT_CAPABILITIES: Json = { extensions: { [TASKS_EXTENSION]: {} }, elicitation: { form: {} } };

export function fingerprintOf(cfg: UpstreamConfig): string {
    const id = isHttp(cfg) ? { url: cfg.url } : { command: cfg.command, args: cfg.args ?? [], cwd: cfg.cwd ?? null };
    return createHash('sha256').update(JSON.stringify(id)).digest('hex').slice(0, 24);
}

/** `fetch` that sets the Tasks routing headers and bounds what one answer from a server may weigh (from polyfills/events/core's boundedFetch). */
export function tasksFetch(inner: typeof fetch = fetch, limit = MAX_RESPONSE_BYTES): typeof fetch {
    return async (input, init) => {
        let next = init;
        if (typeof init?.body === 'string') {
            try {
                const body = JSON.parse(init.body) as { method?: unknown; params?: { taskId?: unknown } };
                if (typeof body.method === 'string' && TASK_METHODS.has(body.method) && typeof body.params?.taskId === 'string') {
                    const headers = new Headers(init.headers);
                    headers.set('Mcp-Method', body.method);
                    headers.set('Mcp-Name', body.params.taskId);
                    next = { ...init, headers };
                }
            } catch {
                // not JSON: sent as it is
            }
        }
        const res = await inner(input, next);
        if (!res.body) return res;
        // A plain answer is bounded as a whole. An event stream may run long, but no one message in it
        // (the bytes between two blank lines) may pass the limit. Past it the body fails, as a broken
        // connection would. (A stdio server's messages are bounded by the transport: maxBufferSize.)
        const stream = res.ok && (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() === 'text/event-stream';
        let since = 0;
        let newline = false;
        const bounded = res.body.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, controller) {
                    let most = 0;
                    if (stream) {
                        for (let i = 0; i < chunk.length; i++) {
                            const b = chunk[i];
                            if (b === 13) continue;
                            if (b === 10 && newline) since = 0;
                            else if (++since > most) most = since;
                            newline = b === 10;
                        }
                    } else most = since += chunk.byteLength;
                    if (most > limit) controller.error(new LocalError('the server sent more in one answer than this plugin accepts'));
                    else controller.enqueue(chunk);
                }
            })
        );
        const out = new Response(bounded, { status: res.status, statusText: res.statusText, headers: res.headers });
        Object.defineProperty(out, 'url', { value: res.url });
        return out;
    };
}

// Probe and serve on the same pipe. LocalOpening owns it during negotiation.
class LocalTransport extends StdioClientTransport {}

export class TasksConnection {
    readonly name: string;
    readonly cfg: UpstreamConfig;
    readonly fingerprint: string;
    client?: Client;
    error?: string;
    needsSignIn = false;
    log: (s: string) => void = () => {};
    #transport?: Transport;
    #subscriptions?: TaskSubscriptions;
    #catalog?: ToolCatalog<ToolInfo>;
    #clientInfo: Json;
    readonly #capabilities: Json;
    readonly #idPrefix: string;
    #next = 1;
    #waiting = new Map<string, (m: Json) => void>();
    readonly #opening = new LocalOpening();
    #closed = false;

    constructor(name: string, cfg: UpstreamConfig, clientInfo: { name: string; version: string }, identity?: Identity, outputs?: { apps: boolean; files: boolean }) {
        this.name = name;
        this.cfg = cfg;
        this.fingerprint = fingerprintOf(cfg);
        this.#clientInfo = clientInfo;
        // Preserve the original capabilities on hosts without an active result handler.
        this.#capabilities = outputs?.apps || outputs?.files ? {
            ...CLIENT_CAPABILITIES,
            extensions: {
                [TASKS_EXTENSION]: {},
                ...(outputs.files && { 'io.modelcontextprotocol/files': { download: {} } }),
                ...(outputs.apps && { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } })
            }
        } : CLIENT_CAPABILITIES;
        this.#idPrefix = `${identity?.displayName ?? PLUGIN}-`;
    }

    get revision(): string | undefined {
        return this.client?.getNegotiatedProtocolVersion?.();
    }

    /**
     * Whether the server offers Tasks as SEP-2663 defines it: the extension in its capabilities, on
     * revision 2026-07-28 or later. On an earlier revision the extension is not defined, and a
     * client that declares it there gets nothing (SEP-2663, Backward Compatibility).
     */
    /** Capabilities as the server sent them (the SDK drops keys it doesn't know, such as the 2025-11-25 `tasks`). */
    rawCaps?: Json;

    get #caps(): Json | undefined {
        return this.rawCaps ?? (this.client?.getServerCapabilities() as Json | undefined);
    }

    get offersTasks(): boolean {
        const ext = this.#caps?.extensions;
        const revision = this.revision ?? '';
        return isObject(ext) && isObject(ext[TASKS_EXTENSION]) && revision >= FIRST_REVISION;
    }

    /** Whether the server advertises only the form from the 2025-11-25 core specification (a top-level `tasks` capability). */
    get offersOnlyTheEarlierForm(): boolean {
        return !this.offersTasks && isObject(this.#caps?.tasks);
    }

    get connected(): boolean {
        return !!this.client && !this.#closed;
    }

    async connect(timeoutMs: number): Promise<void> {
        if (isHttp(this.cfg)) return this.#open('auto', timeoutMs);
        return this.#opening.run(timeoutMs, (mode, remaining) => this.#open(mode, remaining));
    }

    async #open(mode: 'auto' | 'legacy', timeoutMs: number): Promise<void> {
        this.error = undefined;
        const client = new Client({ ...this.#clientInfo } as never, { capabilities: this.#capabilities as never, versionNegotiation: { mode } });
        const cfg = this.cfg;
        let timer: NodeJS.Timeout | undefined;
        // One limit for all of it: the headers helper, then the connection.
        const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new LocalError(`no answer within ${timeoutMs} ms`)), timeoutMs);
        });
        deadline.catch(() => {}); // it may fire while nothing races it
        try {
            let headers: Record<string, string> = {};
            if (isHttp(cfg)) {
                try {
                    // Run anew for each connection, as Codex does.
                    headers = cfg.headersHelper ? mergeHeaders(cfg.headers ?? {}, await Promise.race([runHeadersHelper(cfg.headersHelper), deadline])) : { ...(cfg.headers ?? {}) };
                } catch (e) {
                    this.error = describeError(e);
                    throw e;
                }
                secrets.add(...Object.values(headers));
            }
            const transport: Transport = isHttp(cfg)
                ? new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers }, fetch: tasksFetch() })
                : new LocalTransport({ command: cfg.command, args: cfg.args ?? [], env: { ...getDefaultEnvironment(), ...(cfg.env ?? {}) }, cwd: cfg.cwd, stderr: 'ignore', maxBufferSize: MAX_RESPONSE_BYTES });
            if (!isHttp(cfg)) this.#opening.own(transport);
            this.rawCaps = undefined;
            watchCapabilities(transport, caps => { this.rawCaps = caps; });
            await Promise.race([client.connect(transport), deadline]);
            const subscriptions = new TaskSubscriptions(transport, isHttp(cfg));
            this.#subscriptions = subscriptions;
            this.#tap(transport, subscriptions);
            this.#catalog = new ToolCatalog(transport, async () => {
                const r = await client.listTools(undefined, { cacheMode: 'bypass' });
                const tools = r.tools.map(t => {
                    const meta = t._meta as Json | undefined;
                    const uri = (isObject(meta?.ui) ? meta.ui.resourceUri : undefined) ?? meta?.['ui/resourceUri'];
                    const appUri = typeof uri === 'string' && uri.startsWith('ui://') && uri.length <= 2048 ? uri : undefined;
                    return { [TOOL_DEFINITION]: t, name: t.name, appUri, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations as Json | undefined };
                });
                return { tools, ttlMs: r.ttlMs };
            }, client);
            this.#transport = transport;
            this.client = client;
            this.#closed = false;
            client.onclose = () => {
                subscriptions.shutdown();
                if (this.client !== client) return;
                this.#closed = true;
                for (const done of this.#waiting.values()) done({ error: { code: -32000, message: 'closed' }, local: 'the connection to the server closed' });
                this.#waiting.clear();
            };
            if (!this.rawCaps && (this.revision ?? '') >= FIRST_REVISION) await Promise.race([client.discover().catch(() => undefined), deadline]);
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            this.needsSignIn = !(e instanceof LocalError) && /401|unauthori[sz]ed|invalid_token|www-authenticate/i.test(msg);
            this.error = e instanceof LocalError ? e.message : this.needsSignIn ? 'it needs a sign-in this plugin cannot use' : describeError(e);
            await client.close().catch(() => {});
            throw e;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /** Takes the responses to this client's own framed requests off the transport, before the SDK sees them. */
    #tap(transport: Transport, subscriptions: TaskSubscriptions): void {
        const inner = transport.onmessage;
        transport.onmessage = (msg, extra) => {
            if (subscriptions.receive(msg)) return;
            const m = msg as { id?: unknown; method?: unknown; result?: { capabilities?: unknown } };
            if (m.method === undefined && typeof m.id === 'string' && m.id.startsWith(this.#idPrefix)) {
                const done = this.#waiting.get(m.id);
                this.#waiting.delete(m.id);
                done?.(msg as unknown as Json);
                return;
            }
            inner?.(msg, extra as never);
        };
    }

    #meta(extra: Json = {}): Json {
        return {
            ...extra,
            'io.modelcontextprotocol/protocolVersion': this.revision ?? FIRST_REVISION,
            'io.modelcontextprotocol/clientInfo': this.#clientInfo,
            'io.modelcontextprotocol/clientCapabilities': this.#capabilities
        };
    }

    listenTask(taskId: string, update: (state: TaskState) => void, disconnected: () => void) {
        if (!this.connected || !this.offersTasks) return;
        return this.#subscriptions?.listen(taskId, this.#meta(), update, disconnected);
    }

    /** One request, framed with the 2026-07-28 envelope and the extension declared, sent on the connection's transport. */
    async request(method: string, params: Json, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Json> {
        const transport = this.#transport;
        if (!transport || !this.connected) throw new LocalError('not connected to the server');
        const id = `${this.#idPrefix}${this.#next++}`;
        const meta = this.#meta(isObject(params._meta) ? params._meta : {});
        const answer = await new Promise<Json>((done, fail) => {
            const timer = setTimeout(() => {
                this.#waiting.delete(id);
                fail(new LocalError(`the server did not answer ${method} within ${Math.round(timeoutMs / 1000)} s`));
            }, timeoutMs);
            this.#waiting.set(id, (m) => {
                clearTimeout(timer);
                done(m);
            });
            transport.send({ jsonrpc: '2.0', id, method, params: { ...params, _meta: meta } } as never).catch((e: unknown) => {
                clearTimeout(timer);
                this.#waiting.delete(id);
                fail(e);
            });
        });
        if (typeof answer.local === 'string') throw new LocalError(answer.local);
        if (isObject(answer.error)) throw new ServerError(typeof answer.error.code === 'number' ? answer.error.code : -32603, answer.error.data);
        if (!isObject(answer.result)) throw new LocalError(`the answer to ${method} carried no result`);
        return answer.result;
    }

    /** The server's tools (with the extension declared, through the SDK, which frames these itself). */
    async listTools(force = false): Promise<ToolInfo[]> {
        if (!this.connected || !this.#catalog) throw new LocalError('not connected to the server');
        return this.#catalog.read(force);
    }

    /** `tools/call` with the extension declared: a plain result or a task (C1). */
    async callTool(name: string, args: Json, timeoutMs = 5 * 60 * 1000, continuation?: {
        inputResponses: Record<string, InputResponse>; requestState?: string;
    }): Promise<CallOutcome> {
        return classify('tools/call', await this.request('tools/call', { name, arguments: args, ...continuation }, timeoutMs));
    }

    async getTask(taskId: string, previous?: TaskStatus): Promise<TaskState | { invalid: string }> {
        return readGetResult(taskId, await this.request('tasks/get', { taskId }), previous);
    }

    /** `tasks/update` with the answers to some of the outstanding requests (C9). An empty acknowledgement is all that comes back. */
    async updateTask(taskId: string, inputResponses: Record<string, InputResponse>): Promise<void> {
        await this.request('tasks/update', { taskId, inputResponses });
    }

    /** `tasks/cancel` (C14: never `notifications/cancelled`). */
    async cancelTask(taskId: string): Promise<void> {
        await this.request('tasks/cancel', { taskId });
    }

    async close(): Promise<void> {
        this.#closed = true;
        this.#subscriptions?.shutdown();
        await this.#opening.cancel();
        await this.client?.close().catch(() => {});
    }
}

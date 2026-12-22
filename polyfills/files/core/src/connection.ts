// A connection of this polyfill's own to one MCP server, declaring the Files extension's `upload` and `download` on
// every request (K1).
//
// Why its own: a server offers a download only in answer to a call that declared it, and no host lets a
// plugin declare a client extension on the host's connection, or see a result's `_meta` there
// (docs/host-changes.md, change 4).
//
// The MCP SDK frames each request with the declared capabilities, and answers come through it whole.

import { Client, SdkError, SdkErrorCode, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { JSONRPCResponse, Transport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { TOOL_DEFINITION, ToolCatalog } from '../../../tasks/core/src/catalog.ts';
import { LocalOpening } from '../../../events/core/src/bundle/local-opening.ts';
import { MAX_RESPONSE_BYTES, tasksFetch as boundedFetch } from '../../../tasks/core/src/connection.ts';
import { helperEnvironment, mergeHeaders, runHeadersHelper } from '../../../tasks/core/src/headers-helper.ts';
import { describeError, errorCode, LocalError, secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp, type UpstreamConfig } from '../../../tasks/core/src/upstream.ts';
import { CLIENT_CAPABILITIES, FILES_EXTENSION, offerOf, type Origin } from './targets.ts';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export type Tool = { name: string; description?: string; inputSchema: Json };

// Strip SDK parameter-header declarations before listTools scans or caches a file schema.
function bodyOnlyFileSchemas(value: unknown, insideFile = false): unknown {
    if (Array.isArray(value)) return value.map(child => bodyOnlyFileSchemas(child, insideFile));
    if (!isObject(value)) return value;
    const marked = insideFile || Object.hasOwn(value, 'x-mcp-file');
    return Object.fromEntries(Object.entries(value).filter(([key]) => !(marked && key === 'x-mcp-header')).map(([key, child]) => {
        if (['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'].includes(key) && isObject(child))
            return [key, Object.fromEntries(Object.entries(child).map(([name, schema]) => [name, bodyOnlyFileSchemas(schema, marked)]))];
        return [key, bodyOnlyFileSchemas(child, marked)];
    }));
}

/** What a server answered when it refused a call: its code, and its own words, which are its data. */
export class Refusal extends Error {
    readonly code: number;
    readonly data: unknown;
    constructor(code: number, message: string, data: unknown) {
        super(message);
        this.code = code;
        this.data = data;
    }
}

function sentOnce(init: RequestInit, body: string): RequestInit {
    const headers = new Headers(init.headers);
    headers.set('content-length', String(Buffer.byteLength(body)));
    return { ...init, headers, body: new Blob([body]).stream(), duplex: 'half' } as RequestInit;
}

/** The SDK starts a local server once more to ask which revision it speaks, unless the transport isn't its own class. */
class LocalTransport extends StdioClientTransport {}

/**
 * The upload request a result makes, in one form: `upload_required` with its list, or, in later drafts, an
 * `input_required` result with the list in its `_meta`. Questions beside the list are kept, so that it is refused.
 */
function uploadRequest(result: Json): Json | undefined {
    if (result.resultType === 'upload_required') return result;
    const meta = result.resultType === 'input_required' && isObject(result._meta) ? result._meta[FILES_EXTENSION] : undefined;
    if (!isObject(meta) || meta.uploads === undefined) return undefined;
    return { resultType: 'upload_required', uploads: meta.uploads, requestState: result.requestState, inputRequests: result.inputRequests };
}

// The pinned SDK, with its own handling of questions off, returns neither form as a result. Only a genuine
// upload request reaches this private channel. Wire errors cannot forge object identity.
class FilesClient extends Client {
    readonly uploads = new WeakSet<object>();
    protected override _onresponse(response: JSONRPCResponse): void {
        if ('result' in response && Array.isArray(response.result.tools)) {
            for (const tool of response.result.tools) {
                if (isObject(tool) && tool.inputSchema) tool.inputSchema = bodyOnlyFileSchemas(tool.inputSchema);
            }
        }
        const upload = 'result' in response ? uploadRequest(response.result) : undefined;
        if (upload) {
            this.uploads.add(upload);
            super._onresponse({ jsonrpc: '2.0', id: response.id, error: { code: -32000, message: 'Upload requested', data: upload } } as JSONRPCResponse);
        } else super._onresponse(response);
    }
}

/** Where a server's MCP requests go: its configured address, or the one that redirected to while the connection was opened. */
export type Address = { url: URL; opened: boolean; moved?: boolean };

/**
 * `fetch` for MCP requests, each sent to the address the connection has. A redirect is followed only while it
 * is being opened, when nothing sent changes anything on the server: a tool call that is sent on could run
 * twice (D13). So every call has the one address, which `path` targets resolve against (P2). It is followed only
 * where it keeps the request as it is and stays on the server's own origin, since the request carries its
 * credentials. Each answer is bounded, and one that isn't the answer to a request isn't read.
 *
 * Node's `fetch` sends a request again by itself when the answer is 421, unless its body is a stream.
 */
export function mcpFetch(at: Address, inner: typeof fetch = fetch): typeof fetch {
    return boundedFetch(async (_, init) => {
        for (let hop = 0; ; hop++) {
            const once = typeof init?.body === 'string' ? sentOnce(init, init.body) : init;
            const res = await inner(at.url, { ...once, redirect: 'manual' });
            const location = res.headers.get('location');
            if (res.status < 300 || res.status >= 400 || !location) {
                const request = init?.method !== 'POST' || (typeof init.body === 'string' && (JSON.parse(init.body) as Json).id !== undefined);
                if (!res.ok || (request && res.status !== 202)) return res;
                void res.body?.cancel().catch(() => {});
                return new Response(null, { status: 202 });
            }
            void res.body?.cancel().catch(() => {});
            if (at.opened) {
                at.moved = true;
                throw new LocalError('its address redirects to another one now');
            }
            const next = URL.canParse(location, at.url) ? new URL(location, at.url) : undefined;
            if (next?.origin !== at.url.origin || ![307, 308].includes(res.status) || hop >= 5) throw new LocalError('its address redirects to another one; put the address it moved to in your configuration');
            at.url = next;
        }
    });
}

export class FilesConnection {
    readonly name: string;
    readonly cfg: UpstreamConfig;
    /** Why it couldn't be opened. */
    error?: string;
    /** Whether the server gets nothing that says who is calling. */
    anonymous = false;
    #clientInfo: { name: string; version: string };
    #env: Record<string, string>;
    #client?: FilesClient;
    #catalog?: ToolCatalog<Tool>;
    #transport?: Transport;
    readonly #opening = new LocalOpening();
    #closed = false;
    #address?: Address;
    #authorization?: string;

    /** `env` is what the host gives a local server besides its own variables: by default, what Codex does. */
    constructor(name: string, cfg: UpstreamConfig, clientInfo: { name: string; version: string }, env: Record<string, string> = helperEnvironment()) {
        this.name = name;
        this.cfg = cfg;
        this.#env = env;
        this.#clientInfo = clientInfo;
    }

    get connected(): boolean {
        return !!this.#client && !this.#closed && !this.#address?.moved;
    }

    get offer(): ReturnType<typeof offerOf> {
        return offerOf(this.#client?.getServerCapabilities(), this.#client?.getNegotiatedProtocolVersion());
    }

    /** What a target's address and credentials are judged against. */
    get origin(): Origin {
        return { mcpAddress: this.#address?.url, authorization: this.#authorization };
    }

    async connect(timeoutMs: number): Promise<void> {
        if (isHttp(this.cfg)) return this.#open('auto', timeoutMs);
        return this.#opening.run(timeoutMs, (mode, remaining) => this.#open(mode, remaining));
    }

    async #open(mode: 'auto' | 'legacy', timeoutMs: number): Promise<void> {
        this.error = undefined;
        const client = new FilesClient({ ...this.#clientInfo }, { capabilities: CLIENT_CAPABILITIES as never, versionNegotiation: { mode }, inputRequired: { autoFulfill: false } });
        const cfg = this.cfg;
        let timer: NodeJS.Timeout | undefined;
        let local: LocalError | undefined;
        // One limit for all of it: the headers helper, then the connection.
        const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new LocalError(`no answer within ${timeoutMs} ms`)), timeoutMs);
        });
        deadline.catch(() => {}); // it may fire while nothing races it
        try {
            let transport: Transport;
            if (isHttp(cfg)) {
                const headers = cfg.headersHelper ? mergeHeaders(cfg.headers ?? {}, await Promise.race([runHeadersHelper(cfg.headersHelper), deadline])) : { ...(cfg.headers ?? {}) };
                if (this.#closed) throw new LocalError('the plugin stopped');
                secrets.add(...Object.values(headers));
                this.#authorization = new Headers(headers).get('authorization') ?? undefined;
                this.anonymous = !Object.keys(headers).length;
                this.#address = { url: new URL(cfg.url), opened: false };
                const fetch = mcpFetch(this.#address);
                transport = new StreamableHTTPClientTransport(new URL(cfg.url), {
                    requestInit: { headers },
                    fetch: (input, init) =>
                        fetch(input, init).catch((e: unknown) => {
                            if (e instanceof LocalError) local = e;
                            throw e;
                        })
                });
            } else transport = new LocalTransport({ command: cfg.command, args: cfg.args ?? [], env: { ...this.#env, ...(cfg.env ?? {}) }, cwd: cfg.cwd, stderr: 'ignore', maxBufferSize: MAX_RESPONSE_BYTES });
            this.#transport = transport;
            if (!isHttp(cfg)) this.#opening.own(transport);
            await Promise.race([client.connect(transport), deadline]);
            client.onclose = () => (this.#closed = true);
            if (this.#address) this.#address.opened = true;
            this.#client = client;
            this.#catalog = new ToolCatalog(transport, async () => {
                const r = await client.listTools(undefined, { cacheMode: 'bypass' });
                return { ttlMs: r.ttlMs, tools: r.tools.map(t =>
                    ({ [TOOL_DEFINITION]: t, name: t.name, description: t.description, inputSchema: t.inputSchema as Json })) };
            }, client);
        } catch (e) {
            const known = e instanceof LocalError ? e : local;
            const text = e instanceof Error ? e.message : String(e);
            this.error = known?.message ?? (/401|unauthori[sz]ed|invalid_token|www-authenticate/i.test(text) ? 'it needs a sign-in this plugin cannot use' : describeError(e));
            if (isHttp(cfg)) await this.close();
            else await client.close().catch(() => {});
            throw e;
        } finally {
            clearTimeout(timer);
        }
    }

    async listTools(force = false): Promise<Tool[]> {
        if (!this.connected || !this.#catalog) throw new LocalError('not connected to the server');
        return this.#catalog.read(force);
    }

    /**
     * One `tools/call`, as the server answered it, `_meta` and all. Sent once, whatever happens (D13):
     * naming the tool's definition keeps the SDK from sending it again after a header mismatch. Its
     * output schema is left out, because a server that hands a file over as a download may leave the
     * bytes out of the structured content the schema describes.
     */
    async callTool(tool: Tool, args: Json, o: { signal?: AbortSignal; timeoutMs: number; requestState?: string }): Promise<Json> {
        if (!this.#client) throw new LocalError('not connected to the server');
        try {
            return (await this.#client.callTool({ name: tool.name, arguments: args, ...(o.requestState === undefined ? {} : { requestState: o.requestState }) }, { signal: o.signal, timeout: o.timeoutMs, toolDefinition: { name: tool.name, inputSchema: tool.inputSchema } as never })) as Json;
        } catch (e) {
            const payload = (e as { data?: unknown })?.data;
            if (isObject(payload) && this.#client.uploads.delete(payload)) return payload;
            const code = errorCode(e);
            if (code !== undefined) throw new Refusal(code, e instanceof Error ? e.message : '', (e as { data?: unknown }).data);
            if (e instanceof SdkError && e.code === SdkErrorCode.RequestTimeout) throw new LocalError(`no answer within ${Math.round(o.timeoutMs / 1000)} s`);
            if (e instanceof SdkError && e.code === SdkErrorCode.UnsupportedResultType) throw new LocalError('the server answered with something other than a result, such as a question, which this plugin does not handle');
            throw e;
        }
    }

    async close(): Promise<void> {
        this.#closed = true;
        await this.#opening.cancel();
        // While a connection is being opened the client doesn't have the transport yet, so closing the client alone would leave a local server running.
        await Promise.allSettled([this.#client?.close(), this.#transport?.close()]);
    }
}

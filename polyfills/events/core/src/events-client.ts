// Client side of the MCP Events extension (SEP-3415), on MCP SDK 2.4.0.
//
// The SDK has no Events support yet (typescript-sdk#3209 is in review), so
// this sends the `events/*` requests itself through `client.request()`:
//   - push notifications are read straight off the transport and routed by
//     `_meta["io.modelcontextprotocol/subscriptionId"]`, the id of the
//     `events/stream` request, which the SDK assigns; a private `_meta` key on
//     the outgoing request (stripped before it is sent) ties the two together;
//   - over Streamable HTTP the routing headers the extension requires
//     (`Mcp-Name`, `Mcp-Param-*`) are added to each request as it goes out;
//   - `events/*` goes only to a server that advertised the extension.

import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Transport } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { LocalOpening, watchCapabilities } from './bundle/local-opening.ts';
import * as z from 'zod';
import { isHttp, type HeadersHelper, type UpstreamConfig } from './upstream.ts';
import { routingHeaders, scanHeaders, type HeaderDeclaration } from './routing-headers.ts';
import { describeError, LocalError, secrets, tameSchema } from './untrusted.ts';
import { shownEvent } from './format.ts';
import { host } from './host.ts';

export const EVENTS_EXTENSION = 'io.modelcontextprotocol/events';
export const SUB_ID = 'io.modelcontextprotocol/subscriptionId';
const STREAM_KEY = 'dev.mcp-events-plugin/streamKey';
const FOREVER = 2 ** 31 - 1;
/** The first protocol revision the extension is defined for. */
const FIRST_REVISION = '2026-07-28';

export type DeliveryMode = 'poll' | 'push' | 'webhook';
export type EventType = { name: string; description?: string; delivery: DeliveryMode[]; inputSchema?: unknown; payloadSchema?: unknown; /** Arguments mirrored into HTTP headers (`x-mcp-header`). */ headers: HeaderDeclaration[] };
export type Occurrence = { eventId: string; name: string; timestamp: string; data: Record<string, unknown>; cursor?: string | null };
type Json = Record<string, unknown>;
/** What a saved watch needs to know of its event type. */
export type Declared = Pick<EventType, 'name' | 'delivery' | 'headers'>;
type RawEventType = { name: string; delivery: string[]; [k: string]: unknown };
type ListPage = { events: RawEventType[]; nextCursor?: string };
type LaterPages = { types: Map<string, Declared>; cursor?: string; rest?: ListPage; seen: Set<string>; pages: number; over: boolean; reading?: Promise<void> };
/** How far a saved watch's event type is looked for past the pages an agent asked for: pages of the server's, and types. */
const LATER_PAGES = 100;
const LATER_TYPES = 20000;
/** How soon a server that refuses the same request in a new session too is given another one. */
const NEW_SESSION_MS = 60000;
const RELISTEN_MIN_MS = 1000;
const RELISTEN_MAX_MS = 300000;
/** A stream of change notices that lasted this long was a working one. */
const RELISTEN_STEADY_MS = 60000;

/** Error codes the extension defines (SEP-3415, Error Handling). */
export const EventsError = { NotFound: -32023, Forbidden: -32024, ResourceExhausted: -32025, Unsupported: -32026, CallbackEndpointError: -32027, HeaderMismatch: -32020 } as const;

const Loose = z.looseObject({});
const ListResult = z.looseObject({ events: z.array(z.looseObject({ name: z.string(), delivery: z.array(z.string()) })), nextCursor: z.string().optional() });
const PollResult = z.looseObject({
    events: z.array(z.looseObject({ eventId: z.string(), name: z.string() })),
    cursor: z.string().nullable().optional(),
    truncated: z.boolean().optional(),
    hasMore: z.boolean().optional(),
    nextPollMs: z.number().optional()
});
const SubscribeResult = z.looseObject({ id: z.string(), refreshBefore: z.string().nullable().optional(), cursor: z.string().nullable().optional(), truncated: z.boolean().optional() });

export type StreamHandlers = {
    active?: (p: { cursor?: string | null; truncated?: boolean; heartbeatMs?: number }) => void;
    event: (o: Occurrence) => void;
    heartbeat?: (p: { cursor?: string | null }) => void;
    error?: (p: Json) => void;
    terminated?: (p: { error?: { code: number; message: string; data?: unknown } }) => void;
};

export function errorCode(e: unknown): number | undefined {
    const c = (e as { code?: unknown })?.code;
    return typeof c === 'number' ? c : undefined;
}

/** Adds the extension's routing headers to a request that names an event (see routing-headers.ts). */
function routed(init: RequestInit | undefined, declarationsOf: (event: string) => HeaderDeclaration[] | undefined): RequestInit | undefined {
    if (typeof init?.body !== 'string') return init;
    let body: unknown;
    try {
        body = JSON.parse(init.body);
    } catch {
        return init;
    }
    const extra = Object.entries(routingHeaders(body, declarationsOf));
    if (!extra.length) return init;
    const headers = new Headers(init.headers);
    for (const [k, v] of extra) headers.set(k, v);
    return { ...init, headers };
}

/** The most one answer from a remote server may weigh: a whole JSON response, or one message of a stream. */
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

/**
 * `fetch`, with a bound on what a server can make this process hold in memory. A plain response is
 * cut off past the limit; an event stream may run for as long as it likes, but no single message in
 * it (the bytes between two blank lines) may pass the limit. Past it the body fails, and the request
 * with it, as any broken connection would.
 */
export function boundedFetch(limit = MAX_RESPONSE_BYTES, inner: typeof fetch = fetch, declarationsOf?: (event: string) => HeaderDeclaration[] | undefined): typeof fetch {
    return async (input, init) => {
        const res = await inner(input, declarationsOf ? routed(init, declarationsOf) : init);
        if (!res.body) return res;
        // Only a successful answer whose type is an event stream is read message by message; anything
        // else (an error page, a plain answer) is bounded as a whole.
        const stream = res.ok && (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() === 'text/event-stream';
        let since = 0;
        let newline = false; // the last byte that was not a carriage return ended a line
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

/**
 * Which servers may be used although they advertise events only in the form that came before the
 * standard (a top-level `events` capability, the sketch's error codes: what ChatGPT reads), as
 * MCP_EVENTS_PRE_STANDARD says: every server when it is unset; none when it is "off"; otherwise
 * only the servers it names.
 */
export function preStandardPolicy(value: string | undefined): (server: string) => boolean {
    const v = (value ?? '').trim();
    if (v === '' || /^(on|1|true|yes|all)$/i.test(v)) return () => true;
    if (/^(off|0|false|no|none)$/i.test(v)) return () => false;
    const named = new Set(v.split(',').map((x) => x.trim()).filter(Boolean));
    return (server) => named.has(server);
}

const HELPER_TIMEOUT_MS = 10000;
const HELPER_MAX_OUTPUT = 64 * 1024;

/**
 * Runs a server's `headersHelper` as Claude Code documents it: through a shell, given up on after
 * 10 seconds, told which server it is for in CLAUDE_CODE_MCP_SERVER_NAME and
 * CLAUDE_CODE_MCP_SERVER_URL, and expected to print a JSON object of text values. A helper that
 * came with the repository is not handed Claude's or this mod's own credentials.
 */
export async function runHeadersHelper(helper: HeadersHelper, name: string, url: string, env: NodeJS.ProcessEnv = process.env): Promise<Record<string, string>> {
    const childEnv = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && !(helper.fromRepo && /^(ANTHROPIC_|CLAUDE_|MCP_EVENTS_)/.test(k))));
    const out = await new Promise<string>((done, fail) => {
        const child = spawn(helper.command, { shell: true, cwd: helper.cwd, env: { ...childEnv, CLAUDE_CODE_MCP_SERVER_NAME: name, CLAUDE_CODE_MCP_SERVER_URL: url }, stdio: ['ignore', 'pipe', 'ignore'], timeout: HELPER_TIMEOUT_MS, killSignal: 'SIGKILL' });
        let text = '';
        child.stdout.on('data', (d: Buffer) => {
            text += d.toString('utf8');
            if (text.length > HELPER_MAX_OUTPUT) child.kill('SIGKILL');
        });
        child.on('error', () => fail(new LocalError('its headersHelper could not be run')));
        child.on('close', (code, signal) => (code === 0 && text.length <= HELPER_MAX_OUTPUT ? done(text) : fail(new LocalError(signal ? `its headersHelper did not finish within ${HELPER_TIMEOUT_MS / 1000} seconds` : 'its headersHelper failed'))));
    });
    let parsed: unknown;
    try {
        parsed = JSON.parse(out);
    } catch {
        parsed = undefined;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !Object.values(parsed).every((v) => typeof v === 'string')) throw new LocalError('its headersHelper did not print a JSON object of text values');
    return parsed as Record<string, string>;
}

export type PublisherAccess = {
    id: string; url: string;
    check(): unknown;
    fetch: typeof fetch;
};
export function fingerprintOf(cfg: UpstreamConfig, grantId?: string): string {
    const id = isHttp(cfg) ? { url: cfg.url } : { command: cfg.command, args: cfg.args ?? [], cwd: cfg.cwd ?? null };
    return createHash('sha256').update(JSON.stringify(grantId ? {id, grantId} : id)).digest('hex').slice(0, 24);
}

const digest = (page: { events: unknown; nextCursor?: string }) => createHash('sha256').update(JSON.stringify([page.events, page.nextCursor !== undefined])).digest('hex');

// Probe and serve on the same pipe. LocalOpening owns it during negotiation.
class LocalTransport extends StdioClientTransport {}

export class EventsConnection {
    readonly publisherAccess?: PublisherAccess;
    readonly httpSession?: {fetch: typeof fetch; readonly active: boolean};
    readonly name: string;
    readonly cfg: UpstreamConfig;
    readonly fingerprint: string;
    client?: Client;
    error?: string;
    needsSignIn = false;
    /** Capabilities exactly as the server sent them. */
    rawCaps?: Json;
    /** A partial host fallback can leave native delivery modes to the host. */
    acceptDelivery?: (modes: DeliveryMode[]) => boolean;
    eventTypes: EventType[] = [];
    // Keep the visible page separate. Only already-sanitized definitions from
    // this connection can be selected from earlier pages of the same catalog.
    #history = new Map<string, { type: EventType; bytes: number }>();
    #historyBytes = 0;
    get knownEventTypes(): EventType[] {
        return this.#history.size ? this.eventTypes.concat(Array.from(this.#history.values(), item => item.type)) : this.eventTypes;
    }
    #clearTypes() {
        this.eventTypes = [];
        this.#history.clear();
        this.#historyBytes = 0;
    }
    #advance(out: EventType[]) {
        const remove = (name: string) => {
            this.#historyBytes -= this.#history.get(name)?.bytes ?? 0;
            this.#history.delete(name);
        };
        for (const type of this.eventTypes) {
            const bytes = Buffer.byteLength(JSON.stringify(type));
            remove(type.name);
            if (bytes > 4 * 1024 * 1024) continue;
            this.#history.set(type.name, { type, bytes });
            this.#historyBytes += bytes;
            while (this.#history.size > 1024 || this.#historyBytes > 4 * 1024 * 1024) {
                remove(this.#history.keys().next().value!);
            }
        }
        for (const type of out) remove(type.name);
    }
    // The server cursor may be sensitive. Only a random, connection-local
    // handle reaches the model. Keep at most one partly consumed response.
    #next?: { token: string; cursor?: string; rest?: ListPage; seen: Set<string> };
    /** The pages after `#next`, read only when a saved watch needs a type that is on none before it. */
    #later?: LaterPages;
    #page?: Promise<EventType[]>;
    #generation = 0;
    #watchHeaders = new Map<string, HeaderDeclaration[]>();
    get nextCursor() { return this.#next?.token; }
    listWarning?: string;
    /** The headers a watched event type declares, kept while its page is not the one shown. */
    rememberHeaders(type: Pick<EventType, 'name' | 'headers'>) {
        if (type.headers.length) this.#watchHeaders.set(type.name, type.headers);
        else this.#watchHeaders.delete(type.name);
    }
    forgetHeaders(event: string) { this.#watchHeaders.delete(event); }
    #resetCatalog() {
        clearTimeout(this.#relistTimer);
        this.#relistTimer = undefined;
        this.#generation++;
        this.#clearTypes();
        this.#next = undefined;
        this.#later = undefined;
        this.#page = undefined;
        this.listWarning = undefined;
    }
    log: (s: string) => void = () => {};
    /** Called after the list of event types was read again because the server said it changed. */
    onListChanged?: () => void;
    /** Set while this connection has asked for change notices, or is about to again. */
    #listening?: object;
    /** What the first page held when it was last read, to tell whether a change was missed. */
    #firstPage?: string;
    #relisting = false;
    #relistAgain = false;
    #relistTimer?: NodeJS.Timeout;
    #listeners = new Map<string | number, (method: string, params: Json) => void>();
    #keys = new Map<string, (id: string | number) => void>();
    readonly #opening = new LocalOpening();
    #closed = false;
    /** When a request of each method last found its session gone, until one is answered. */
    #lost = new Map<string, number>();

    /**
     * Whether this server may be used if it speaks the design sketch that came before SEP-3415 (the
     * form ChatGPT reads): it advertises a top-level `events` capability and uses the sketch's error
     * codes. The SEP says that key "is not part of this extension", so using such a server is outside
     * it. The helper allows it unless MCP_EVENTS_PRE_STANDARD says otherwise (`preStandardPolicy`).
     */
    readonly preStandard: boolean;

    constructor(name: string, cfg: UpstreamConfig, o: { preStandard?: boolean; publisherAccess?: PublisherAccess; httpSession?: EventsConnection['httpSession'] } = {}) {
        this.preStandard = o.preStandard === true;
        this.name = name;
        this.cfg = cfg;
        this.publisherAccess = o.publisherAccess;
        this.httpSession = o.httpSession;
        if (o.publisherAccess && (!isHttp(cfg) || cfg.url !== o.publisherAccess.url || cfg.headersHelper || Object.keys(cfg.headers ?? {}).length))
            throw new LocalError('Use the exact authorized publisher without other credentials.');
        this.fingerprint = fingerprintOf(cfg, o.publisherAccess?.id);
    }

    get origin(): string {
        return isHttp(this.cfg) ? this.cfg.url : [this.cfg.command, ...(this.cfg.args ?? [])].join(' ');
    }

    /** The protocol revision this connection settled on. */
    get revision(): string | undefined {
        return this.client?.getNegotiatedProtocolVersion?.();
    }

    /**
     * The server's settings for the extension, if it advertised Events as SEP-3415 defines it: under
     * `capabilities.extensions["io.modelcontextprotocol/events"]`, on protocol revision 2026-07-28 or
     * later. A client must not send `events/*` to a server that has not.
     */
    get extension(): { listChanged?: boolean } | undefined {
        const caps = this.rawCaps ?? (this.client?.getServerCapabilities() as Json | undefined);
        const ext = (caps?.extensions as Json | undefined)?.[EVENTS_EXTENSION];
        if (typeof ext !== 'object' || ext === null) return undefined;
        const revision = this.revision;
        return typeof revision === 'string' && revision >= FIRST_REVISION ? (ext as { listChanged?: boolean }) : undefined;
    }

    /** Whether this is a pre-standard server that may be used, advertising the sketch's top-level `events` key. */
    get #sketch(): boolean {
        if (!this.preStandard || this.extension) return false;
        const caps = this.rawCaps ?? (this.client?.getServerCapabilities() as Json | undefined);
        return typeof caps?.events === 'object' && caps.events !== null;
    }

    /**
     * `'extensions'` when the server advertised Events as the SEP defines it; `'pre-standard'` for a
     * server that advertises only the earlier form, where that form is allowed; nothing otherwise.
     */
    get declaration(): 'extensions' | 'pre-standard' | undefined {
        return this.extension ? 'extensions' : this.#sketch ? 'pre-standard' : undefined;
    }

    /**
     * Why a server that looks as if it has events is left alone, if that is so: it advertises them
     * somewhere the SEP does not define. Said to the user; it changes nothing about what is sent.
     */
    get outsideTheSpec(): string | undefined {
        if (this.declaration) return undefined;
        const caps = this.rawCaps ?? (this.client?.getServerCapabilities() as Json | undefined);
        const ext = (caps?.extensions as Json | undefined)?.[EVENTS_EXTENSION];
        if (typeof ext === 'object' && ext !== null) return `it advertises Events on a protocol revision older than ${FIRST_REVISION}, which the Events extension is not defined for`;
        if (caps?.events !== undefined && caps.events !== null) return 'it advertises events only under a top-level "events" capability from before the standard (the form ChatGPT reads), not as the Events extension (SEP-3415) defines, and MCP_EVENTS_PRE_STANDARD has turned that form off for it';
        return undefined;
    }

    /**
     * Whether this connection carries credentials of the user's (a header from their config).
     * `events/subscribe` and `events/unsubscribe` must be called with an authenticated principal,
     * so webhook delivery is used only on such a connection.
     */
    get authenticated(): boolean {
        return !!this.publisherAccess || !!this.httpSession?.active || isHttp(this.cfg) && (Object.keys(this.cfg.headers ?? {}).length > 0 || !!this.cfg.headersHelper);
    }

    /** Whether the server is a local process spoken to over stdio (not Streamable HTTP). */
    get stdio(): boolean {
        return !isHttp(this.cfg);
    }

    get connected(): boolean {
        return !!this.client && !this.#closed;
    }

    /** Taps outgoing requests (before connect) to learn the ids of `events/stream` requests. */
    #wrap(transport: Transport): Transport {
        const send = transport.send.bind(transport);
        transport.send = (message, options) => {
            const m = message as { id?: string | number; method?: string; params?: { _meta?: Json } };
            const key = m.params?._meta?.[STREAM_KEY];
            if (typeof key === 'string' && m.id !== undefined) {
                this.#keys.get(key)?.(m.id);
                this.#keys.delete(key);
                const { [STREAM_KEY]: _drop, ...rest } = m.params!._meta!;
                message = { ...m, params: { ...m.params, _meta: rest } } as typeof message;
            }
            return send(message, options);
        };
        this.rawCaps = undefined;
        watchCapabilities(transport, caps => { this.rawCaps = caps; });
        return transport;
    }

    /**
     * Taps incoming messages, after connect: the SDK installs and chains its own handlers
     * while it negotiates the protocol version, so a tap set earlier breaks it on 2026-07-28.
     */
    #tap(transport: Transport): void {
        const final = transport.onmessage;
        transport.onmessage = (msg, extra) => {
            const m = msg as { method?: string; params?: Json };
            if (m.method === 'notifications/events/list_changed') {
                void this.#relist();
                return;
            }
            if (typeof m.method === 'string' && m.method.startsWith('notifications/events/')) {
                const sid = (m.params?._meta as Json | undefined)?.[SUB_ID] as string | number | undefined;
                if (sid !== undefined) this.#listeners.get(sid)?.(m.method, m.params ?? {});
                return; // handled here; the SDK has no handler for these
            }
            final?.(msg, extra as never);
        };
    }

    async connect(timeoutMs: number): Promise<void> {
        if (isHttp(this.cfg)) return this.#open('auto', timeoutMs);
        return this.#opening.run(timeoutMs, (mode, remaining) => this.#open(mode, remaining));
    }

    async #open(mode: 'auto' | 'legacy', timeoutMs: number): Promise<void> {
        this.error = undefined;
        const client = new Client(
            { ...host.client },
            { capabilities: { extensions: { [EVENTS_EXTENSION]: {} } } as never, versionNegotiation: { mode } }
        );
        const cfg = this.cfg;
        let headers: Record<string, string> = {};
        if (isHttp(cfg)) {
            try {
                // Run anew for each connection, as Claude Code does: what it prints goes over the static headers.
                headers = { ...(cfg.headers ?? {}), ...(cfg.headersHelper ? await runHeadersHelper(cfg.headersHelper, this.name, cfg.url) : {}) };
            } catch (e) {
                this.error = describeError(e);
                throw e;
            }
            secrets.add(...Object.values(headers));
        }
        const transport = isHttp(cfg)
            ? new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers }, fetch: boundedFetch(MAX_RESPONSE_BYTES, this.publisherAccess?.fetch ?? this.httpSession?.fetch ?? fetch, (event) => this.#watchHeaders.get(event) ?? this.eventTypes.find((t) => t.name === event)?.headers ?? this.#history.get(event)?.type.headers) })
            : new LocalTransport({
                  command: cfg.command,
                  args: cfg.args ?? [],
                  // Not this process's whole environment (which holds the plugin's own settings and whatever
                  // else the user exported): the small set the MCP SDK passes by default, plus what the
                  // server's own config asks for.
                  env: { ...getDefaultEnvironment(), ...(cfg.env ?? {}) },
                  cwd: cfg.cwd,
                  stderr: 'ignore'
              });
        if (!isHttp(cfg)) this.#opening.own(transport);
        let timer: NodeJS.Timeout | undefined;
        const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new LocalError(`no answer within ${timeoutMs} ms`)), timeoutMs);
        });
        try {
            await Promise.race([client.connect(this.#wrap(transport)), deadline]);
            this.#tap(transport);
            this.client = client;
            this.#closed = false;
            client.onclose = () => {
                if (this.client !== client) return;
                this.#resetCatalog();
                this.#closed = true;
                // The opt-in to change notices went with the connection: it is made again on the next one.
                this.#listening = undefined;
            };
            // If the handshake supplied no raw capabilities, request them on the established session.
            if (!this.declaration && (client.getNegotiatedProtocolVersion?.() ?? '') >= FIRST_REVISION) {
                await Promise.race([client.discover().catch(() => undefined), deadline]);
            }
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            this.needsSignIn = !(e instanceof LocalError) && /401|unauthori[sz]ed|invalid_token|www-authenticate/i.test(msg);
            // In this plugin's own words: a server's error text is not repeated (it reaches a model).
            this.error = e instanceof LocalError ? e.message : this.needsSignIn ? host.signIn : describeError(e);
            await client.close().catch(() => {});
            throw e;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async close(): Promise<void> {
        this.#resetCatalog();
        this.#closed = true;
        await this.#opening.cancel();
        this.#listening = undefined;
        await this.client?.close().catch(() => {});
    }

    /**
     * Asks to be told when the server's event types change, if it said it sends such notices
     * (`listChanged: true`): opts in with `eventsListChanged` on a `subscriptions/listen` stream.
     */
    async #listenForChanges(): Promise<void> {
        const client = this.client;
        if (this.extension?.listChanged !== true || this.#listening || !client) return;
        const mine = (this.#listening = {});
        const current = () => this.connected && this.client === client && this.#listening === mine;
        // Over HTTP the stream can end by itself (a proxy, a restart, a long silence) while the
        // connection stays in use. The SDK does not ask again, so it is asked again here.
        for (let wait = RELISTEN_MIN_MS, opened = 0; current(); wait = Math.min(wait * 2, RELISTEN_MAX_MS)) {
            try {
                const stream = await client.listen({ eventsListChanged: true } as never, { timeout: 15000 });
                if (!current()) return void stream.close().catch(() => {});
                if (opened) await this.#missedChange();
                opened = Date.now();
                if ((await stream.closed) === 'local') return;
                if (Date.now() - opened >= RELISTEN_STEADY_MS) wait = RELISTEN_MIN_MS;
            } catch (e) {
                if (!current()) return;
                // Refused, or never opened: left alone until the event types are listed again.
                if (!opened || errorCode(e) !== undefined) {
                    this.#listening = undefined;
                    this.log(`${this.name}: could not listen for changes to its event types (${describeError(e)})`);
                    return;
                }
            }
            await new Promise<void>((done) => setTimeout(done, Math.round(wait * (0.5 + Math.random() / 2))).unref());
        }
    }

    /** After a time without change notices: the event types are listed again only if the first page is no longer what it was. */
    async #missedChange(): Promise<void> {
        const before = this.#firstPage;
        const now = await this.#req('events/list', {}, ListResult).catch(() => undefined);
        if (now && before !== undefined && before === this.#firstPage && digest(now) !== before) await this.#relist();
    }

    /** `notifications/events/list_changed`: read the event types again. */
    async #relist(): Promise<void> {
        if (!this.connected) return;
        if (this.#relisting || this.#relistTimer) {
            this.#relistAgain = true;
            return;
        }
        this.#relisting = true;
        this.#relistAgain = false;
        try {
            await this.list();
            this.onListChanged?.();
        } catch (e) {
            this.log(`${this.name}: events/list failed after a change notice (${describeError(e)})`);
        } finally {
            this.#relisting = false;
            // Coalesce bursts, including a server notifying on each read.
            if (this.connected) this.#relistTimer = setTimeout(() => {
                this.#relistTimer = undefined;
                if (this.#relistAgain) void this.#relist();
            }, 1000).unref();
        }
    }

    #req<T extends z.ZodType>(method: string, params: Json, schema: T, options?: { signal?: AbortSignal; timeout?: number }) {
        if (!this.client) throw new Error(`server ${this.name} is not connected`);
        // A client MUST NOT send events/* to a server that has not advertised the extension.
        if (!this.declaration) throw new LocalError('this server does not advertise the Events extension');
        const client = this.client;
        const session = (client.transport as { sessionId?: string } | undefined)?.sessionId;
        const sent = (client.request({ method, params }, schema, options as never) as Promise<z.infer<T>>).then((answer) => {
            this.#lost.delete(method);
            return answer;
        }, (e: unknown) => {
            // A server that no longer knows its Mcp-Session-Id (it restarted, say) answers 404, and a new
            // session has to be started: the next use connects again. One that answers 404 whatever the
            // session is not asked for a new one each time.
            if (session && errorCode(e) === undefined && (e as { status?: unknown } | null)?.status === 404) {
                const open = this.client === client && !this.#closed;
                if (!open || Date.now() - (this.#lost.get(method) ?? 0) >= NEW_SESSION_MS) {
                    if (open) {
                        this.#lost.set(method, Date.now());
                        void this.close();
                    }
                    throw new LocalError('the server ended the session; connecting again');
                }
            }
            // Refused for its credentials, on a connection whose headers come from a headersHelper: the
            // next use connects again, which runs the helper again (a short-lived token has run out).
            if (isHttp(this.cfg) && this.cfg.headersHelper && errorCode(e) === undefined && /\b(401|403)\b|unauthori[sz]ed|invalid_token/i.test(e instanceof Error ? e.message : '')) void this.close();
            throw e;
        });
        // The sketch numbered its errors -32011 to -32015; the SEP moved the same five to -32023 to -32027.
        return this.declaration === 'pre-standard'
            ? sent.catch((e: unknown) => {
                  const code = errorCode(e);
                  throw code !== undefined && code <= -32011 && code >= -32015 ? Object.assign(new Error('the server answered an error'), { code: code - 12 }) : e;
              })
            : sent;
    }

    /** Initial discovery or an explicit refresh. Supersedes outstanding pages. */
    async list(): Promise<EventType[]> {
        this.#clearTypes();
        if (!this.declaration) return [];
        this.#next = undefined;
        this.#later = undefined;
        this.#page = undefined;
        const out = await this.#readPage(++this.#generation);
        void this.#listenForChanges();
        return out;
    }

    async continueList(token: string): Promise<EventType[]> {
        if (!this.connected || !this.#next || token !== this.#next.token) throw new LocalError('That page is no longer available for this server. List its event types again.');
        this.publisherAccess?.check();
        if (!this.#page) {
            const generation = this.#generation;
            this.#page = this.#readPage(generation, this.#next).finally(() => {
                if (this.#generation === generation) this.#page = undefined;
            });
        }
        return this.#page;
    }

    /**
     * The event type by that name, as a saved watch needs it. A type past the pages listed so far is
     * looked for in the later ones, up to LATER_PAGES of them, without changing the page an agent is
     * shown or its token. Each page is read once for all watches. Undefined when it is not found.
     */
    async find(name: string): Promise<Declared | undefined> {
        for (;;) {
            const known = this.knownEventTypes.find((t) => t.name === name);
            if (known) return known;
            if (!this.connected) return undefined;
            if (!this.#later && this.#next) this.#later = { types: new Map(), cursor: this.#next.cursor, rest: this.#next.rest, seen: new Set(this.#next.seen), pages: 0, over: false };
            const later = this.#later;
            if (!later) return undefined;
            const found = later.types.get(name);
            if (found || later.over) return found;
            await (later.reading ??= this.#readLater(later).finally(() => (later.reading = undefined)));
        }
    }

    async #readLater(later: LaterPages): Promise<void> {
        const generation = this.#generation;
        try {
            const r = later.rest ?? (await this.#listPage(later.cursor));
            if (generation !== this.#generation) return void (later.over = true);
            this.publisherAccess?.check();
            later.rest = undefined;
            for (const e of r.events) {
                const type = this.#accept(e);
                if (type) later.types.set(type.name, { name: type.name, delivery: type.delivery, headers: type.headers });
            }
            later.cursor = r.nextCursor;
            later.over = r.nextCursor === undefined || r.nextCursor.length > 4096 || later.seen.has(r.nextCursor) || ++later.pages >= LATER_PAGES || later.types.size >= LATER_TYPES;
            if (r.nextCursor !== undefined) later.seen.add(r.nextCursor);
        } catch (e) {
            // Not asked for again until the event types are listed anew.
            later.over = true;
            this.log(`${this.name}: the later pages of its event types could not be read (${describeError(e)})`);
        }
    }

    /** One page of `events/list`. An empty string is a cursor like any other; a server that means the end by it and refuses it has no more pages. */
    async #listPage(cursor: string | undefined): Promise<ListPage> {
        try {
            return (await this.#req('events/list', cursor === undefined ? {} : { cursor }, ListResult)) as ListPage;
        } catch (e) {
            if (cursor === '' && errorCode(e) !== undefined) return { events: [] };
            throw e;
        }
    }

    /** An event type as the server lists it, checked and cleaned; undefined when it is left out. */
    #accept(e: RawEventType): EventType | undefined {
        const delivery = e.delivery.filter((d): d is DeliveryMode => d === 'poll' || d === 'push' || d === 'webhook');
        if (this.acceptDelivery && !this.acceptDelivery(delivery)) return undefined;
        // A name is any text of a reasonable length with no control characters in it.
        // eslint-disable-next-line no-control-regex
        if (!delivery.length || typeof e.name !== 'string' || !e.name.length || e.name.length > 128 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(e.name)) return undefined;
        // Not one that is, or holds, a secret this process knows (a server echoing back its token as a name).
        if (secrets.scrub(e.name) !== e.name) return undefined;
        // An event type whose header annotations break the transport's rules is left out (SEP-3415).
        const scan = scanHeaders(e.inputSchema);
        if ('invalid' in scan) {
            this.log(`${this.name}: ${shownEvent(e.name)} is left out because an x-mcp-header annotation in its inputSchema is invalid (${scan.invalid})`);
            return undefined;
        }
        return { name: e.name, description: typeof e.description === 'string' ? secrets.scrub(e.description).slice(0, 2000) : undefined, delivery: [...new Set(delivery)], inputSchema: secrets.scrubDeep(tameSchema(e.inputSchema)), payloadSchema: secrets.scrubDeep(tameSchema(e.payloadSchema)), headers: scan.declarations };
    }

    async #readPage(generation: number, resume?: { cursor?: string; rest?: ListPage; seen: Set<string> }) {
        const out: EventType[] = [];
        const seen = new Set(resume?.seen);
        let cursor = resume?.cursor, rest = resume?.rest;
        let warning: string | undefined;
        for (let page = 0; page < 20; page++) {
            const r = rest ?? await this.#listPage(cursor);
            if (generation !== this.#generation || !this.connected) throw new LocalError('The event catalog changed. List its event types again.');
            this.publisherAccess?.check();
            if (!resume && page === 0) this.#firstPage = digest(r);
            rest = undefined;
            for (const [index, e] of r.events.entries()) {
                const type = this.#accept(e);
                if (!type || out.some((t) => t.name === type.name)) continue;
                out.push(type);
                if (out.length === 200) {
                    if (index + 1 < r.events.length) rest = { events: r.events.slice(index + 1), nextCursor: r.nextCursor };
                    break;
                }
            }
            cursor = undefined;
            if (rest || r.nextCursor === undefined) break;
            // An empty cursor given again is how some servers say there is no more.
            if (r.nextCursor === '' && seen.has('')) break;
            if (r.nextCursor.length > 4096 || seen.size >= 512 || seen.has(r.nextCursor)) {
                warning = 'The server returned a repeated cursor or exceeded the pagination limit.';
                break;
            }
            seen.add(r.nextCursor);
            cursor = r.nextCursor;
            if (out.length === 200) break;
        }
        this.#next = rest || cursor !== undefined ? { token: randomUUID(), cursor, rest, seen } : undefined;
        this.listWarning = warning;
        for (const type of out) if (this.#watchHeaders.has(type.name)) this.#watchHeaders.set(type.name, type.headers);
        if (resume) this.#advance(out);
        this.eventTypes = out;
        return out;
    }

    poll(p: { name: string; arguments: Json; cursor: string | null; maxAgeMs?: number; maxEvents?: number }) {
        return this.#req('events/poll', p, PollResult) as Promise<{ events: Occurrence[]; cursor?: string | null; truncated?: boolean; hasMore?: boolean; nextPollMs?: number }>;
    }

    /**
     * Opens one `events/stream` (push). `done` settles when the stream ends: resolves on
     * the server's graceful close, rejects on an error response or a lost connection.
     * `cancel()` ends it (on stdio the SDK sends `notifications/cancelled`).
     */
    stream(p: { name: string; arguments: Json; cursor: string | null; maxAgeMs?: number; heartbeatMs?: number }, on: StreamHandlers) {
        const ac = new AbortController();
        const key = randomUUID();
        let sid: string | number | undefined;
        this.#keys.set(key, (id) => {
            sid = id;
            this.#listeners.set(id, (method, params) => {
                if (method === 'notifications/events/event') on.event(params as unknown as Occurrence);
                else if (method === 'notifications/events/active') on.active?.(params as never);
                else if (method === 'notifications/events/heartbeat') on.heartbeat?.(params as never);
                else if (method === 'notifications/events/error') on.error?.(params);
                else if (method === 'notifications/events/terminated') on.terminated?.(params as never);
            });
        });
        const done = this.#req('events/stream', { ...p, _meta: { [STREAM_KEY]: key } }, Loose, { signal: ac.signal, timeout: FOREVER })
            .then(() => undefined)
            .finally(() => {
                this.#keys.delete(key);
                if (sid !== undefined) this.#listeners.delete(sid);
            });
        return { done, cancel: () => ac.abort() };
    }

    subscribe(p: { name: string; arguments: Json; delivery: { mode: 'webhook'; url: string; secret: string }; cursor: string | null; ttlMs?: number | null; maxAgeMs?: number }) {
        return this.#req('events/subscribe', p, SubscribeResult) as Promise<{ id: string; refreshBefore?: string | null; cursor?: string | null; truncated?: boolean; deliveryStatus?: Json }>;
    }

    unsubscribe(p: { name: string; arguments: Json; delivery: { url: string } }) {
        return this.#req('events/unsubscribe', p, Loose);
    }
}

// One Durable Object per watch key: that key's watches, cursors and recently received events.
//
// A watch key is a capability. The bot gets one from its first watch_event and keeps it in its
// "Watch an app" routine, which passes it to check_events on every poll. Nobody signs in.
//
// Everything a user's watches say is stored encrypted (AES-GCM) under a key derived from their
// watch key, which this hub never stores: the object is named by the watch key's hash, and each
// call brings the derived key with it. Storage alone shows only ids, timestamps and ciphertext.
//
// Nothing polls on a timer. checkEvents polls each watch once, keeps what is new, and returns every
// event received in the last day. Grok's trigger starts a run only for event ids it hasn't seen,
// so a check made by hand never hides an event from the routine. A key unused for 30 days is
// deleted with everything it holds.
//
// Grok's trigger stops checking, silently, after its checks fail. So a check always answers within
// CHECK_DEADLINE_MS, whatever the publishers do: a slow poll goes on after the answer, and what it
// finds comes with the next check. If the routine stops anyway, stalled() says since when, and the
// other tools and the Mac helper pass that on, so Grok can re-save the routine and report what it
// missed. A re-saved trigger counts whatever its first check lists as seen, and that check can come
// an interval or more later, after a check made by hand: so once Grok has been told, events that
// arrive after are left out of the next HOLD_CHECKS checks, for at most HOLD_MS.
//
// A server that needs a sign-in is watched from the user's Mac instead: their login stays in its
// Keychain, and a helper there calls sync() to collect those watches and hand back their events.
// No login ever reaches this hub.

import { DurableObject } from 'cloudflare:workers';
import { HttpStatusError, RpcError, UpstreamMcpClient, preStandardPolicy, validateEndpointUrl, type EventType } from './shared/mcp-client.ts';

export type Env = {
    KEYS: DurableObjectNamespace<Tenant>;
    MCP_EVENTS_PRE_STANDARD?: string;
    /** "1" only under `wrangler dev`: lets tests use http://127.0.0.1 publishers. */
    DEV_ALLOW_HTTP?: string;
    OPERATOR?: string;
    ABUSE_CONTACT?: string;
    RL_NEW_KEY?: RateLimit;
    RL_KEY?: RateLimit;
    REQUIRE_LIMITS?: string;
    /** How long without a check before the routine counts as stopped; tests shorten it. */
    ROUTINE_STALL_MS?: string;
    /** The longest events stay out of checks after Grok is told the routine stopped; tests shorten it. */
    ROUTINE_HOLD_MS?: string;
};

type Row = Record<string, SqlStorageValue>;
type Watch = { id: string; server: string; event: string; args: Record<string, unknown>; note: string | null; cursor: string | null; created: string;
    /** Watched from the user's Mac, with the login in its Keychain. `waiting` until the Mac has checked it once: for the user to sign in, or just for its next round. */
    mac?: boolean; waiting?: 'sign-in' | 'first check' };
type MacServer = { url: string; types: { name: string; description?: string; delivery: string[]; inputSchema?: unknown }[] };
/** What the Mac helper sends: results for its watches, the event types of servers it is signed in to, and servers it no longer is. */
export type Sync = {
    results?: { watch?: unknown; events?: unknown; cursor?: unknown; problem?: unknown }[];
    servers?: { url?: unknown; types?: unknown }[];
    signedOut?: unknown[];
};
export type Reported = { eventId: string; watch: string; note: string | null; server: string; event: string; timestamp: string; untrustedData: string };
/** The routine has stopped checking: when it last did (null if never), and what came in since. */
export type Stalled = { lastCheck: string | null; since: string; missed: Reported[] };

const MAX_WATCHES = 32;
const MAX_EVENT_BYTES = 2048;
const KEEP_EVENTS = 100;
const KEEP_MS = 24 * 60 * 60 * 1000;
const IDLE_MS = 30 * 24 * 60 * 60 * 1000;
// Grok gives a check about 30 seconds, and stops the routine after failed ones.
const CHECK_DEADLINE_MS = 10_000;
// The routine checks every 10 minutes: two missed checks, and a margin.
const STALL_MS = 25 * 60 * 1000;
// The re-saved routine's first check, and one made by hand before it. An hour without two checks
// means the routine stopped again, and Grok is told again, with these events.
const HOLD_CHECKS = 2;
const HOLD_MS = 60 * 60 * 1000;
const LINK_MS = 15 * 60 * 1000;
const MAC_SEEN_EVERY_MS = 10 * 60 * 1000;
const MAC_AWAY_MS = 24 * 60 * 60 * 1000;
const MAX_TYPES_BYTES = 64 * 1024;

// Servers known by name. Any other can be named by its https URL. Hugging Face offers events only
// at its signed-in address.
export const BUILTIN_SERVERS: Record<string, string> = {
    demo: 'https://event-feeds.idosalomon.workers.dev/mcp',
    huggingface: 'https://huggingface.co/mcp?login',
};

export function serverUrl(server: string, allowHttp: boolean): string {
    const known = BUILTIN_SERVERS[server];
    if (known) return known;
    if (!/^https?:\/\//.test(server)) throw new Error(`Unknown server "${server}". Built in: ${Object.keys(BUILTIN_SERVERS).join(', ')}; or give a public server's https URL.`);
    const { href } = validateEndpointUrl(server, allowHttp, 'Server URL');
    return href === 'https://huggingface.co/mcp' ? BUILTIN_SERVERS.huggingface! : href;
}

/**
 * Whether a failed call failed for want of a sign-in. A 401 that carries a JSON-RPC error arrives as
 * that error, and a busy server may answer 429 before it says 401, so ask again.
 */
export async function needsSignIn(e: unknown, url: string): Promise<boolean> {
    if (e instanceof HttpStatusError && e.status !== 429) return e.status === 401;
    if (!(e instanceof HttpStatusError || e instanceof RpcError)) return false;
    for (let tries = 0; tries < 4; tries++) {
        if (tries) await new Promise((r) => setTimeout(r, 500 * tries));
        const res = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
            headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'events/list' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'events/list', params: {} }) }).catch(() => undefined);
        await res?.body?.cancel();
        if (res?.status !== 429) return res?.status === 401;
    }
    return false;
}
export const shown = (types: { name: string; description?: string; delivery: string[]; inputSchema?: unknown }[]) =>
    JSON.stringify(types.map((t) => ({ name: t.name, description: t.description, delivery: t.delivery, arguments: t.inputSchema })));

export function client(server: string, env: Env): UpstreamMcpClient {
    const allowHttp = env.DEV_ALLOW_HTTP === '1';
    return new UpstreamMcpClient(server, { url: serverUrl(server, allowHttp) }, preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD)(server), allowHttp);
}

export async function eventTypes(c: UpstreamMcpClient): Promise<EventType[]> {
    await c.initialize();
    return (await c.listEventTypes()).eventTypes;
}

// ---- Encryption at rest -------------------------------------------------------------------------

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function aes(secret: Uint8Array): Promise<CryptoKey> {
    if (!(secret instanceof Uint8Array) || secret.byteLength !== 32) throw new Error('Missing storage key.');
    return crypto.subtle.importKey('raw', new Uint8Array(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))));
    return b64(iv) + '.' + b64(sealed);
}
export async function unseal<T>(key: CryptoKey, text: string): Promise<T> {
    const [iv, body] = text.split('.');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv!) }, key, unb64(body!));
    return JSON.parse(new TextDecoder().decode(plain)) as T;
}
/** A stable, keyed id for an event, so a repeat is skipped without storing the publisher's id in the clear. */
async function eventRowId(secret: Uint8Array, eventId: string): Promise<string> {
    const k = await crypto.subtle.importKey('raw', new Uint8Array(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('event:' + eventId)));
    return [...mac.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Tenant extends DurableObject<Env> {
    #sql: SqlStorage;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.#sql = ctx.storage.sql;
        this.#schema();
    }

    #schema() {
        this.#sql.exec(`CREATE TABLE IF NOT EXISTS watch (id TEXT PRIMARY KEY, created TEXT NOT NULL, sealed TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS event (id TEXT PRIMARY KEY, watch TEXT NOT NULL, received INTEGER NOT NULL, sealed TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS server (id TEXT PRIMARY KEY, sealed TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
        // Since when checks are counted here: a key made before this has no lastCheck yet.
        this.#sql.exec(`INSERT OR IGNORE INTO meta (k, v) VALUES ('counting', ?)`, new Date().toISOString());
    }

    async #watches(key: CryptoKey): Promise<Watch[]> {
        const rows = this.#sql.exec('SELECT id, created, sealed FROM watch ORDER BY created').toArray();
        return Promise.all(rows.map(async (r: Row) => ({ ...(await unseal<Omit<Watch, 'id' | 'created'>>(key, String(r.sealed))), id: String(r.id), created: String(r.created) })));
    }

    async #insert(key: CryptoKey, w: Watch) {
        const { id, created, ...secret } = w;
        this.#sql.exec('INSERT INTO watch (id, created, sealed) VALUES (?, ?, ?)', id, created, await seal(key, secret));
    }

    /** Re-seal an existing watch. A watch removed while a check was polling stays removed. */
    async #update(key: CryptoKey, w: Watch) {
        const { id, created: _created, ...secret } = w;
        this.#sql.exec('UPDATE watch SET sealed = ? WHERE id = ?', await seal(key, secret), id);
    }

    async #keep(secret: Uint8Array, key: CryptoKey, item: Reported) {
        this.#sql.exec('INSERT OR IGNORE INTO event (id, watch, received, sealed) VALUES (?, ?, ?, ?)',
            await eventRowId(secret, item.eventId), item.watch, Date.now(), await seal(key, item));
    }

    #meta(k: string): string | undefined {
        const v = this.#sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v;
        return v === undefined ? undefined : String(v);
    }
    #setMeta(k: string, v: string) {
        this.#sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
    }
    #ms(name: 'ROUTINE_STALL_MS' | 'ROUTINE_HOLD_MS', otherwise: number): number {
        const v = Number(this.env[name]);
        return v > 0 ? v : otherwise;
    }

    /** Servers the user's Mac is signed in to, with their event types. */
    async #macServers(key: CryptoKey): Promise<MacServer[]> {
        return Promise.all(this.#sql.exec('SELECT sealed FROM server').toArray().map((r: Row) => unseal<MacServer>(key, String(r.sealed))));
    }

    #count(): number {
        return Number(this.#sql.exec('SELECT count(*) AS n FROM watch').one().n);
    }

    async #touch() {
        this.#setMeta('lastUsed', new Date().toISOString());
        await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    }

    /** A key that was never handed out, or was deleted, holds nothing: refuse it rather than open it. */
    exists(): boolean {
        return this.#meta('created') !== undefined;
    }

    async create() {
        this.#sql.exec(`INSERT OR IGNORE INTO meta (k, v) VALUES ('created', ?)`, new Date().toISOString());
        await this.#touch();
    }

    async watchEvent(secret: Uint8Array, server: string, event: string, args: Record<string, unknown>, note: string | null) {
        const key = await aes(secret);
        await this.#touch();
        if (this.#count() >= MAX_WATCHES) throw new Error('Too many watches. Remove one with unwatch_event.');
        const watch: Watch = { id: 'w-' + crypto.randomUUID().slice(0, 8), server, event, args, note, cursor: null, created: new Date().toISOString() };
        const offered = (types: { name: string; delivery: string[] }[]) => {
            const type = types.find((t) => t.name === event);
            if (!type) throw new Error(`${server} has no event "${event}". It offers: ${types.map((t) => t.name).join(', ') || 'none'}.`);
            if (!type.delivery.includes('poll')) throw new Error(`"${event}" is not offered by polling, which this hub uses.`);
        };
        const url = serverUrl(server, this.env.DEV_ALLOW_HTTP === '1');
        const signedIn = (await this.#macServers(key)).find((s) => s.url === url);
        if (signedIn) {
            offered(signedIn.types);
            await this.#insert(key, { ...watch, mac: true, waiting: 'first check' });
            return { watch: watch.id, alreadyHappened: [] as Reported[], needsSignIn: false };
        }
        try {
            const c = client(server, this.env);
            const types = await eventTypes(c);
            offered(types);
            const first = await c.poll({ name: event, arguments: args, cursor: null }, types.find((t) => t.name === event)!.headers);
            await this.#insert(key, { ...watch, cursor: first.cursor ?? null });
            return { watch: watch.id, alreadyHappened: first.events.map((e) => report(watch, e)), needsSignIn: false };
        } catch (e) {
            if (!(await needsSignIn(e, url))) throw e;
            // The Mac checks the event's name once the user has signed in there.
            await this.#insert(key, { ...watch, mac: true, waiting: 'sign-in' });
            return { watch: watch.id, alreadyHappened: [] as Reported[], needsSignIn: true };
        }
    }

    /** The event types of a server the user's Mac is signed in to, if it is. */
    async macEventTypes(secret: Uint8Array, url: string): Promise<string | undefined> {
        const found = (await this.#macServers(await aes(secret))).find((s) => s.url === url);
        return found && shown(found.types);
    }

    /**
     * The Mac helper's one call: what its watches found, then the watches it should run next. It only
     * ever asks servers the user signed in to on that Mac, whatever is listed here.
     */
    async sync(secret: Uint8Array, body: Sync) {
        const key = await aes(secret);
        const seen = Date.parse(this.#meta('macSeen') ?? '');
        if (!(Date.now() - seen < MAC_SEEN_EVERY_MS)) this.#setMeta('macSeen', new Date().toISOString());
        for (const s of (Array.isArray(body.servers) ? body.servers : []).slice(0, 16)) {
            if (typeof s?.url !== 'string' || !Array.isArray(s.types)) continue;
            const types = s.types.filter((t) => t && typeof t.name === 'string' && Array.isArray(t.delivery)).slice(0, 200)
                .map((t) => ({ name: t.name, description: t.description, delivery: t.delivery, inputSchema: t.inputSchema }));
            if (JSON.stringify(types).length > MAX_TYPES_BYTES) for (const t of types) delete t.inputSchema;
            const url = serverUrl(s.url, this.env.DEV_ALLOW_HTTP === '1');
            this.#sql.exec('INSERT INTO server (id, sealed) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET sealed = excluded.sealed', await eventRowId(secret, 'server:' + url), await seal(key, { url, types } satisfies MacServer));
        }
        const watches = new Map((await this.#watches(key)).filter((w) => w.mac).map((w) => [w.id, w]));
        for (const url of (Array.isArray(body.signedOut) ? body.signedOut : []).slice(0, 16)) {
            this.#sql.exec('DELETE FROM server WHERE id = ?', await eventRowId(secret, 'server:' + url));
            for (const w of watches.values()) {
                if (w.waiting === 'sign-in' || serverUrl(w.server, this.env.DEV_ALLOW_HTTP === '1') !== url) continue;
                const next: Watch = { ...w, waiting: 'sign-in' };
                await this.#update(key, next);
                watches.set(w.id, next);
            }
        }
        for (const r of (Array.isArray(body.results) ? body.results : []).slice(0, MAX_WATCHES)) {
            const w = watches.get(String(r?.watch));
            if (!w) continue;
            if (typeof r.problem === 'string') {
                await this.#keep(secret, key, said(w, `problem:${new Date().toISOString().slice(0, 10)}:${r.problem.slice(0, 60)}`, 'agentpolyfill.watch_problem', r.problem.slice(0, 500)));
                continue;
            }
            if (w.waiting === 'sign-in') await this.#keep(secret, key, said(w, 'started', 'agentpolyfill.watch_started', 'The user signed in and this watch is running. Only changes from now on are reported, so check the current state once if a connector can.'));
            for (const e of (Array.isArray(r.events) ? r.events : []).slice(0, KEEP_EVENTS))
                if (e && typeof e.eventId === 'string' && typeof e.name === 'string' && typeof e.timestamp === 'string') await this.#keep(secret, key, report(w, e));
            const next: Watch = { ...w, waiting: undefined, cursor: typeof r.cursor === 'string' || r.cursor === null ? r.cursor : w.cursor };
            if (w.waiting || next.cursor !== w.cursor) await this.#update(key, next);
            watches.set(w.id, next);
        }
        // The helper tells the user on their Mac if Grok's routine has stopped checking.
        const stalled = await this.stalled(secret);
        return { watches: [...watches.values()].map((w) => ({ id: w.id, server: serverUrl(w.server, this.env.DEV_ALLOW_HTTP === '1'), event: w.event, arguments: w.args, cursor: w.cursor, created: w.created, fresh: !!w.waiting })),
            ...(stalled ? { routineStalled: { since: stalled.since, never: stalled.lastCheck === null } } : {}) };
    }

    /** A one-time sign-in code's object holds only the sealed watch key, until it is used or 15 minutes pass. */
    async putLink(sealed: string) {
        this.#setMeta('link', sealed);
        await this.ctx.storage.setAlarm(Date.now() + LINK_MS);
    }
    async takeLink(): Promise<string | undefined> {
        const sealed = this.#meta('link');
        if (sealed !== undefined) await this.deleteAll();
        return sealed;
    }

    /** Watches being polled now, so a check doesn't poll one again before the last poll ends. */
    #polling = new Set<string>();

    /**
     * Poll every watch once and return the events of the last day. It answers within
     * CHECK_DEADLINE_MS and doesn't fail for a publisher's sake: Grok's trigger stops after failed
     * checks. With poll false (the key is over its rate limit) it only returns what is stored.
     */
    async checkEvents(secret: Uint8Array, poll = true) {
        const key = await aes(secret);
        await this.#touch();
        this.#setMeta('lastCheck', new Date().toISOString());
        const errors: string[] = [];
        if (!poll) errors.push('Not polled this time: too many requests for this key. These are the events already received.');
        else {
            try {
                const watches = await this.#watches(key);
                const macSeen = this.#meta('macSeen');
                if (macSeen && Date.now() - Date.parse(macSeen) > MAC_AWAY_MS && watches.some((w) => w.mac && !w.waiting))
                    await this.#keep(secret, key, { eventId: 'mac:away:' + macSeen, watch: 'mac', note: null, server: 'the user\'s Mac', event: 'agentpolyfill.mac_away', timestamp: new Date().toISOString(),
                        untrustedData: `The user's Mac last checked at ${macSeen}. Watches on servers they signed in to are paused until it is on.` });
                const types = new Map<string, Promise<EventType[]>>();
                const polls = Promise.all(watches.filter((w) => !w.mac && !this.#polling.has(w.id)).map((w) => this.#poll(secret, key, w, types)
                    .catch((e) => { errors.push(`${w.id}: ${e instanceof RpcError || e instanceof Error ? e.message : String(e)}`); })));
                // A slow publisher finishes after the answer; what it sends comes with the next check.
                this.ctx.waitUntil(polls);
                let timer: ReturnType<typeof setTimeout> | undefined;
                const late = await Promise.race([polls.then(() => false), new Promise<boolean>((r) => { timer = setTimeout(r, CHECK_DEADLINE_MS, true); })]);
                clearTimeout(timer);
                if (late) errors.push('Some servers were slow to answer: what they send comes with a later check.');
            } catch (e) {
                errors.push(`Could not poll this time: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        this.#sql.exec('DELETE FROM event WHERE received < ?', Date.now() - KEEP_MS);
        this.#sql.exec('DELETE FROM event WHERE id NOT IN (SELECT id FROM event ORDER BY received DESC LIMIT ?)', KEEP_EVENTS);
        // Grok was told the routine stopped: what came after waits until its re-saved trigger has made its first check.
        const told = Date.parse(this.#meta('toldStalled') ?? '');
        const left = Number(this.#meta('holdChecks') ?? 0);
        const holding = left > 0 && Date.now() - told < this.#ms('ROUTINE_HOLD_MS', HOLD_MS);
        if (holding) this.#setMeta('holdChecks', String(left - 1));
        else if (this.#meta('toldStalled') !== undefined) this.#sql.exec(`DELETE FROM meta WHERE k IN ('toldStalled', 'holdChecks')`);
        // What a check lists is what a re-saved trigger may count as seen: stalled() reports what came after.
        const upTo = holding ? told : Date.now();
        this.#setMeta('listedUpTo', String(upTo));
        const rows = this.#sql.exec('SELECT sealed FROM event WHERE received <= ? ORDER BY received, rowid', upTo).toArray();
        const events = await Promise.all(rows.map((r: Row) => unseal<Reported>(key, String(r.sealed))));
        return { events, ...(errors.length ? { errors } : {}) };
    }

    async #poll(secret: Uint8Array, key: CryptoKey, w: Watch, types: Map<string, Promise<EventType[]>>) {
        this.#polling.add(w.id);
        try {
            const c = client(w.server, this.env);
            let known = types.get(w.server);
            if (!known) types.set(w.server, (known = eventTypes(c)));
            else await c.initialize();
            const decl = (await known).find((t) => t.name === w.event)?.headers;
            const r = await c.poll({ name: w.event, arguments: w.args, cursor: w.cursor }, decl);
            for (const e of r.events) await this.#keep(secret, key, report(w, e));
            if (r.cursor !== undefined) await this.#update(key, { ...w, cursor: r.cursor });
        } finally {
            this.#polling.delete(w.id);
        }
    }

    /**
     * Whether the routine has stopped checking: this key has watches, and no check came for
     * ROUTINE_STALL_MS. Grok's trigger stops after failed checks and says nothing, and when it is
     * re-saved it counts the events already listed as seen, so this returns those too. With
     * toGrok, Grok is about to be told: events from now on are held back from checks for a while.
     */
    async stalled(secret: Uint8Array, toGrok = false): Promise<Stalled | undefined> {
        if (!this.#count()) return undefined;
        const lastCheck = this.#meta('lastCheck') ?? null;
        const since = lastCheck ?? this.#meta('counting');
        if (!since || Date.now() - Date.parse(since) <= this.#ms('ROUTINE_STALL_MS', STALL_MS)) return undefined;
        if (toGrok) {
            this.#setMeta('toldStalled', new Date().toISOString());
            this.#setMeta('holdChecks', String(HOLD_CHECKS));
        }
        const key = await aes(secret);
        // Events no check has listed yet, including any held back after an earlier notice.
        const listed = Number(this.#meta('listedUpTo') ?? Date.parse(since));
        const rows = this.#sql.exec('SELECT sealed FROM event WHERE received > ? ORDER BY received, rowid', listed).toArray();
        const missed = await Promise.all(rows.map((r: Row) => unseal<Reported>(key, String(r.sealed))));
        return { lastCheck, since, missed };
    }

    async listWatches(secret: Uint8Array) {
        const key = await aes(secret);
        await this.#touch();
        const macSeen = this.#meta('macSeen');
        return (await this.#watches(key)).map(({ id, server, event, args, note, created, mac, waiting }) => ({ id, server, event, arguments: args, note, created,
            ...(mac ? { status: waiting === 'sign-in' ? 'waiting for the user to sign in on their Mac' : `watched from the user's Mac, last heard from around ${macSeen}` } : {}) }));
    }

    async unwatch(id: string) {
        await this.#touch();
        const before = this.#count();
        this.#sql.exec('DELETE FROM watch WHERE id = ?', id);
        this.#sql.exec('DELETE FROM event WHERE watch = ?', id);
        return before === this.#count() ? 'No such watch.' : 'Stopped.';
    }

    /** "Delete my data": every watch, cursor and event this key holds; the key stops working. */
    async deleteAll() {
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.#schema();
        return 'Deleted. This key no longer works; the next watch_event without a key starts a new one.';
    }

    async alarm() {
        const last = this.#meta('lastUsed');
        if (last && Date.now() - Date.parse(last) < IDLE_MS) return void (await this.ctx.storage.setAlarm(Date.parse(last) + IDLE_MS));
        await this.deleteAll();
    }
}

// Publisher data is untrusted: report it compactly and mark it so. The event id is unique across a
// key's watches, since Grok's trigger tells events apart by it.
function report(w: Watch, e: { eventId: string; name: string; timestamp: string; data?: Record<string, unknown> }): Reported {
    let data = JSON.stringify(e.data ?? {});
    if (data.length > MAX_EVENT_BYTES) data = data.slice(0, MAX_EVENT_BYTES) + '…';
    return { eventId: `${w.id}:${e.eventId}`, watch: w.id, note: w.note, server: w.server, event: e.name, timestamp: e.timestamp, untrustedData: data };
}

// What the hub itself has to say about a watch, told apart by its "agentpolyfill." event name.
function said(w: Watch, id: string, event: string, text: string): Reported {
    return { eventId: `${w.id}:${id}`, watch: w.id, note: w.note, server: w.server, event, timestamp: new Date().toISOString(), untrustedData: text };
}

// One Durable Object per watch key: that key's watches, cursors and recently received events.
//
// A watch key is a capability. The bot gets one from its first watch_event and keeps it in its
// "Watch an app" routine, which passes it to check_events on every poll. Nobody signs in.
//
// Nothing polls on a timer. checkEvents polls each watch once, within a time budget, keeps what
// is new, and returns every event received in the last day. Grok's trigger starts a run only for
// event ids it hasn't seen, so a check made by hand never hides an event from the routine. A key
// unused for 30 days is deleted with everything it holds.

import { DurableObject } from 'cloudflare:workers';
import { RpcError, UpstreamMcpClient, preStandardPolicy, validateEndpointUrl, type EventType } from '../../worker/src/mcp-client.ts';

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
};

type Row = Record<string, SqlStorageValue>;
type Watch = { id: string; server: string; event: string; args: Record<string, unknown>; note: string | null; cursor: string | null; created: string };
export type Reported = { eventId: string; watch: string; note: string | null; server: string; event: string; timestamp: string; untrustedData: string };

const MAX_WATCHES = 32;
const MAX_EVENT_BYTES = 2048;
const KEEP_EVENTS = 100;
const KEEP_MS = 24 * 60 * 60 * 1000;
const IDLE_MS = 30 * 24 * 60 * 60 * 1000;
const CHECK_BUDGET_MS = 20_000;

// Publishers that offer Events without sign-in. Any other public one can be named by its https URL.
export const BUILTIN_SERVERS: Record<string, string> = {
    demo: 'https://event-feeds.idosalomon.workers.dev/mcp',
};

export function serverUrl(server: string, allowHttp: boolean): string {
    const known = BUILTIN_SERVERS[server];
    if (known) return known;
    if (!/^https?:\/\//.test(server)) throw new Error(`Unknown server "${server}". Built in: ${Object.keys(BUILTIN_SERVERS).join(', ')}; or give a public server's https URL.`);
    return validateEndpointUrl(server, allowHttp, 'Server URL').href;
}

export function client(server: string, env: Env): UpstreamMcpClient {
    const allowHttp = env.DEV_ALLOW_HTTP === '1';
    return new UpstreamMcpClient(server, { url: serverUrl(server, allowHttp) }, preStandardPolicy(env.MCP_EVENTS_PRE_STANDARD)(server), allowHttp);
}

export async function eventTypes(c: UpstreamMcpClient): Promise<EventType[]> {
    await c.initialize();
    return (await c.listEventTypes()).eventTypes;
}

export class Tenant extends DurableObject<Env> {
    #sql: SqlStorage;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.#sql = ctx.storage.sql;
        this.#schema();
    }

    #schema() {
        this.#sql.exec(`CREATE TABLE IF NOT EXISTS watches (id TEXT PRIMARY KEY, server TEXT NOT NULL, event TEXT NOT NULL,
                args TEXT NOT NULL, note TEXT, cursor TEXT, created TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, received INTEGER NOT NULL, body TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    }

    #watches(): Watch[] {
        return this.#sql.exec('SELECT * FROM watches ORDER BY created').toArray().map((r: Row) => ({
            id: String(r.id), server: String(r.server), event: String(r.event), args: JSON.parse(String(r.args)),
            note: r.note === null ? null : String(r.note), cursor: r.cursor === null ? null : String(r.cursor), created: String(r.created),
        }));
    }

    async #touch() {
        this.#sql.exec(`INSERT INTO meta (k, v) VALUES ('lastUsed', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, new Date().toISOString());
        await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    }

    /** A key that was never handed out, or was deleted, holds nothing: refuse it rather than open it. */
    exists(): boolean {
        return this.#sql.exec(`SELECT 1 FROM meta WHERE k = 'created'`).toArray().length > 0;
    }

    async create() {
        this.#sql.exec(`INSERT OR IGNORE INTO meta (k, v) VALUES ('created', ?)`, new Date().toISOString());
        await this.#touch();
    }

    async watchEvent(server: string, event: string, args: Record<string, unknown>, note: string | null) {
        await this.#touch();
        if (this.#watches().length >= MAX_WATCHES) throw new Error('Too many watches. Remove one with unwatch_event.');
        const c = client(server, this.env);
        const type = (await eventTypes(c)).find((t) => t.name === event);
        if (!type) throw new Error(`${server} has no event "${event}". Call list_event_types.`);
        if (!type.delivery.includes('poll')) throw new Error(`"${event}" is not offered by polling, which this hub uses.`);
        const first = await c.poll({ name: event, arguments: args, cursor: null }, type.headers);
        const watch: Watch = { id: 'w-' + crypto.randomUUID().slice(0, 8), server, event, args, note, cursor: first.cursor ?? null, created: new Date().toISOString() };
        this.#sql.exec('INSERT INTO watches (id, server, event, args, note, cursor, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
            watch.id, server, event, JSON.stringify(args), note, watch.cursor, watch.created);
        return { watch: watch.id, alreadyHappened: first.events.map((e) => report(watch, e)) };
    }

    async checkEvents() {
        await this.#touch();
        const started = Date.now();
        const errors: string[] = [];
        const types = new Map<string, EventType[]>();
        for (const w of this.#watches()) {
            if (Date.now() - started > CHECK_BUDGET_MS) {
                errors.push(`${w.id}: not checked this time (time budget)`);
                continue;
            }
            try {
                const c = client(w.server, this.env);
                if (!types.has(w.server)) types.set(w.server, await eventTypes(c));
                else await c.initialize();
                const decl = types.get(w.server)!.find((t) => t.name === w.event)?.headers;
                const r = await c.poll({ name: w.event, arguments: w.args, cursor: w.cursor }, decl);
                const now = Date.now();
                for (const e of r.events) {
                    const item = report(w, e);
                    this.#sql.exec('INSERT OR IGNORE INTO events (id, received, body) VALUES (?, ?, ?)', item.eventId, now, JSON.stringify(item));
                }
                if (r.cursor !== undefined) this.#sql.exec('UPDATE watches SET cursor = ? WHERE id = ?', r.cursor, w.id);
            } catch (e) {
                errors.push(`${w.id}: ${e instanceof RpcError || e instanceof Error ? e.message : String(e)}`);
            }
        }
        this.#sql.exec('DELETE FROM events WHERE received < ?', Date.now() - KEEP_MS);
        this.#sql.exec('DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY received DESC LIMIT ?)', KEEP_EVENTS);
        const events = this.#sql.exec('SELECT body FROM events ORDER BY received, id').toArray().map((r: Row) => JSON.parse(String(r.body)) as Reported);
        return { events, ...(errors.length ? { errors } : {}) };
    }

    async listWatches() {
        await this.#touch();
        return this.#watches().map(({ id, server, event, args, note, created }) => ({ id, server, event, arguments: args, note, created }));
    }

    async unwatch(id: string) {
        await this.#touch();
        const before = this.#watches().length;
        this.#sql.exec('DELETE FROM watches WHERE id = ?', id);
        this.#sql.exec('DELETE FROM events WHERE id LIKE ?', id + ':%');
        return before === this.#watches().length ? 'No such watch.' : 'Stopped.';
    }

    /** "Delete my data": every watch, cursor and event this key holds; the key stops working. */
    async deleteAll() {
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.#schema();
        return 'Deleted. This key no longer works; the next watch_event without a key starts a new one.';
    }

    async alarm() {
        const last = this.#sql.exec(`SELECT v FROM meta WHERE k = 'lastUsed'`).toArray()[0]?.v;
        if (last && Date.now() - Date.parse(String(last)) < IDLE_MS) return void (await this.ctx.storage.setAlarm(Date.parse(String(last)) + IDLE_MS));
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

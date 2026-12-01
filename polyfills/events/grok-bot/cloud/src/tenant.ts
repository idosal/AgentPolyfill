// One Durable Object per signed-in Grok user: that user's publishers, watches and cursors.
//
// Nothing polls on a timer. `checkEvents` polls each watch once, within a time budget, when Grok's
// "Watch an app" routine (or the user) calls check_events, and returns only what is new. Stopping
// the routine stops all upstream traffic for this user. The SEP-3415 client is the self-hosted
// Worker's (../../worker/src/mcp-client.ts).

import { DurableObject } from 'cloudflare:workers';
import { RpcError, UpstreamMcpClient, preStandardPolicy, validateEndpointUrl, type EventType } from '../../worker/src/mcp-client.ts';

export type Env = {
    TENANTS: DurableObjectNamespace<Tenant>;
    OAUTH_KV: KVNamespace;
    TENANT_COOKIE_SECRET?: string;
    MCP_EVENTS_PRE_STANDARD?: string;
    /** "1" only under `wrangler dev`: lets tests use http://127.0.0.1 publishers. */
    DEV_ALLOW_HTTP?: string;
    OPERATOR?: string;
    ABUSE_CONTACT?: string;
    RL_SIGNIN?: RateLimit;
    RL_MCP?: RateLimit;
    REQUIRE_LIMITS?: string;
};

type Row = Record<string, SqlStorageValue>;
type Watch = { id: string; server: string; event: string; args: Record<string, unknown>; note: string | null; cursor: string | null; created: string };

const MAX_WATCHES = 32;
const MAX_SERVERS = 16;
const MAX_EVENT_BYTES = 2048;
const MAX_NEW_EVENTS = 100;
const CHECK_BUDGET_MS = 20_000;
// Public publishers only: this hub holds no credentials, so servers that offer Events only after
// sign-in (Hugging Face's, for one) are for the local mode or a Worker of your own.
export const BUILTIN_SERVERS: Record<string, string> = {
    demo: 'https://event-feeds.idosalomon.workers.dev/mcp',
};

export class Tenant extends DurableObject<Env> {
    #sql: SqlStorage;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.#sql = ctx.storage.sql;
        this.#schema();
    }

    #schema() {
        this.#sql.exec(`CREATE TABLE IF NOT EXISTS servers (name TEXT PRIMARY KEY, url TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS watches (id TEXT PRIMARY KEY, server TEXT NOT NULL, event TEXT NOT NULL,
                args TEXT NOT NULL, note TEXT, cursor TEXT, created TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    }

    #servers(): Record<string, string> {
        const own = Object.fromEntries(this.#sql.exec('SELECT name, url FROM servers').toArray().map((r: Row) => [String(r.name), String(r.url)]));
        return { ...BUILTIN_SERVERS, ...own };
    }

    #client(server: string): UpstreamMcpClient {
        const url = this.#servers()[server];
        if (!url) throw new Error(`Unknown server "${server}". Known: ${Object.keys(this.#servers()).join(', ')}. Use add_server for another public one.`);
        return new UpstreamMcpClient(server, { url }, preStandardPolicy(this.env.MCP_EVENTS_PRE_STANDARD)(server), this.env.DEV_ALLOW_HTTP === '1');
    }

    async #types(client: UpstreamMcpClient): Promise<EventType[]> {
        await client.initialize();
        return (await client.listEventTypes()).eventTypes;
    }

    #watches(): Watch[] {
        return this.#sql.exec('SELECT * FROM watches ORDER BY created').toArray().map((r: Row) => ({
            id: String(r.id), server: String(r.server), event: String(r.event), args: JSON.parse(String(r.args)),
            note: r.note === null ? null : String(r.note), cursor: r.cursor === null ? null : String(r.cursor), created: String(r.created),
        }));
    }

    #touch() {
        this.#sql.exec(`INSERT INTO meta (k, v) VALUES ('lastUsed', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, new Date().toISOString());
    }

    async listEventTypes(server: string) {
        this.#touch();
        const types = await this.#types(this.#client(server));
        return types.map((t) => ({ name: t.name, description: t.description, delivery: t.delivery, arguments: t.inputSchema }));
    }

    addServer(name: string, url: string) {
        this.#touch();
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new Error('Use a short name of letters, digits, - or _.');
        if (BUILTIN_SERVERS[name]) throw new Error(`"${name}" is built in.`);
        const parsed = validateEndpointUrl(url, this.env.DEV_ALLOW_HTTP === '1', 'Server URL');
        const count = Number(this.#sql.exec('SELECT count(*) AS n FROM servers').one().n);
        if (count >= MAX_SERVERS) throw new Error('Too many servers.');
        this.#sql.exec('INSERT INTO servers (name, url) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET url = excluded.url', name, parsed.href);
        return `Saved ${name}.`;
    }

    async watchEvent(server: string, event: string, args: Record<string, unknown>, note: string | null) {
        this.#touch();
        if (this.#watches().length >= MAX_WATCHES) throw new Error('Too many watches. Remove one with unwatch_event.');
        const client = this.#client(server);
        const type = (await this.#types(client)).find((t) => t.name === event);
        if (!type) throw new Error(`${server} has no event "${event}".`);
        if (!type.delivery.includes('poll')) throw new Error(`"${event}" is not offered by polling, which this hub uses.`);
        const first = await client.poll({ name: event, arguments: args, cursor: null }, type.headers);
        const watch: Watch = { id: 'w-' + crypto.randomUUID().slice(0, 8), server, event, args, note, cursor: first.cursor ?? null, created: new Date().toISOString() };
        this.#sql.exec('INSERT INTO watches (id, server, event, args, note, cursor, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
            watch.id, server, event, JSON.stringify(args), note, watch.cursor, watch.created);
        return { watch: watch.id, server, event, alreadyHappened: first.events.map((e) => report(watch, e)) };
    }

    async checkEvents() {
        this.#touch();
        const started = Date.now();
        const newEvents: unknown[] = [];
        const errors: string[] = [];
        const types = new Map<string, EventType[]>();
        for (const w of this.#watches()) {
            if (Date.now() - started > CHECK_BUDGET_MS) {
                errors.push(`${w.id}: not checked this time (time budget)`);
                continue;
            }
            try {
                const client = this.#client(w.server);
                if (!types.has(w.server)) types.set(w.server, await this.#types(client));
                else await client.initialize();
                const decl = types.get(w.server)!.find((t) => t.name === w.event)?.headers;
                const r = await client.poll({ name: w.event, arguments: w.args, cursor: w.cursor }, decl);
                for (const e of r.events) if (newEvents.length < MAX_NEW_EVENTS) newEvents.push(report(w, e));
                if (r.cursor !== undefined) this.#sql.exec('UPDATE watches SET cursor = ? WHERE id = ?', r.cursor, w.id);
            } catch (e) {
                errors.push(`${w.id}: ${e instanceof RpcError || e instanceof Error ? e.message : String(e)}`);
            }
        }
        return { newEvents, ...(errors.length ? { errors } : {}) };
    }

    listWatches() {
        this.#touch();
        return this.#watches().map(({ id, server, event, args, note, created }) => ({ id, server, event, arguments: args, note, created }));
    }

    unwatch(id: string) {
        this.#touch();
        const before = this.#watches().length;
        this.#sql.exec('DELETE FROM watches WHERE id = ?', id);
        return before === this.#watches().length ? 'No such watch.' : 'Stopped.';
    }

    /** "Delete my data": every watch, server and cursor this user has. */
    async deleteAll() {
        await this.ctx.storage.deleteAll();
        this.#schema();
        return 'Deleted every watch and server for this account.';
    }
}

// Publisher data is untrusted: report it compactly and mark it so.
function report(w: Watch, e: { eventId: string; name: string; timestamp: string; data?: Record<string, unknown> }) {
    let data = JSON.stringify(e.data ?? {});
    if (data.length > MAX_EVENT_BYTES) data = data.slice(0, MAX_EVENT_BYTES) + '…';
    return { watch: w.id, note: w.note, server: w.server, event: e.name, eventId: e.eventId, timestamp: e.timestamp, untrustedData: data };
}

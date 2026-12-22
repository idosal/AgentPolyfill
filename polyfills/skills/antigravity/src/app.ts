import { SkillChecks, discoveryKey, RECHECK_MS, partialStatus } from '../../core/src/discovery.ts';
import { join } from 'node:path';
import { declarationOf, SkillsHost } from '../../core/src/skills.ts';
import { Connection, fingerprintOf } from '../../core/src/wire.ts';
import type { ServerTable } from '../../core/src/upstream.ts';
import { describeError, LocalError, secrets } from '../../core/src/untrusted.ts';
import { Store } from '../../codex/src/store.ts';
import { directoryText, fileText, loadedText } from '../../codex/src/format.ts';
import { plain } from './stubs.ts';
import { recordHeld } from './held.ts';
import { redeemTicket, TICKET_ARG, writePrivate } from '../../../server-cards/antigravity/src/gate.ts';
import { CLIENT, listedEntry, preparedEntry, readDigest, sourceTable, textArg, versionOf, type SkillSource } from './approval.ts';
import { isOff, SERVER, SIGN_IN } from './config.ts';
import { stubName, syncStubs, withStubLock, type StubIdentity } from './stubs.ts';

export type ToolAnswer = { text: string; isError?: boolean };
type Grant = { conversationId: string; digest: string };
export type AppOptions = SkillSource & {
    env: NodeJS.ProcessEnv; store: Store; stubRoot: string; log?: (s: string) => void; now?: () => number;
    stubs?: StubIdentity;
    heldName?: (server: string) => string;
};

export class App {
    readonly conns = new Map<string, Connection>();
    readonly catalog: SkillsHost;
    readonly unavailable: { name: string; why: string }[] = [];
    readonly without: string[] = [];
    readonly skipped: string[] = [];
    readonly store: Store;
    readonly #o: AppOptions;
    readonly #threads = new Map<string, SkillsHost>();
    readonly #listedAt = new Map<string, { at: number; ttl: number }>();
    readonly #pluginNames = new Set<string>();
    #table: ServerTable = { servers: {}, skipped: {} };
    #off = false;
    #omitted = 0;
    #started?: Promise<void>;
    readonly #checks = new SkillChecks();
    constructor(o: AppOptions) { this.#o = o; this.store = o.store; this.catalog = this.#host(); }
    #host() { return new SkillsHost(label => this.conns.get(label), { now: this.#o.now ?? Date.now }); }
    #read(names?: Set<string>) { return sourceTable(this.#o, this.#o.env, this.store, names); }
    #fingerprint(name: string, cfg: ServerTable['servers'][string]) {
        return this.#o.fingerprint?.(name, cfg) ?? fingerprintOf(cfg);
    }
    #redeem(tool: string, nonce: unknown, digest: string, grant?: Grant) {
        if (!grant) return redeemTicket(this.store.dir, nonce, tool, digest, Date.now(), this.#o.serverName ?? SERVER);
        if (grant.digest !== digest) return { ok: false as const, why: 'The skill or its server changed after approval.' };
        return { ok: true as const, conversationId: grant.conversationId };
    }
    #now() { return this.#o.now?.() ?? Date.now(); }
    #thread(id: string) {
        let h = this.#threads.get(id);
        if (!h) { h = this.#host(); this.#threads.set(id, h); }
        return h;
    }
    get offered() { return this.catalog.listed(); }
    start() { return this.#started ??= this.#start(); }
    #start() {
        if (isOff(this.#o.env, this.store)) return this.standDown();
        this.#table = this.#read(this.#pluginNames);
        this.unavailable.push(...Object.entries(this.#table.skipped).map(([name, why]) => ({ name, why })));
        const known = this.store.known();
        for (const name of Object.keys(this.#table.servers)) this.#checks.eligible.add(name);
        return Promise.all([...this.#checks.eligible].map(name => this.#checks.run(name, () => this.#probe(name, known[name]))))
            .then(() => { if (!this.#off) this.#sync(); });
    }
    async #probe(name: string, known?: { fingerprint: string; declares: boolean; at: number }) {
        const cfg = this.#table.servers[name];
        if (!cfg || this.#off) return;
        const fingerprint = discoveryKey([this.#fingerprint(name, cfg), cfg]);
        if (this.#checks.retry.blocked(name, fingerprint, this.#now())) return;
        this.#checks.clearNotes(name, this);
        if (known && !known.declares && known.fingerprint === fingerprint && this.#now() >= known.at && this.#now() - known.at < RECHECK_MS) {
            this.#checks.retry.miss(name, fingerprint, known.at);
            this.skipped.push(name);
            return;
        }
        const c = new Connection(name, cfg, { client: this.#o.client ?? CLIENT, signInNote: SIGN_IN });
        try {
            await c.connect(8000);
            if (this.#off || JSON.stringify(this.#table.servers[name]) !== JSON.stringify(cfg)) return c.close();
            const d = declarationOf(c);
            this.store.learn(name, { fingerprint, declares: d.declared, at: this.#now() });
            if (!d.declared) {
                this.#checks.retry.miss(name, fingerprint, this.#now());
                if (d.reason) this.unavailable.push({ name, why: d.reason }); else this.without.push(name);
                await c.close(); return;
            }
            this.#checks.retry.clear(name);
            this.conns.set(name, c);
            await this.#list(name);
        } catch (e) {
            this.unavailable.push({ name, why: c.error ?? describeError(e) });
            if (!this.conns.has(name)) await c.close();
        }
    }
    async #list(name: string) {
        const r = await this.catalog.list(name);
        this.#listedAt.set(name, { at: this.#now(), ttl: r.skills[0]?.ttlMs ?? 0 });
    }
    #sync() {
        try {
            writePrivate(join(this.store.dir, 'catalog.json'), JSON.stringify(this.catalog.listed().map(({ label, entry }) => ({ label, entry }))));
            // A server still being looked at for the first time keeps its stubs, as one not reachable now does.
            const unread = [...this.#checks.pending.keys()].filter(name => !this.#listedAt.has(name));
            const keep = new Set([...this.unavailable.map(u => u.name), ...unread].filter(name => this.#table.servers[name]));
            this.#omitted = withStubLock(this.store.dir, () => syncStubs(this.#o.stubRoot, this.#off ? [] : this.offered, this.#off ? new Set() : keep, this.#o.stubs)).omitted;
        } catch (e) { this.#o.log?.(`stubs: ${describeError(e)}`); }
    }
    async standDown() { this.#off = true; this.#threads.clear(); this.#sync(); await this.stop(); }
    async #ensure(server: string) {
        const table = this.#read(this.#pluginNames), cfg = table.servers[server];
        let c = this.conns.get(server);
        if (!cfg) throw new LocalError(table.skipped[server] ?? `no MCP server named ${JSON.stringify(server)} serves skills in this session`);
        // The hook uses current config too. Reconnect on a move so its question cannot
        // approve a new origin while this process still reads from the old one.
        if (c && JSON.stringify(cfg) !== JSON.stringify(c.cfg)) {
            await c.close(); this.conns.delete(server); this.#listedAt.delete(server); this.catalog.forget(server);
            for (const host of this.#threads.values()) host.forget(server);
            c = undefined;
        }
        if (!c?.connected) {
            c = new Connection(server, cfg, { client: this.#o.client ?? CLIENT, signInNote: SIGN_IN });
            await c.connect(8000);
            if (!declarationOf(c).declared) { await c.close(); throw new LocalError(`no MCP server named ${JSON.stringify(server)} serves skills in this session`); }
            this.conns.set(server, c);
        }
        return c;
    }
    async call(tool: string, args: Record<string, unknown>, grant?: Grant): Promise<ToolAnswer> {
        try {
            const started = this.start();
            if (tool !== 'list_skills' && typeof args.server === 'string') await this.#checks.pending.get(args.server);
            if (this.#off) await started;
            if (this.#off || isOff(this.#o.env, this.store)) { await this.standDown(); throw new LocalError(this.store.identity.pluginName + ' is turned off'); }
            if (tool === 'list_skills') {
                const only = typeof args.server === 'string' && args.server ? args.server : undefined;
                this.#table = this.#read(this.#pluginNames);
                for (const name of Object.keys(this.#table.servers)) this.#checks.eligible.add(name);
                for (const name of this.#checks.eligible) {
                    const c = this.conns.get(name);
                    if (c && JSON.stringify(c.cfg) !== JSON.stringify(this.#table.servers[name])) {
                        this.conns.delete(name);
                        this.#listedAt.delete(name);
                        this.catalog.forget(name);
                        for (const host of this.#threads.values()) host.forget(name);
                        await c.close();
                    }
                    if (!this.#table.servers[name]) {
                        this.#checks.eligible.delete(name);
                        this.#checks.clearNotes(name, this);
                    }
                }
                let returned = false;
                const pending = await this.#checks.list(only, async name => {
                    const last = this.#listedAt.get(name);
                    if (!this.conns.has(name)) await this.#probe(name);
                    else if (!last || this.#now() - last.at >= Math.max(last.ttl, 10000)) {
                        let why: string | undefined;
                        try { await this.#ensure(name); await this.#list(name); }
                        catch (error) { why = describeError(error); }
                        this.#checks.clearNotes(name, this);
                        if (why !== undefined) this.unavailable.push({ name, why });
                    }
                    if (returned && !this.#off) this.#sync();
                });
                returned = true;
                if (!this.#off) this.#sync();
                return { text: secrets.scrub(partialStatus(this.status(only), pending)) };
            }
            if (!['load_skill', 'read_skill_file', 'list_skill_directory'].includes(tool)) throw new LocalError('unknown tool');
            const server = textArg(args, 'server'), uri = textArg(args, tool === 'load_skill' ? 'uri' : 'skill');
            const c = await this.#ensure(server), fingerprint = this.#fingerprint(server, c.cfg);
            if (tool === 'load_skill') {
                // Check for a ticket before even consulting fresh metadata, and never fetch text until redemption.
                if (!grant && (typeof args[TICKET_ARG] !== 'string' || !/^[0-9a-f]{32}$/.test(args[TICKET_ARG] as string))) throw new LocalError('the skill is not loaded: Antigravity\'s approval ticket did not reach the plugin. The plugin\'s hook runs only when the tool is called by its own name, mcp_' + (this.#o.serverName ?? SERVER) + '_load_skill, not through call_mcp_tool');
                const entry = preparedEntry(this.store.dir, server, uri, fingerprint);
                const v = await versionOf(server, entry, fingerprint);
                const ticket = this.#redeem(tool, args[TICKET_ARG], v.digest, grant);
                if (!ticket.ok) throw new LocalError(`the skill is not loaded: ${ticket.why}`);
                if (!ticket.conversationId) throw new LocalError('the ticket has no conversation');
                const host = this.#thread(ticket.conversationId);
                // Seed this conversation from the server's current entry (its listing, or skills/get for a
                // skill the listing doesn't hold, or when it can't be read, as the hook did); refuse if anything
                // changed after the hook.
                const current = await listedEntry(host, server, uri);
                if ((await versionOf(server, current.entry, fingerprint)).digest !== v.digest) throw new LocalError('the skill changed on the server after it was put to the user, so it is not loaded');
                const asked = !v.approval || !this.store.isApproved(v.approval);
                const loaded = await host.load(server, uri, { expect: v.hash });
                if ((await versionOf(server, loaded.entry, fingerprint)).digest !== v.digest) { host.forget(server); throw new LocalError('the skill changed during loading'); }
                // Settings may have changed while the network was in flight.
                const still = this.#read().servers[server];
                if (!still || this.#fingerprint(server, still) !== fingerprint) { host.forget(server); throw new LocalError('the server configuration changed during loading'); }
                if (isOff(this.#o.env, this.store)) { await this.standDown(); throw new LocalError(this.store.identity.pluginName + ' is turned off'); }
                if (v.approval && !this.store.approve(v.approval)) this.#o.log?.('the approval could not be saved; next load asks again');
                try { recordHeld(this.store.dir, ticket.conversationId, this.#o.heldName?.(server) ?? server); } catch { this.#o.log?.('could not record the loaded skill for rule X8'); }
                return { text: secrets.scrub(loadedText(loaded, { asked }, this.store.identity)) };
            }
            const ticket = this.#redeem(tool, args[TICKET_ARG], readDigest(tool, args, fingerprint), grant);
            if (!ticket.ok) throw new LocalError(ticket.why);
            const host = this.#thread(ticket.conversationId);
            const name = host.held().find(h => h.label === server && h.entry.uri === uri)?.entry.frontmatter.name ?? 'skill';
            if (tool === 'read_skill_file') return { text: secrets.scrub(fileText(await host.readFile(server, uri, textArg(args, 'path')), name, this.store.identity)) };
            return { text: secrets.scrub(directoryText(server, name, await host.listDirectory(server, uri, typeof args.path === 'string' ? args.path : ''), uri)) };
        } catch (e) {
            const text = describeError(e);
            this.#o.log?.(`${tool}: ${text}`);
            return { text: secrets.scrub(`The request was refused: ${text}`), isError: true };
        }
    }
    status(only?: string): string {
        const out: string[] = [];
        for (const name of this.conns.keys()) {
            if (only && name !== only) continue;
            const list = this.catalog.listed(name);
            const d = declarationOf(this.conns.get(name)!);
            out.push(`MCP server ${JSON.stringify(name)}: ${list.length} skills${d.declared && d.directoryRead ? ', lists directories' : ''}.`);
            for (const l of list) out.push(`- ${l.entry.frontmatter.name} (server ${JSON.stringify(name)}, uri ${l.entry.uri}): ${plain(l.entry.frontmatter.description, 400)} [not a local skill; stub ${stubName(name, l.entry.uri, this.#o.stubs)}${l.declined ? `; not loadable: ${l.declined}` : ''}${list.filter(x => x.entry.frontmatter.name === l.entry.frontmatter.name).length > 1 ? '; another skill of this server has the same name: use its URI' : ''}]`);
            for (const r of this.catalog.refused(name)) out.push(`- left out: ${r.reason}`);
        }
        for (const u of this.unavailable) if (!only || only === u.name) out.push(`Not used: ${JSON.stringify(u.name)}: ${u.why}.`);
        if (!only && this.without.length) out.push(`No Skills extension: ${this.without.join(', ')}.`);
        if (!only && this.skipped.length) out.push(`No Skills extension on the last check: ${this.skipped.join(', ')}.`);
        if (this.#omitted) out.push(`${this.#omitted} past the 100-stub limit; load them by server and URI.`);
        return out.join('\n') || 'None of your configured MCP servers serves skills.';
    }
    async stop() { this.#off = true; await Promise.all([...this.conns.values()].map(c => c.close())); }
}

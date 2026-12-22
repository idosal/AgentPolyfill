// The helper's work, apart from the MCP server around it (mcp.ts): connect to
// the servers in the user's Codex config, keep the ones that declared the Skills
// extension, list their skills, write the SKILL.md stubs Codex lists them by
// (stubs.ts), and serve the four tools. Loading a skill is put to the person
// first, unless they approved it before as it is now.

import { SkillChecks, discoveryKey, partialStatus, RECHECK_MS } from '../../core/src/discovery.ts';
import type { Approval, PublisherLogin } from '../../grok-bot/owner-login/publisher.mjs';
import { DEFAULT_IDENTITY, type Identity } from '../../core/src/identity.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { declarationOf, manifestHash, rootOf, SkillsHost, type Listed } from '../../core/src/skills.ts';
import { describeError, LocalError, secrets } from '../../core/src/untrusted.ts';
import { Connection, fingerprintOf } from '../../core/src/wire.ts';
import type { SkillRule } from './config.ts';
import { directoryText, fileText, loadedText, previewText, questionText, statusText, type ServerNote } from './format.ts';
import { Store, type Known } from './store.ts';
import { MAX_STUBS, removeStubFolder, stubNames, stubPath, stubRootOf, syncStubs, type StubWriter } from './stubs.ts';
import { VERSION } from './version.ts';

export type Decision = 'load' | 'show' | 'no';
/** What the person answered, or why nobody could be asked. */
export type Asked = { decision: Decision } | { unavailable: string };
/** Puts a question to the person (an MCP elicitation, through Codex). */
export type Ask = (message: string, choices: Decision[]) => Promise<Asked>;
export type CallContext = {
    ask: Ask;
    approveLogin?: Approval;
    /** Codex's thread, from the call's `_meta`: what a load is held for. */
    thread?: string;
    /**
     * For a host that asks the person before the call (Hermes): the version they were asked about,
     * by its manifest hash, or a "dynamic" skill. Any other version is refused, unasked.
     */
    expect?: { hash?: string; dynamic?: boolean };
};
export type ToolAnswer = { text: string; isError?: boolean };

export type AppOptions = {
    table: ServerTable;
    logins?: Map<string, PublisherLogin>;
    /** Resolve an alias to its declaring publisher's approval store and original server name. */
    approvalSource?: (server: string) => { store: Store; name: string };
    /** With a stub home, the app chooses the folder named by its identity. */
    stubHome?: string;
    canWriteStubs?: StubWriter;
    /** Where the stubs go (`~/.agents/skills/mcp-skills-served`), or nothing to write none. */
    stubRoot?: string;
    /** Codex's `[[skills.config]]` rules, read afresh at each call. */
    skillRules?: () => SkillRule[];
    log?: (line: string) => void;
    connectTimeoutMs?: number;
    now?: () => number;
    /** Another host's form of the plugin: its `clientInfo`, and what it says of a server that needs a sign-in. */
    client?: { name: string; version: string };
    signInNote?: string;
} & ({ store: Store; stateHome?: never; identity?: never } | { store?: never; stateHome: string; identity?: Partial<Identity> });

export { RECHECK_MS };
const SIGN_IN = 'it requires authorization and did not offer a supported separate sign-in. Check the server’s configured credentials';
/** Threads a load is held for at once; the oldest is let go past this. */
const MAX_THREADS = 32;

export class App {
    readonly #checks = new SkillChecks();
    readonly conns = new Map<string, Connection>();
    readonly unavailable: ServerNote[] = [];
    /** Why a connected server's last listing failed, by server, until one succeeds. */
    readonly listFailed = new Map<string, string>();
    readonly without: string[] = [];
    readonly skipped: string[] = [];
    /** The listings, read at the start and when they run out. */
    readonly catalog: SkillsHost;
    /** Per Codex thread, what that thread loaded and the entry it was loaded from ("the held entry"). */
    readonly #threads = new Map<string, SkillsHost>();
    readonly identity: Identity;
    readonly #store: Store;
    readonly #stubRoot?: string;
    readonly #o: AppOptions;
    readonly #log: (line: string) => void;
    readonly #now: () => number;
    readonly #listedAt = new Map<string, { at: number; ttlMs: number }>();
    /** Servers whose listing was read in this session. The stubs of any other are left as they were. */
    readonly #read = new Set<string>();
    readonly #known: Record<string, Known>;
    #omitted = 0;
    /** Servers whose first look is still under way. */
    #stubTimer?: NodeJS.Timeout;
    #standingDown = false;
    #settled!: () => void;
    readonly settled = new Promise<void>((r) => (this.#settled = r));

    constructor(o: AppOptions) {
        this.#o = o;
        this.#log = o.log ?? (() => {});
        this.#now = o.now ?? Date.now;
        this.#store = o.store ?? Store.inHome(o.stateHome, o.identity);
        this.identity = this.#store.identity;
        this.#stubRoot = o.stubRoot ?? (o.stubHome ? stubRootOf(o.stubHome, this.identity) : undefined);
        this.#known = this.#store.known();
        this.catalog = this.#host();
        this.protectServers(o.table.servers);
        this.unavailable.push(...Object.entries(o.table.skipped).map(([name, why]) => ({ name, why })));
    }

    private protectServers(servers: ServerTable['servers']) {
        for (const cfg of Object.values(servers)) {
            if (isHttp(cfg)) {
                secrets.add(...Object.values(cfg.headers ?? {}));
                try {
                    const u = new URL(cfg.url);
                    secrets.add(u.password, u.username, ...u.searchParams.values());
                } catch {
                    // not an address: it will fail to connect
                }
            } else secrets.add(...Object.values(cfg.env ?? {}));
        }
    }

    addServers(servers: ServerTable['servers']) {
        if (this.#standingDown) return;
        this.protectServers(servers);
        Object.assign(this.#o.table.servers, servers);
        return this.start(Object.keys(servers));
    }

    get offersLogin(): boolean { return !!this.#o.logins?.size; }

    #host(): SkillsHost {
        return new SkillsHost((label) => {
            const c = this.conns.get(label);
            return c?.connected ? c : undefined;
        }, { now: this.#now });
    }

    /** The host that holds what one thread loaded. */
    #thread(thread = ''): SkillsHost {
        let h = this.#threads.get(thread);
        if (h) {
            this.#threads.delete(thread);
            this.#threads.set(thread, h);
            return h;
        }
        h = this.#host();
        this.#threads.set(thread, h);
        while (this.#threads.size > MAX_THREADS) this.#threads.delete(this.#threads.keys().next().value!);
        return h;
    }

    /** Looks at every configured server once, and writes the stubs. Resolves when all have been looked at. */
    async start(names = Object.keys(this.#o.table.servers)): Promise<void> {
        if (this.#standingDown) return;
        for (const name of names) this.#checks.eligible.add(name);
        await Promise.all(names.map(name => this.#checks.run(name, () => this.#look(name)).then(() => this.#scheduleStubs())));
        this.#writeStubs();
        this.#settled();
    }

    /** Codex itself serves MCP skills: nothing is offered, and the stubs go. */
    standDown(why: string): void {
        if (this.#standingDown) return;
        this.#standingDown = true;
        this.#settled();
        this.#log(`standing down: ${why}`);
        if (this.#stubRoot) {
            try {
                if (this.#o.canWriteStubs !== undefined) removeStubFolder(this.#stubRoot, this.#o.canWriteStubs);
                else syncStubs(this.#stubRoot, { listed: new Map(), keep: new Set() }, { identity: this.identity });
            } catch (e) {
                this.#log(`stubs could not be removed (${describeError(e)})`);
            }
        }
    }

    async #look(name: string): Promise<void> {
        const cfg = this.#o.table.servers[name]!;
        const fingerprint = discoveryKey(cfg);
        if (this.#standingDown || this.#checks.retry.blocked(name, fingerprint, this.#now())) return;
        this.#checks.clearNotes(name, this);
        const known = this.#known[name];
        if (known && !known.declares && known.fingerprint === fingerprint && this.#now() >= known.at && this.#now() - known.at < RECHECK_MS) {
            this.#checks.retry.miss(name, fingerprint, known.at);
            this.skipped.push(name);
            return;
        }
        const login = this.#o.logins?.get(name);
        const c = new Connection(name, cfg, { fetch:login?.fetch, client: this.#o.client ?? { name: this.identity.clientName, version: VERSION }, signInNote: this.#o.signInNote ?? SIGN_IN });
        try {
            await c.connect(this.#o.connectTimeoutMs ?? 10_000);
        } catch {
            this.unavailable.push({ name, why: login?.notice ?? c.error ?? 'it could not be connected to' });
            return this.#log(`${name}: not connected: ${c.error}`);
        }
        if (this.#standingDown || this.#o.table.servers[name] !== cfg || discoveryKey(cfg) !== fingerprint) return c.close();
        const d = declarationOf(c);
        this.#store.learn(name, { fingerprint, declares: d.declared, at: this.#now() });
        if (!d.declared) {
            this.#checks.retry.miss(name, fingerprint, this.#now());
            if (d.reason) this.unavailable.push({ name, why: d.reason });
            else this.without.push(name);
            this.#log(`${name}: no Skills extension${d.reason ? ` (${d.reason})` : ''}`);
            return c.close();
        }
        this.#checks.retry.clear(name);
        this.conns.set(name, c);
        try {
            const { skills, refused } = await this.#list(name);
            this.#log(`${name}: ${skills.length} skill(s), ${refused.length} left out (protocol revision ${c.revision}${d.directoryRead ? ', lists directories' : ''})`);
        } catch (e) {
            this.listFailed.set(name, describeError(e));
            this.#log(`${name}: skills/list failed (${describeError(e)}); its skills can still be loaded by URI`);
        }
    }

    async #list(name: string) {
        const result = await this.catalog.list(name);
        this.listFailed.delete(name);
        this.#read.add(name);
        this.#listedAt.set(name, { at: this.#now(), ttlMs: result.skills[0]?.ttlMs ?? 0 });
        return result;
    }

    /** A connection that was lost (a local server that restarted) is made again when it is next needed. */
    async #ensure(label: string): Promise<void> {
        if (!this.conns.has(label) && this.#checks.eligible.has(label)) await this.#checks.run(label, () => this.#look(label));
        const c = this.conns.get(label);
        const notice = this.#o.logins?.get(label)?.notice;
        if (notice) throw new LocalError(notice);
        if (!c) throw new LocalError(`no MCP server named ${JSON.stringify(label)} serves skills in this session`);
        if (c.connected) return;
        const again = new Connection(label, c.cfg, c.options);
        try {
            await again.connect(this.#o.connectTimeoutMs ?? 10_000);
        } catch {
            throw new LocalError(`the MCP server ${JSON.stringify(label)} is not reachable now (${again.error ?? 'no connection'})`);
        }
        if (!declarationOf(again).declared) {
            await again.close();
            this.conns.delete(label);
            this.#read.delete(label);
            this.catalog.forget(label);
            throw new LocalError(`the MCP server ${JSON.stringify(label)} no longer declares the Skills extension`);
        }
        this.conns.set(label, again);
    }

    /** Reads a server's listing again once its own freshness hint (`ttlMs`) has run out, and not more than every ten seconds. */
    async refresh(only?: string): Promise<void> {
        let changed = false;
        await this.#checks.list(only, async name => {
            if (this.#standingDown || !Object.hasOwn(this.#o.table.servers, name)) return;
            const last = this.#listedAt.get(name);
            if (this.conns.has(name) && last && this.#now() - last.at < Math.max(last.ttlMs, 10_000)) return;
            const before = this.#signature(name);
            try {
                if (!this.conns.has(name)) await this.#look(name);
                else {
                    await this.#ensure(name);
                    await this.#list(name);
                }
            } catch (e) {
                this.listFailed.set(name, describeError(e));
                this.#log(name + ': skills/list failed (' + describeError(e) + ')');
                this.#listedAt.set(name, { at: this.#now(), ttlMs: 0 });
            }
            if (this.#signature(name) !== before) {
                changed = true;
                // Covers completions after the partial listing was returned.
                this.#scheduleStubs();
            }
        });
        if (changed) this.#writeStubs();
    }

    #signature(name: string): string {
        const listed = this.catalog.listed(name).map((l) => `${l.entry.uri} ${JSON.stringify(l.entry.frontmatter)}`);
        return [this.#read.has(name), ...listed].join('\n');
    }

    /** The listed skills the user has not turned off in Codex. */
    get offered(): Listed[] {
        const rules = this.#o.skillRules?.() ?? [];
        const names = stubNames(this.catalog.listed(), this.identity);
        return this.catalog.listed().filter((l) => !this.#isDisabled(l.label, l.entry.uri, rules, names.get(l)));
    }

    /**
     * Whether Codex's own per-skill setting turns this skill off: a `[[skills.config]]` rule for the
     * path of its stub, or for its name. Rules apply in order; the last one that matches decides.
     */
    #isDisabled(server: string, uri: string, rules = this.#o.skillRules?.() ?? [], name?: string): boolean {
        if (!rules.length) return false;
        const path = this.#stubRoot ? stubPath(this.#stubRoot, server, uri) : undefined;
        const tail = (rootOf(uri) ?? uri).split('/').at(-1);
        // The name Codex lists it by (mcp-skills:<server>:<name>), and the same without the plugin's prefix.
        const full = name ?? `${this.identity.skillPrefix}:${server}:${tail}`;
        const names = new Set([full, full.slice(this.identity.skillPrefix.length + 1)]);
        if (name === undefined && (server.includes('/') || this.identity.skillPrefix !== DEFAULT_IDENTITY.skillPrefix)) {
            const listed = this.catalog.listed(server);
            const item = listed.find(l => l.entry.uri === uri);
            const shown = item && stubNames(listed, this.identity).get(item);
            if (shown) {
                names.add(shown);
                names.add(shown.slice(this.identity.skillPrefix.length + 1));
            }
        }
        let disabled = false;
        for (const r of rules) if ((r.path !== undefined && r.path === path) || (r.name !== undefined && names.has(r.name))) disabled = !r.enabled;
        return disabled;
    }

    #refuseDisabled(server: string, uri: string): void {
        if (this.#isDisabled(server, uri)) throw new LocalError(`the user turned off the skill ${uri} of the MCP server ${JSON.stringify(server)} in Codex, so it is not loaded and none of its files is read. Only the user can turn it on again`);
    }

    #scheduleStubs(): void {
        if (this.#standingDown || this.#stubTimer || !this.#stubRoot) return;
        this.#stubTimer = setTimeout(() => {
            this.#stubTimer = undefined;
            this.#writeStubs();
        }, 200);
        this.#stubTimer.unref?.();
    }

    /** The servers whose stubs stay as they were: not reachable now, still being looked at, or with a listing that could not be read. */
    get keepStubs(): Set<string> {
        const unread = [...this.conns.keys(), ...this.#checks.pending.keys()].filter((name) => !this.#read.has(name));
        return new Set([...this.unavailable.filter((u) => this.#o.table.servers[u.name] !== undefined).map((u) => u.name), ...this.skipped, ...unread]);
    }

    /** Brings the stubs in line with the listings that were read. */
    #writeStubs(): void {
        if (!this.#stubRoot || this.#standingDown) return;
        clearTimeout(this.#stubTimer);
        this.#stubTimer = undefined;
        const offered = this.offered;
        const listed = new Map<string, Listed[]>([...this.conns.keys()].filter((name) => this.#read.has(name)).map((name) => [name, offered.filter((l) => l.label === name)]));
        try {
            const r = syncStubs(this.#stubRoot, { listed, keep: this.keepStubs }, { identity: this.identity, canWrite: this.#o.canWriteStubs });
            this.#omitted = r.omitted;
            if (r.written || r.removed) this.#log(`stubs: ${r.written} written, ${r.removed} removed${r.omitted ? `, ${r.omitted} past the ${MAX_STUBS} written` : ''}`);
        } catch (e) {
            this.#log(`stubs could not be written (${describeError(e)}); the tools still work`);
        }
    }

    async ready(server: string) {
        await this.#checks.pending.get(server);
        await this.#ensure(server);
    }

    progress(only?: string) { return this.#checks.progress(only); }

    status(only?: string): string {
        const offered = this.offered.filter((l) => only === undefined || l.label === only);
        const names = stubNames(this.offered.filter((l) => !l.declined).slice(0, MAX_STUBS), this.identity);
        const held = [...this.#threads.values()].flatMap((h) => h.held().map((x) => ({ label: x.label, uri: x.entry.uri })));
        return statusText({
            skills: offered,
            refused: this.catalog.refused(only),
            loaded: held,
            servers: [...this.conns.entries()]
                .filter(([name]) => only === undefined || name === only)
                .map(([name, c]) => {
                    const d = declarationOf(c);
                    const listed = this.catalog.listed(name);
                    const shown = offered.filter((l) => l.label === name).length;
                    return { name, skills: shown, disabled: only === undefined || only === name ? listed.length - this.offered.filter((l) => l.label === name).length : 0, directoryRead: d.declared && d.directoryRead, listFailed: this.listFailed.get(name) };
                }),
            unavailable: [
                ...this.unavailable.filter(u => !this.#o.logins?.get(u.name)?.notice),
                ...[...(this.#o.logins ?? [])].flatMap(([name, login]) => login.notice ? [{name, why:login.notice}] : [])
            ].filter(u => only === undefined || u.name === only),
            without: only === undefined ? this.without : [],
            skipped: only === undefined ? this.skipped : [],
            names,
            omitted: only === undefined ? this.#omitted : 0
        }, this.identity);
    }

    /** Serves one tool. Whatever goes wrong is said in this plugin's own words, never a server's. */
    async call(name: string, input: unknown, ctx: CallContext): Promise<ToolAnswer> {
        const p = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
        const text = (key: string): string => {
            const v = p[key];
            if (typeof v !== 'string' || !v.trim()) throw new LocalError(`"${key}" is required`);
            if (v.length > 4096) throw new LocalError(`"${key}" is too long`);
            // A skill's identity is taken exactly as given: a padded server or URI names no skill.
            if (['server', 'uri', 'skill'].includes(key) && v !== v.trim()) throw new LocalError(`"${key}" has spaces or line breaks around it, so it names no skill`);
            return v.trim();
        };
        try {
            if (typeof p.server === 'string' && name !== this.identity.listSkills) await this.#checks.pending.get(p.server);
            if (this.#standingDown) throw new LocalError('Codex serves MCP skills itself now, so this plugin does nothing: use Codex\'s own way of loading them');
            if (name === this.identity.loadSkill || name === this.identity.readSkillFile || name === this.identity.listSkillDirectory) this.#refuseDisabled(text('server'), text(name === this.identity.loadSkill ? 'uri' : 'skill'));
            if (name === 'publisher_login' && this.#o.logins) {
                const label = text('server');
                const login = this.#o.logins.get(label);
                if (!login) throw new LocalError('Choose a configured HTTP server that supports separate sign-in.');
                const result = await login.manage(p.action, ctx.approveLogin);
                if (result.isError || result.unchanged) return result;
                await this.conns.get(label)?.close();
                this.conns.delete(label);
                this.#read.delete(label);
                this.catalog.forget(label);
                for (const host of this.#threads.values()) host.forget(label);
                for (let i = this.unavailable.length - 1; i >= 0; i--) if (this.unavailable[i]!.name === label) this.unavailable.splice(i, 1);
                this.#checks.retry.clear(label);
                delete this.#known[label];
                this.#listedAt.delete(label);
                await this.#checks.run(label, () => this.#look(label));
                this.#writeStubs();
                return result;
            }
            switch (name) {
                case this.identity.listSkills: {
                    const only = typeof p.server === 'string' && p.server ? p.server : undefined;
                    await this.refresh(only);
                    return { text: partialStatus(this.status(only), this.#checks.progress(only)) };
                }
                case this.identity.loadSkill:
                    return await this.#load(text('server'), text('uri'), ctx);
                case this.identity.readSkillFile: {
                    const [server, skill, path] = [text('server'), text('skill'), text('path')];
                    await this.#ensure(server);
                    const host = this.#thread(ctx.thread);
                    const file = await host.readFile(server, skill, path);
                    return { text: fileText(file, this.#nameOf(host, server, skill), this.identity) };
                }
                case this.identity.listSkillDirectory: {
                    const [server, skill] = [text('server'), text('skill')];
                    await this.#ensure(server);
                    const host = this.#thread(ctx.thread);
                    const dir = await host.listDirectory(server, skill, typeof p.path === 'string' ? p.path : '');
                    return { text: directoryText(server, this.#nameOf(host, server, skill), dir, skill) };
                }
                default:
                    return { text: `There is no tool named ${JSON.stringify(name)}.`, isError: true };
            }
        } catch (e) {
            const notice = typeof p.server === 'string' && this.#o.logins?.get(p.server)?.notice;
            if (notice) return {text:notice, isError:true};
            this.#log(`${name} failed: ${describeError(e)}`);
            return { text: e instanceof LocalError ? capital(e.message) : `That could not be done: ${describeError(e)}.`, isError: true };
        }
    }

    /**
     * Loads one skill for one thread. The person is asked first, by name, server and URI, unless
     * they approved this skill before from the same place with the same files. What is loaded is
     * the entry they were asked about, or nothing.
     */
    async #load(server: string, uri: string, ctx: CallContext): Promise<ToolAnswer> {
        await this.#ensure(server);
        const host = this.#thread(ctx.thread);
        // A thread starts from the server's current listing, as the session did; a skill the
        // listing does not hold is looked up by its URI (skills/get).
        if (!host.listed(server).length && this.catalog.listed(server).length) await host.list(server).catch(() => undefined);
        const listed = await host.entry(server, uri);
        const { entry } = listed;
        if (listed.declined) throw new LocalError(`this skill is not loaded: ${listed.declined}`);
        const hash = await manifestHash(entry);
        if (ctx.expect && !(ctx.expect.dynamic ? hash === undefined : hash !== undefined && hash === ctx.expect.hash))
            throw new LocalError('this skill is not the version the user was asked about (the server changed it in between), so it is not loaded: load it again, and the user is asked about it as it is now');
        const fingerprint = fingerprintOf(this.conns.get(server)!.cfg);
        const source = this.#o.approvalSource?.(server);
        const store = source?.store ?? this.#store;
        const name = source?.name ?? server;
        const approval = hash === undefined ? undefined : { server: name, fingerprint, uri: entry.uri, hash };
        // Older bundles kept approvals in the exact group. A newer decision for
        // this source supersedes that record, even if the content changes back.
        const prior = source && !store.wasApproved(name, entry.uri) ? this.#store : store;
        const priorName = prior === store ? name : server;
        let asked = false;
        let shown = false;
        if (!approval || !prior.isApproved({ ...approval, server: priorName })) {
            asked = true;
            const files = entry.resources === 'dynamic' ? [] : entry.resources;
            const root = rootOf(entry.uri)!;
            const outer = this.catalog.listed(server).find((l) => l.entry.uri !== entry.uri && root.startsWith(`${rootOf(l.entry.uri)}/`));
            let answer = await ctx.ask(questionText({ server, entry, files: files.length, bytes: files.reduce((n, r) => n + r.size, 0), changed: prior.wasApproved(priorName, entry.uri), nestedIn: outer?.entry.frontmatter.name }), ['no', 'show', 'load']);
            if ('decision' in answer && answer.decision === 'show') {
                // Kept for the load: a generated skill, which no digest holds to this text, is loaded from this read.
                const read = await host.preview(server, uri, { keep: true });
                shown = true;
                if ((await manifestHash(read.entry)) !== hash) throw new LocalError('this skill changed on the server while it was being shown, so it is not loaded: load it again, and the user is asked about it as it is now');
                answer = await ctx.ask(previewText({ server, entry: read.entry, body: read.body, isVerified: read.isVerified }), ['no', 'load']);
            }
            if ('unavailable' in answer) throw new LocalError(`the skill is not loaded: the user could not be asked (${answer.unavailable}). A skill the user approves once in an interactive Codex session loads without the question afterwards, while it is unchanged`);
            if (answer.decision !== 'load') {
                this.#log(`${server}: ${uri} not approved`);
                throw new LocalError(`the user did not approve loading the skill ${JSON.stringify(entry.frontmatter.name)} from the MCP server ${JSON.stringify(server)}, so it is not loaded and nothing of it is used. Go on without it, and do not ask again unless the user brings it up (in codex exec, and with the approval policy "never", Codex declines every such question: a skill approved once in an interactive session loads without asking afterwards)`);
            }
        }
        this.#refuseDisabled(server, entry.uri);
        // What is loaded is what the person was asked about: the same files (the manifest hash), and
        // where they were shown the text first, that text.
        const loaded = await host.load(server, uri, { expect: hash, shown });
        if (approval && asked && !store.approve(approval)) this.#log(`${server}: the approval of ${uri} could not be kept`);
        this.#log(`${server}: loaded ${uri}${loaded.isVerified ? '' : ' (dynamic, unverified)'}${asked || ctx.expect ? '' : ' (approved earlier)'}`);
        return { text: loadedText(loaded, { asked: ctx.expect ? undefined : asked }, this.identity) };
    }

    #nameOf(host: SkillsHost, server: string, skillUri: string): string {
        return host.held().find((h) => h.label === server && h.entry.uri === skillUri)?.entry.frontmatter.name ?? 'skill';
    }

    async stop(): Promise<void> {
        this.#standingDown = true;
        clearTimeout(this.#stubTimer);
        await Promise.all([...this.conns.values()].map((c) => c.close().catch(() => {})));
    }
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : s);

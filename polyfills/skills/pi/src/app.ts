// The extension's work, apart from Pi's API around it (index.ts): reach the MCP
// servers Pi connects, keep the ones that declared the Skills extension, list
// their skills, write the SKILL.md stubs Pi lists them by (stubs.ts), and serve
// the four tools. Loading a skill is put to the person first, unless they
// approved it before as it is now.
//
// Each server is reached over a connection of this extension's own, built from
// Pi's MCP configuration (pi-config.ts): Pi doesn't give extensions its own.

import { SkillChecks, discoveryKey, partialStatus, RECHECK_MS } from '../../core/src/discovery.ts';
import { declarationOf, manifestHash, rootOf, SkillsHost, type Listed } from '../../core/src/skills.ts';
import { describeError, LocalError, secrets } from '../../core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { Connection, fingerprintOf } from '../../core/src/wire.ts';
import { directoryText, fileText, loadedText, previewText, questionText, statusText, type ServerNote } from './format.ts';
import type { Known, Store } from './store.ts';
import { MAX_STUBS, stubNames, syncStubs } from './stubs.ts';
import { VERSION } from './version.ts';

export type Decision = 'load' | 'show' | 'no';
/** What the person answered, or why nobody could be asked. */
export type Asked = { decision: Decision } | { unavailable: string };
/** Puts a question to the person (a Pi dialog). */
export type Ask = (message: string, choices: Decision[]) => Promise<Asked>;
/** `signal`: aborted when Pi cancels the tool call; nothing is loaded or kept after that. */
export type CallContext = { ask: Ask; signal?: AbortSignal };
export type ToolAnswer = { text: string; isError?: boolean };

export type AppOptions = {
    /** The servers as this extension's own connection reaches them, and the ones left out with why (pi-config.ts). */
    table: ServerTable;
    /** A combined copy resolves each presented name to its publisher's store and declared name. */
    store: Store | ((presented: string) => { store: Store; name: string });
    prefix?: string;
    lifetime?: AbortSignal;
    canWriteStubs?: () => boolean;
    /** Where the stubs go, or nothing to write none. */
    stubRoot?: string;
    log?: (line: string) => void;
    connectTimeoutMs?: number;
    now?: () => number;
};

export { RECHECK_MS };
const SIGN_IN = "it needs a sign-in, which Pi holds for its own connection (/mcp) and doesn't give extensions: give the server an Authorization header in mcp.json (a ${VARIABLE} or a !command value works), or see \"Servers that need sign-in\" in the README";

export class App {
    readonly #checks = new SkillChecks();
    #closed = false;
    readonly conns = new Map<string, Connection>();
    readonly unavailable: ServerNote[] = [];
    /** Why a connected server's last listing failed, by server, until one succeeds. */
    readonly listFailed = new Map<string, string>();
    readonly without: string[] = [];
    readonly skipped: string[] = [];
    /** The listings, and what this session loaded ("the held entry"). */
    readonly host: SkillsHost;
    readonly #o: AppOptions;
    readonly #log: (line: string) => void;
    readonly #now: () => number;
    readonly #known = new Map<Store, Record<string, Known>>();
    readonly #listedAt = new Map<string, { at: number; ttlMs: number }>();
    /** Servers whose listing was read in this session. The stubs of any other are left as they were. */
    readonly #read = new Set<string>();
    #omitted = 0;
    /** The load under way, which the next one waits for (see `#oneAtATime`). */
    #loads: Promise<unknown> = Promise.resolve();
    #settled!: () => void;
    readonly settled = new Promise<void>((r) => (this.#settled = r));
    /** Says when the stubs changed, so the person can be told a /reload lists them. */
    onStubsChanged?: () => void;

    constructor(o: AppOptions) {
        this.#o = o;
        this.#log = o.log ?? (() => {});
        this.#now = o.now ?? Date.now;
        this.host = new SkillsHost((label) => {
            const c = this.conns.get(label);
            return c?.connected ? c : undefined;
        }, { now: this.#now });
        for (const cfg of Object.values(o.table.servers)) {
            if (isHttp(cfg)) {
                secrets.add(...Object.values(cfg.headers ?? {}));
                try {
                    const u = new URL(cfg.url);
                    secrets.add(u.password, u.username, ...u.searchParams.values());
                } catch {
                    // not an address: it fails to connect
                }
            } else secrets.add(...Object.values(cfg.env ?? {}));
        }
    }

    /** Looks at every server once, and writes the stubs. Resolves when all have been looked at. */
    async start(): Promise<void> {
        const policies = new Map<Store, ReturnType<Store['settings']>>();
        const wanted = (label: string) => {
            const { store, name } = this.#source(label);
            if (!policies.has(store)) policies.set(store, store.settings());
            const settings = policies.get(store)!;
            return (!settings.servers || settings.servers.includes(name)) && !(settings.skip ?? []).includes(name);
        };
        for (const [name, why] of Object.entries(this.#o.table.skipped)) if (wanted(name)) this.unavailable.push({ name, why });
        for (const name of Object.keys(this.#o.table.servers).filter(wanted)) this.#checks.eligible.add(name);
        await Promise.all([...this.#checks.eligible].map(name => this.#checks.run(name, () => this.#look(name))));
        this.#writeStubs();
        this.#settled();
    }

    #source(name: string) {
        const store = this.#o.store;
        return typeof store === 'function' ? store(name) : { store, name };
    }

    async #own(name: string): Promise<Connection | { why: string } | undefined> {
        const cfg = this.#o.table.servers[name];
        if (!cfg || this.#o.lifetime?.aborted) return undefined;
        const c = new Connection(name, cfg, { client: { name: this.#o.prefix ? this.#o.prefix + 'pi' : 'mcp-skills-pi', version: VERSION }, signInNote: SIGN_IN });
        try {
            await c.connect(this.#o.connectTimeoutMs ?? 10_000);
        } catch {
            return { why: c.error ?? 'it could not be connected to' };
        }
        if (this.#closed || this.#o.lifetime?.aborted) {
            await c.close();
            return undefined;
        }
        return c;
    }

    async #look(name: string): Promise<void> {
        const place = discoveryKey(this.#o.table.servers[name]!);
        if (this.#closed || this.#o.lifetime?.aborted || this.#checks.retry.blocked(name, place, this.#now())) return;
        this.#checks.clearNotes(name, this);
        const source = this.#source(name);
        if (!this.#known.has(source.store)) this.#known.set(source.store, source.store.known());
        const known = this.#known.get(source.store)![source.name];
        if (known && !known.declares && known.fingerprint === place && this.#now() >= known.at && this.#now() - known.at < RECHECK_MS) {
            this.#checks.retry.miss(name, place, known.at);
            this.skipped.push(name);
            return;
        }
        const c = await this.#own(name);
        if (!c) return;
        if ('why' in c) {
            this.unavailable.push({ name, why: c.why });
            return this.#log(`${name}: not used: ${c.why}`);
        }
        const d = declarationOf(c);
        source.store.learn(source.name, { fingerprint: place, declares: d.declared, at: this.#now() });
        if (!d.declared) {
            this.#checks.retry.miss(name, place, this.#now());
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
        const result = await this.host.list(name);
        this.listFailed.delete(name);
        this.#read.add(name);
        this.#listedAt.set(name, { at: this.#now(), ttlMs: result.skills[0]?.ttlMs ?? 0 });
        return result;
    }

    /** A connection of this extension's own that was lost (a local server that restarted) is made again when it is next needed. */
    async #ensure(label: string): Promise<void> {
        if (!this.conns.has(label) && this.#checks.eligible.has(label)) await this.#checks.run(label, () => this.#look(label));
        const c = this.conns.get(label);
        if (!c) throw new LocalError(`no MCP server named ${JSON.stringify(label)} serves skills in this session`);
        if (c.connected) return;
        const own = await this.#own(label);
        if (!own || 'why' in own) throw new LocalError(`the MCP server ${JSON.stringify(label)} is not reachable now (${own?.why ?? 'no connection'})`);
        if (!declarationOf(own).declared) {
            await own.close();
            this.conns.delete(label);
            this.#read.delete(label);
            this.host.forget(label);
            throw new LocalError(`the MCP server ${JSON.stringify(label)} no longer declares the Skills extension`);
        }
        this.conns.set(label, own);
    }

    /** Reads a server's listing again once its own freshness hint (`ttlMs`) has run out, and not more than every ten seconds. */
    async refresh(only?: string): Promise<boolean> {
        let changed = false;
        await this.#checks.list(only, async name => {
            if (this.#closed || this.#o.lifetime?.aborted || !Object.hasOwn(this.#o.table.servers, name)) return;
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
                if (this.#writeStubs()) this.onStubsChanged?.();
            }
        });
        return changed;
    }

    #signature(name: string): string {
        const listed = this.host.listed(name).map((l) => `${l.entry.uri} ${JSON.stringify(l.entry.frontmatter)}`);
        return [this.#read.has(name), ...listed].join('\n');
    }

    /**
     * Brings the stubs in line with the listings that were read. A server not reachable now, still
     * being looked at, or whose listing could not be read keeps the stubs it had. Says whether any changed.
     */
    #writeStubs(): boolean {
        if (!this.#o.stubRoot || this.#o.lifetime?.aborted || this.#o.canWriteStubs?.() === false) return false;
        const offered = this.host.listed();
        const listed = new Map<string, Listed[]>([...this.conns.keys()].filter((name) => this.#read.has(name)).map((name) => [name, offered.filter((l) => l.label === name)]));
        const unread = [...this.conns.keys(), ...this.#checks.pending.keys()].filter((name) => !this.#read.has(name));
        const keep = new Set([...this.unavailable.map((u) => u.name), ...this.skipped, ...unread]);
        try {
            const r = syncStubs(this.#o.stubRoot, { listed, keep }, this.#o.prefix);
            this.#omitted = r.omitted;
            if (r.written || r.removed) this.#log(`stubs: ${r.written} written, ${r.removed} removed${r.omitted ? `, ${r.omitted} past the ${MAX_STUBS} written` : ''}`);
            return r.written + r.removed > 0;
        } catch (e) {
            this.#log(`stubs could not be written (${describeError(e)}); the tools still work`);
            return false;
        }
    }

    status(only?: string): string {
        const offered = this.host.listed().filter((l) => only === undefined || l.label === only);
        const names = stubNames(this.host.listed().filter((l) => !l.declined).slice(0, MAX_STUBS), this.#o.prefix);
        return statusText({
            only,
            skills: offered,
            refused: this.host.refused(only),
            loaded: this.host.held().map((x) => ({ label: x.label, uri: x.entry.uri })),
            servers: [...this.conns.entries()]
                .filter(([name]) => only === undefined || name === only)
                .map(([name, c]) => {
                    const d = declarationOf(c);
                    return { name, skills: offered.filter((l) => l.label === name).length, disabled: 0, directoryRead: d.declared && d.directoryRead, listFailed: this.listFailed.get(name) };
                }),
            unavailable: only === undefined ? this.unavailable : this.unavailable.filter((u) => u.name === only),
            without: only === undefined ? this.without : this.without.filter(name => name === only),
            skipped: only === undefined ? this.skipped : this.skipped.filter(name => name === only),
            names,
            omitted: only === undefined ? this.#omitted : 0
        }, this.#o.prefix);
    }

    /** Serves one tool. Whatever goes wrong is said in this extension's own words, never a server's. */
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
            if (typeof p.server === 'string' && name !== 'list_skills') await this.#checks.pending.get(p.server);
            switch (name) {
                case 'list_skills': {
                    const only = p.server === undefined ? undefined : text('server');
                    if (only !== undefined && !this.#checks.eligible.has(only) && !this.unavailable.some(u => u.name === only)) {
                        // Never rewrite an identifier. Even "mcp__docs" can be a real, distinct publisher.
                        const label = only.startsWith('mcp__') ? only.slice(5) : '';
                        const hint = label && this.conns.has(label) ? ` Did you mean ${JSON.stringify(label)}?` : '';
                        throw new LocalError(`no matching skill server.${hint} Call ${this.#o.prefix ?? ''}list_skills({}) for exact server names and URIs.`);
                    }
                    await this.refresh(only);
                    return { text: partialStatus(this.status(only), this.#checks.progress(only)) };
                }
                case 'load_skill': {
                    const [server, uri] = [text('server'), text('uri')];
                    return await this.#oneAtATime(() => this.#load(server, uri, ctx));
                }
                case 'read_skill_file': {
                    const [server, skill, path] = [text('server'), text('skill'), text('path')];
                    await this.#ensure(server);
                    const file = await this.host.readFile(server, skill, path);
                    return { text: fileText(file, this.#nameOf(server, skill), this.#o.prefix) };
                }
                case 'list_skill_directory': {
                    const [server, skill] = [text('server'), text('skill')];
                    await this.#ensure(server);
                    const dir = await this.host.listDirectory(server, skill, typeof p.path === 'string' ? p.path : '');
                    return { text: directoryText(server, this.#nameOf(server, skill), dir, skill) };
                }
                default:
                    return { text: `There is no tool named ${JSON.stringify(name)}.`, isError: true };
            }
        } catch (e) {
            this.#log(`${name} failed: ${describeError(e)}`);
            return { text: e instanceof LocalError ? capital(e.message) : `That could not be done: ${describeError(e)}.`, isError: true };
        }
    }

    /**
     * Loads run one after another. The core keeps one showing of a skill for the load that follows
     * it, and Pi runs a codemode script's calls in parallel: two loads at once would each show the
     * person a skill, the second showing would take the first one's place, and that load would be
     * refused and asked about again. Pi puts one question at a time to the person anyway; this
     * keeps each skill's questions together.
     */
    #oneAtATime<T>(run: () => Promise<T>): Promise<T> {
        const turn = this.#loads.then(run);
        this.#loads = turn.catch(() => undefined);
        return turn;
    }

    /**
     * Loads one skill. The person is asked first, by name, server and URI, unless they approved
     * this skill before from the same place with the same files. What is loaded is the entry they
     * were asked about, or nothing.
     */
    async #load(server: string, uri: string, ctx: CallContext): Promise<ToolAnswer> {
        // A call cancelled while it waited for its turn does nothing.
        if (ctx.signal?.aborted) throw new LocalError('the call was cancelled, so the skill is not loaded');
        await this.#ensure(server);
        // The person is asked about the server's entry as it is now (skills/get), not as an earlier
        // listing had it (Pi lists a server once, at the start). A server whose skills/get answer
        // can't be used is taken at its listing's word, for a skill it listed. Either way, what
        // the person approves is what is loaded: the load is held to this entry's files.
        const listed = await this.host.get(server, uri).catch((e: unknown) => {
            const known = this.host.listed(server).find((l) => l.entry.uri === uri);
            if (!known) throw e;
            this.#log(`${server}: skills/get for ${uri} could not be used (${describeError(e)}); asking about its listed entry`);
            return known;
        });
        if (ctx.signal?.aborted) throw new LocalError('the call was cancelled, so the skill is not loaded');
        const { entry } = listed;
        if (listed.declined) throw new LocalError(`this skill is not loaded: ${listed.declined}`);
        const hash = await manifestHash(entry);
        const fingerprint = fingerprintOf(this.conns.get(server)!.cfg);
        const source = this.#source(server);
        const approval = hash === undefined ? undefined : { server: source.name, fingerprint, uri: entry.uri, hash };
        let asked = false;
        let shown = false;
        if (!approval || !source.store.isApproved(approval)) {
            asked = true;
            const files = entry.resources === 'dynamic' ? [] : entry.resources;
            const root = rootOf(entry.uri)!;
            const outer = this.host.listed(server).find((l) => l.entry.uri !== entry.uri && root.startsWith(`${rootOf(l.entry.uri)}/`));
            let answer = await ctx.ask(questionText({ server, entry, files: files.length, bytes: files.reduce((n, r) => n + r.size, 0), changed: source.store.wasApproved(source.name, entry.uri), nestedIn: outer?.entry.frontmatter.name }), ['no', 'show', 'load']);
            if ('decision' in answer && answer.decision === 'show') {
                // Kept for the load: a generated skill, which no digest holds to this text, is loaded from this read.
                const read = await this.host.preview(server, uri, { keep: true });
                shown = true;
                if ((await manifestHash(read.entry)) !== hash) throw new LocalError('this skill changed on the server while it was being shown, so it is not loaded: load it again, and the user is asked about it as it is now');
                answer = await ctx.ask(previewText({ server, entry: read.entry, body: read.body, isVerified: read.isVerified }), ['no', 'load']);
            }
            if ('unavailable' in answer) throw new LocalError(`the skill is not loaded: the user could not be asked (${answer.unavailable}). A skill the user approves once in an interactive Pi session loads without the question afterwards, while it is unchanged`);
            if (answer.decision !== 'load') {
                this.#log(`${server}: ${uri} not approved`);
                throw new LocalError(`the user did not approve loading the skill ${JSON.stringify(entry.frontmatter.name)} from the MCP server ${JSON.stringify(server)}, so it is not loaded and nothing of it is used. Go on without it, and do not ask again unless the user brings it up`);
            }
        }
        if (ctx.signal?.aborted) throw new LocalError('the call was cancelled, so the skill is not loaded');
        // What is loaded is what the person was asked about: the same files (the manifest hash), and
        // where they were shown the text first, that text.
        const loaded = await this.host.load(server, uri, { expect: hash, shown });
        if (ctx.signal?.aborted) {
            this.host.release(server, uri);
            throw new LocalError('the call was cancelled, so the skill is not loaded');
        }
        if (approval && asked && !source.store.approve(approval)) this.#log(`${server}: the approval of ${uri} could not be kept`);
        this.#log(`${server}: loaded ${uri}${loaded.isVerified ? '' : ' (dynamic, unverified)'}${asked ? '' : ' (approved earlier)'}`);
        return { text: loadedText(loaded, { asked }, this.#o.prefix) };
    }

    #nameOf(server: string, skillUri: string): string {
        return this.host.held().find((h) => h.label === server && h.entry.uri === skillUri)?.entry.frontmatter.name ?? 'skill';
    }

    async stop(): Promise<void> {
        this.#closed = true;
        await Promise.all([...this.conns.values()].map((c) => c.close().catch(() => {})));
    }
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : s);

// The plugin's work, apart from OpenCode's API around it (plugin.ts): connect to
// the servers in OpenCode's MCP configuration, keep the ones that declared the
// Skills extension, list their skills, say what OpenCode lists each one as, and
// serve the four tools. Loading a skill is put to OpenCode's permission rules
// first, as `mcp_skills_load` on the skill as it is now (its server, its URI
// and its manifest's digest), so a saved approval covers that version only.
//
// This is the Codex form's App (polyfills/skills/codex/src/app.ts) with
// OpenCode's permission rules in place of an MCP elicitation, and OpenCode's
// skill registry in place of SKILL.md files on disk.

import { SkillChecks, discoveryKey, partialStatus } from '../../core/src/discovery.ts';
import { createHash } from 'node:crypto';
import { declarationOf, manifestHash, rootOf, SkillsHost, type Listed } from '../../core/src/skills.ts';
import { describeError, LocalError, secrets } from '../../core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../core/src/upstream.ts';
import { Connection } from '../../core/src/wire.ts';
import { directoryText, fileText, loadedText, statusText, type ServerNote } from './format.ts';
import { VERSION } from './version.ts';
import { FULL_NAMES, type Names } from './words.ts';

/** Asks OpenCode's permission rules about one action on one resource; resolves when allowed, throws otherwise. */
export type Ask = (action: string, resource: string, o: { save: boolean; metadata: Record<string, unknown> }) => Promise<void>;
export type CallContext = { ask: Ask; session: string };
export type ToolAnswer = { text: string; isError?: boolean };

const SIGN_IN = "it needs a sign-in this plugin cannot use (OpenCode's own sign-in for a server is not available to plugins): give it a header in its OpenCode configuration, or leave it to OpenCode";
/** Sessions a load is held for at once; the oldest is let go past this. */
const MAX_SESSIONS = 64;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** The id OpenCode lists a served skill by: `mcp-skills:<server>:<name>`, made unique where two share a name. */
export function skillIds(listed: Listed[], prefix = FULL_NAMES.prefix): Map<Listed, string> {
    const out = new Map<Listed, string>();
    const taken = new Set<string>();
    for (const l of listed) {
        let id = `${prefix}:${l.label}:${l.entry.frontmatter.name}`;
        if (taken.has(id)) id = `${id}-${sha(l.entry.uri).slice(0, 6)}`;
        taken.add(id);
        out.set(l, id);
    }
    return out;
}

export class App {
    readonly #checks = new SkillChecks();
    #servers: ServerTable['servers'] = {};
    readonly conns = new Map<string, Connection>();
    readonly unavailable: ServerNote[] = [];
    /** Why a connected server's last listing failed, by server, until one succeeds. */
    readonly listFailed = new Map<string, string>();
    readonly without: string[] = [];
    /** The listings, read at the start and again when they run out. */
    readonly catalog: SkillsHost;
    /** Per OpenCode session, what it loaded and the entry it was loaded from ("the held entry"). */
    readonly #sessions = new Map<string, SkillsHost>();
    readonly #log: (line: string) => void;
    readonly #names: Names;
    readonly #active: () => boolean;
    #closed = false;
    readonly #timeout: number;
    readonly #listedAt = new Map<string, { at: number; ttlMs: number }>();
    /** Called when the listed skills changed, so OpenCode's skill list is rebuilt. */
    onListed?: () => void | Promise<void>;
    /** Called when a session loaded a skill of a server, before its text is handed over (X8 keeps it). */
    onLoaded?: (session: string, server: string, skillUri: string) => Promise<void>;

    constructor(o: { log?: (line: string) => void; connectTimeoutMs?: number; names?: Names; active?: () => boolean } = {}) {
        this.#names = o.names ?? FULL_NAMES;
        this.#active = () => !this.#closed && (o.active?.() ?? true);
        this.#log = o.log ?? (() => {});
        this.#timeout = o.connectTimeoutMs ?? 10_000;
        this.catalog = this.#host();
    }

    #host(): SkillsHost {
        return new SkillsHost((label) => {
            const c = this.conns.get(label);
            return this.#active() && c?.connected ? c : undefined;
        });
    }

    #session(id: string): SkillsHost {
        let h = this.#sessions.get(id);
        if (h) {
            this.#sessions.delete(id);
            this.#sessions.set(id, h);
            return h;
        }
        h = this.#host();
        this.#sessions.set(id, h);
        while (this.#sessions.size > MAX_SESSIONS) this.#sessions.delete(this.#sessions.keys().next().value!);
        return h;
    }

    /** The skills a session has loaded, as (server, the URI of its SKILL.md). */
    loadedSkills(session: string): { server: string; uri: string }[] {
        return this.#sessions.get(session)?.held().map((h) => ({ server: h.label, uri: h.entry.uri })) ?? [];
    }

    loadedFrom(session: string): string[] {
        return [...new Set(this.#sessions.get(session)?.held().map((h) => h.label) ?? [])];
    }

    /** Looks at every server in the table once. Resolves when all have been looked at. */
    async start(table: ServerTable): Promise<void> {
        for (const [name, why] of Object.entries(table.skipped)) this.unavailable.push({ name, why });
        for (const cfg of Object.values(table.servers)) {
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
        this.#servers = table.servers;
        for (const name of Object.keys(table.servers)) this.#checks.eligible.add(name);
        await Promise.all([...this.#checks.eligible].map(async name => {
            await this.#checks.run(name, () => this.#look(name));
            // Publish each server's catalog as soon as it is ready.
            if (this.#active() && this.catalog.listed(name).length) await this.onListed?.();
        }));
    }

    async #look(name: string): Promise<void> {
        const cfg = this.#servers[name]!;
        const fingerprint = discoveryKey(cfg);
        if (!this.#active() || this.#checks.retry.blocked(name, fingerprint, Date.now())) return;
        this.#checks.clearNotes(name, this);

        const c = new Connection(name, cfg, { client: { name: this.#names.client, version: VERSION }, signInNote: SIGN_IN });
        try {
            await c.connect(this.#timeout);
        } catch {
            this.unavailable.push({ name, why: c.error ?? 'it could not be connected to' });
            return this.#log(`${name}: not connected: ${c.error}`);
        }
        if (!this.#active()) return c.close();
        const d = declarationOf(c);
        if (!d.declared) {
            this.#checks.retry.miss(name, fingerprint, Date.now());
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
        this.#listedAt.set(name, { at: Date.now(), ttlMs: result.skills[0]?.ttlMs ?? 0 });
        return result;
    }

    /** A connection that was lost (a local server that restarted) is made again when it is next needed. */
    async #ensure(label: string): Promise<void> {
        if (!this.conns.has(label) && this.#checks.eligible.has(label)) await this.#checks.run(label, () => this.#look(label));
        if (!this.#active()) throw new LocalError('this Skills connection is inactive');
        const c = this.conns.get(label);
        if (!c) throw new LocalError(`no MCP server named ${JSON.stringify(label)} serves skills in this OpenCode`);
        if (c.connected) return;
        const again = new Connection(label, c.cfg, c.options);
        try {
            await again.connect(this.#timeout);
        } catch {
            throw new LocalError(`the MCP server ${JSON.stringify(label)} is not reachable now (${again.error ?? 'no connection'})`);
        }
        if (!this.#active()) {
            await again.close();
            throw new LocalError('this Skills connection is inactive');
        }
        if (!declarationOf(again).declared) {
            await again.close();
            this.conns.delete(label);
            this.catalog.forget(label);
            this.onListed?.();
            throw new LocalError(`the MCP server ${JSON.stringify(label)} no longer declares the Skills extension`);
        }
        this.conns.set(label, again);
    }

    /** Reads a server's listing again once its own freshness hint (`ttlMs`) has run out, and not more than every ten seconds. */
    async #refresh(only?: string): Promise<void> {
        await this.#checks.list(only, async name => {
            if (!this.#active() || !Object.hasOwn(this.#servers, name)) return;
            const last = this.#listedAt.get(name);
            if (this.conns.has(name) && last && Date.now() - last.at < Math.max(last.ttlMs, 10_000)) return;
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
                this.#listedAt.set(name, { at: Date.now(), ttlMs: 0 });
            }
            if (this.#signature(name) !== before) {
                this.onListed?.();
            }
        });
    }

    #signature(name: string): string {
        return this.catalog
            .listed(name)
            .map((l) => `${l.entry.uri} ${JSON.stringify(l.entry.frontmatter)}`)
            .join('\n');
    }

    /** The skills OpenCode lists, with the id each goes by. */
    get offered(): { listed: Listed; id: string }[] {
        const usable = this.catalog.listed().filter((l) => !l.declined);
        const ids = skillIds(usable, this.#names.prefix);
        return usable.map((l) => ({ listed: l, id: ids.get(l)! }));
    }

    status(session: string, only?: string): string {
        const offered = this.offered;
        const skills = this.catalog.listed().filter((l) => only === undefined || l.label === only);
        const held = (this.#sessions.get(session)?.held() ?? []).map((x) => ({ label: x.label, uri: x.entry.uri }));
        return statusText({
            skills,
            refused: this.catalog.refused(only),
            loaded: held,
            servers: [...this.conns.entries()]
                .filter(([name]) => only === undefined || name === only)
                .map(([name, c]) => {
                    const d = declarationOf(c);
                    return { name, skills: this.catalog.listed(name).length, directoryRead: d.declared && d.directoryRead, listFailed: this.listFailed.get(name) };
                }),
            unavailable: only === undefined ? this.unavailable : this.unavailable.filter((u) => u.name === only),
            without: only === undefined ? this.without : [],
            ids: new Map(offered.map((o) => [o.listed, o.id]))
        }, this.#names);
    }

    /** Serves one tool. Whatever goes wrong is said in this plugin's own words, never a server's; OpenCode's own refusals pass through. */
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
                    const only = typeof p.server === 'string' && p.server ? p.server : undefined;
                    await this.#refresh(only);
                    return { text: partialStatus(this.status(ctx.session, only), this.#checks.progress(only)) };
                }
                case 'load_skill':
                    return await this.#load(text('server'), text('uri'), ctx);
                case 'read_skill_file': {
                    const [server, skill, path] = [text('server'), text('skill'), text('path')];
                    await this.#ensure(server);
                    const host = this.#session(ctx.session);
                    const file = await host.readFile(server, skill, path);
                    return { text: fileText(file, this.#nameOf(host, server, skill), this.#names) };
                }
                case 'list_skill_directory': {
                    const [server, skill] = [text('server'), text('skill')];
                    await this.#ensure(server);
                    const host = this.#session(ctx.session);
                    const dir = await host.listDirectory(server, skill, typeof p.path === 'string' ? p.path : '');
                    return { text: directoryText(server, this.#nameOf(host, server, skill), dir, skill) };
                }
                default:
                    return { text: `There is no tool named ${JSON.stringify(name)}.`, isError: true };
            }
        } catch (e) {
            // OpenCode's refusal (a deny rule, or the user's reject) goes back as OpenCode made it.
            if (e instanceof Refusal) throw e.original;
            this.#log(`${name} failed: ${describeError(e)}`);
            return { text: e instanceof LocalError ? capital(e.message) : `That could not be done: ${describeError(e)}.`, isError: true };
        }
    }

    /**
     * Loads one skill for one session, once OpenCode's rules allow `mcp_skills_load` on it as it is
     * now. What is loaded is the entry that was asked about, or nothing.
     */
    async #load(server: string, uri: string, ctx: CallContext): Promise<ToolAnswer> {
        await this.#ensure(server);
        const host = this.#session(ctx.session);
        if (!host.listed(server).length && this.catalog.listed(server).length) await host.list(server).catch(() => undefined);
        const listed = await host.entry(server, uri);
        const { entry } = listed;
        if (listed.declined) throw new LocalError(`this skill is not loaded: ${listed.declined}`);
        const hash = await manifestHash(entry);
        const files = entry.resources === 'dynamic' ? [] : entry.resources;
        // A skill inside another skill's folder needs its own yes, and the request says so (R4, X12).
        const root = rootOf(entry.uri) ?? '';
        const outer = this.catalog.listed(server).find((l) => l.entry.uri !== entry.uri && root.startsWith(`${rootOf(l.entry.uri)}/`));
        await ask(ctx, this.#names.actions.load, `${server}:${entry.uri}@${hash ?? 'dynamic'}`, {
            // A "dynamic" skill has no digest an approval could be bound to: it is asked about every time.
            save: hash !== undefined,
            metadata: {
                server,
                skill: entry.frontmatter.name,
                uri: entry.uri,
                ...(hash ? { sha256: hash, files: files.length, bytes: files.reduce((n, r) => n + r.size, 0) } : { dynamic: true }),
                ...(outer ? { nestedIn: outer.entry.frontmatter.name } : {}),
                note: `Not a local skill: its text is the MCP server ${JSON.stringify(server)}'s content.${outer ? ` It is nested inside the skill ${JSON.stringify(outer.entry.frontmatter.name)}; approving that one does not approve this one.` : ''}`
            }
        });
        const loaded = await host.load(server, uri, { expect: hash });
        // Kept before the text is handed over: a later cross-server read in this session, a
        // subagent of it, or after a restart, is checked against it.
        await this.onLoaded?.(ctx.session, server, entry.uri);
        this.#log(`${server}: loaded ${uri}${loaded.isVerified ? '' : ' (dynamic, unverified)'}`);
        return { text: loadedText(loaded, this.#names) };
    }

    #nameOf(host: SkillsHost, server: string, skillUri: string): string {
        return host.held().find((h) => h.label === server && h.entry.uri === skillUri)?.entry.frontmatter.name ?? 'skill';
    }

    async stop(): Promise<void> {
        this.#closed = true;
        await Promise.all([...this.conns.values()].map((c) => c.close().catch(() => {})));
    }
}

/** OpenCode said no: its own error, kept to be thrown again unchanged. */
class Refusal extends Error {
    readonly original: unknown;
    constructor(original: unknown) {
        super('refused by OpenCode');
        this.original = original;
    }
}

async function ask(ctx: CallContext, ...args: Parameters<Ask>): Promise<void> {
    try {
        await ctx.ask(...args);
    } catch (e) {
        throw new Refusal(e);
    }
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : s);

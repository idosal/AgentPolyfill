// What the plugin keeps on disk, in its own folder (`$CODEX_HOME/mcp-skills` by default),
// private to the user:
//
//   approvals.json  each yes the user gave to load a skill: the server's name, a
//                   fingerprint of where the server is (its URL or command, no
//                   credentials), the skill's URI, and a hash over every file's URI and
//                   digest. A later load of the same skill, from the same place, with the
//                   same files, is not asked about again. At most 2,000 are kept.
//   servers.json    which configured servers declared the Skills extension when last
//                   looked at, so the others are not connected to at every start.
//   settings.json   the user's own settings for this plugin (written by hand, never by
//                   the plugin): {"servers": [...]} to look only at those, {"skip": [...]}
//                   to never look at those, {"off": true} to do nothing.
//   mcp-skills.log  what the helper did, with known secrets taken out.
//
// No skill content and no tokens.

import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_IDENTITY, fileName, type Identity } from '../../core/src/identity.ts';

export type Approval = { server: string; fingerprint: string; uri: string; hash: string };
export type Known = { fingerprint: string; declares: boolean; at: number };
export type Settings = { servers?: string[]; skip?: string[]; plugins?: boolean; off?: boolean };

const MAX_APPROVALS = 2000;
const names = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : undefined);

function readJson(path: string): unknown {
    try {
        return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch {
        return undefined;
    }
}

export class Store {
    readonly dir: string;
    readonly identity: Identity;
    readonly #now: () => number;

    static inHome(home: string, options: Partial<Identity> = {}): Store {
        const identity = { ...DEFAULT_IDENTITY, ...options };
        return new Store(join(home, fileName(identity.stateFolder)), Date.now, identity);
    }

    constructor(dir: string, now: () => number = Date.now, identity: Identity = DEFAULT_IDENTITY) {
        for (const name of [identity.approvalsFile, identity.serversFile, identity.settingsFile, identity.logFile]) fileName(name);
        this.identity = identity;
        this.dir = dir;
        this.#now = now;
        try {
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            chmodSync(dir, 0o700);
        } catch {
            // the store is best effort: without it every load is asked about
        }
    }

    #write(name: string, value: unknown): boolean {
        const path = join(this.dir, name);
        const tmp = `${path}.${process.pid}.tmp`;
        try {
            writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
            renameSync(tmp, path);
            return true;
        } catch {
            return false;
        }
    }

    #approvals(): (Approval & { at: number })[] {
        const raw = readJson(join(this.dir, this.identity.approvalsFile));
        const list = Array.isArray((raw as { approvals?: unknown })?.approvals) ? (raw as { approvals: unknown[] }).approvals : [];
        return list.filter((a): a is Approval & { at: number } => {
            const x = a as Record<string, unknown>;
            return typeof x === 'object' && x !== null && ['server', 'fingerprint', 'uri', 'hash'].every((k) => typeof x[k] === 'string') && typeof x.at === 'number';
        });
    }

    /** Whether the user approved this skill, from this place, with exactly these files. Read afresh each time. */
    isApproved(a: Approval): boolean {
        return this.#approvals().some((x) => x.server === a.server && x.fingerprint === a.fingerprint && x.uri === a.uri && x.hash === a.hash);
    }

    /** Whether the user approved this skill before, as it was then: it has changed (or moved) since. */
    wasApproved(server: string, uri: string): boolean {
        return this.#approvals().some((x) => x.server === server && x.uri === uri);
    }

    /** For a host that asks each time: whether a yes was given for this skill, and not for it as it is now. */
    changedSince(a: Omit<Approval, 'hash'> & { hash?: string }): boolean {
        return this.wasApproved(a.server, a.uri) && !(a.hash !== undefined && this.isApproved({ ...a, hash: a.hash }));
    }

    /** Keeps a yes. Says whether it could be kept; the load it was given for goes ahead either way. */
    approve(a: Approval): boolean {
        const rest = this.#approvals().filter((x) => !(x.server === a.server && x.uri === a.uri));
        const next = [...rest, { ...a, at: this.#now() }].slice(-MAX_APPROVALS);
        return this.#write(this.identity.approvalsFile, { version: 1, approvals: next });
    }

    /** Drops every kept yes, or those for one server. */
    forget(server?: string): void {
        this.#write(this.identity.approvalsFile, { version: 1, approvals: server === undefined ? [] : this.#approvals().filter((x) => x.server !== server) });
    }

    known(): Record<string, Known> {
        const raw = readJson(join(this.dir, this.identity.serversFile));
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
        return Object.fromEntries(Object.entries(raw).filter((e): e is [string, Known] => typeof e[1]?.fingerprint === 'string' && typeof e[1]?.declares === 'boolean' && typeof e[1]?.at === 'number'));
    }

    learn(name: string, k: Known): void {
        this.#write(this.identity.serversFile, { ...this.known(), [name]: k });
    }

    settings(): Settings {
        const raw = readJson(join(this.dir, this.identity.settingsFile)) as Record<string, unknown> | undefined;
        if (typeof raw !== 'object' || raw === null) return {};
        return { servers: names(raw.servers), skip: names(raw.skip), plugins: raw.plugins !== false, off: raw.off === true };
    }
}

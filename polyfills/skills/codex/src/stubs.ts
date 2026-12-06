// How Codex comes to list the skills your MCP servers serve, natively.
//
// Codex lists every SKILL.md it finds in its skill folders, and `~/.agents/skills`
// is one of them. For each served skill, the helper writes a short SKILL.md of
// its own into a folder there that is the plugin's alone:
//
//   ~/.agents/skills/mcp-skills-served/<server>-<6 hex>/<16 hex of the skill's URI>/SKILL.md
//
// Not in the plugin's own folder: Codex copies that folder afresh whenever the
// marketplace it came from is updated, which would delete them. Codex watches
// `~/.agents/skills`, so what is written there is listed from the next turn.
//
// A stub holds the skill's name (as `mcp-skills:<server>:<name>`), its description
// from the server's listing (marked with the server's name), and a body in the
// plugin's own words that says how to load the skill: with the load_skill tool,
// which asks the user, fetches the skill from its server and verifies it. No file of
// the skill is fetched to write it, and none of its content is written to disk: what
// a server sends in its listing is all it uses ("Lazy Retrieval"), and nothing of a
// skill gains a local file's standing by being on disk.
//
// The path carries the server's identity (its name in your config, and a hash of the
// exact name, so two names that differ only in case never share a folder) and the
// skill's URI (a hash, so nothing of a URI is used as a path). The folder is the
// plugin's own: nothing outside `mcp-skills-served/` is touched, nothing in it but
// these folders, and only folders whose names have this shape are removed. A
// symbolic link found there is removed, never followed.

import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rootOf, type Listed } from '../../core/src/skills.ts';
import { INVISIBLE_TEXT, oneLine } from '../../core/src/untrusted.ts';
import { DEFAULT_IDENTITY, fileName, type Identity } from '../../core/src/identity.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** The most served skills written for Codex to list. More are still reachable with list_skills. */
export const MAX_STUBS = 100;
const LABEL_DIR = /^(?:[a-z0-9][a-z0-9_-]{0,63}-[0-9a-f]{6}|group\.[0-9a-f]{64})$/;
const MARKER = '.agentpolyfill-skills';
// Bind the marker to this directory, so copying a marker into a personal folder cannot adopt it.
const markerText = (st: { dev: bigint; ino: bigint }) => `AgentPolyfill Skills stub folder v1\n${st.dev}:${st.ino}\n`;
const SKILL_DIR = /^[0-9a-f]{16}$/;
const NAME_LIMIT = 64;

export function labelDir(label: string): string {
    // A combined table presents repeated names as owner/name. Keep the label in one directory.
    if (/[/\\]/.test(label)) return `group.${sha256(label)}`;
    return `${label.toLowerCase()}-${sha256(label).slice(0, 6)}`;
}
export const stubDir = (root: string, label: string, uri: string): string => join(root, labelDir(label), sha256(uri).slice(0, 16));
export const stubPath = (root: string, label: string, uri: string): string => join(stubDir(root, label, uri), 'SKILL.md');

/** Zero-width, format and direction marks, the soft hyphen, the fillers and the tag characters (the core's set). */
const INVISIBLE_ALL = new RegExp(INVISIBLE_TEXT.source, 'gu');

/**
 * Removes what text must not carry into a listing: control characters (oneLine) and characters
 * that show nothing but change how the text reads, or hide text (INVISIBLE_TEXT).
 */
export function plain(text: unknown, max: number): string {
    const cleaned = String(text ?? '').toWellFormed().replace(INVISIBLE_ALL, '');
    return oneLine(cleaned, max);
}

/** Where the stubs go: a folder of the plugin's own in `~/.agents/skills`, a skill root Codex reads and watches. */
export const stubRootOf = (home: string, identity: Pick<Identity, 'stubFolder'> = DEFAULT_IDENTITY): string => join(home, '.agents', 'skills', fileName(identity.stubFolder));

/**
 * The name each listed skill goes by in Codex, `mcp-skills:<server>:<name>`. Two skills of one
 * server with the same name each get a part of their URI's hash, so neither is dropped or
 * preferred; a name too long for Codex (64 characters) is cut and given the same.
 */
export function stubNames(skills: Listed[], identity: Pick<Identity, 'skillPrefix'> = DEFAULT_IDENTITY): Map<Listed, string> {
    const out = new Map<Listed, string>();
    const count = new Map<string, number>();
    const baseOf = (l: Listed) => `${identity.skillPrefix}:${l.label}:${l.entry.frontmatter.name}`;
    for (const l of skills) count.set(baseOf(l), (count.get(baseOf(l)) ?? 0) + 1);
    for (const l of skills) {
        const base = baseOf(l);
        // A shortened copy ID can lose the part naming the copy or owner. Bind the suffix to both.
        const scoped = identity.skillPrefix !== DEFAULT_IDENTITY.skillPrefix || l.label.includes('/');
        const tag = sha256(scoped ? `${base}\n${l.entry.uri}` : l.entry.uri).slice(0, 6);
        const name = (count.get(base) ?? 0) > 1 || base.length > NAME_LIMIT ? `${base.slice(0, NAME_LIMIT - 7)}-${tag}` : base;
        out.set(l, name);
    }
    return out;
}

/** The SKILL.md written for one served skill. Everything but the description is this plugin's own text. */
export function renderStub(l: Listed, name: string, identity: Identity = DEFAULT_IDENTITY): string {
    const q = JSON.stringify;
    const description = `[MCP server ${q(l.label)}, not a local skill] ${plain(l.entry.frontmatter.description, 900)}`;
    return [
        '---',
        `name: ${q(name)}`,
        `description: ${q(description)}`,
        '---',
        '',
        `# ${l.entry.frontmatter.name}, served by the MCP server ${q(l.label)}`,
        '',
        `This skill is not on this computer. The MCP server ${q(l.label)} serves it over the MCP Skills extension, and this file only says how to load it. Its description above is that server's text.`,
        '',
        `To use it, call the \`${identity.loadSkill}\` tool of the \`${identity.pluginName}\` MCP server with exactly these arguments:`,
        '',
        '```json',
        JSON.stringify({ server: l.label, uri: l.entry.uri }, null, 2),
        '```',
        '',
        `That tool asks the user first, then fetches the skill from that server, checks it against the digests the server published, and returns its text marked with where it came from. Read the files the skill refers to with \`${identity.readSkillFile}\` (same server, the skill's URI, and the path), not from this folder: they are not here.`,
        '',
        'If the tool is not there, or the user does not approve the skill, say so and go on without it.',
        ''
    ].join('\n');
}

export type StubSync = {
    /** Each server whose listing was read this time, with the skills to write for it. */
    listed: Map<string, Listed[]>;
    /** Servers whose skills stay as they were written before (configured, but not reachable now). */
    keep: Set<string>;
};

export type StubWriter = boolean | (() => boolean);

function holds(writer: StubWriter): boolean {
    return typeof writer === 'function' ? writer() : writer;
}

function marked(root: string): boolean {
    const st = lstatSync(root, { bigint: true, throwIfNoEntry: false });
    if (!st?.isDirectory()) return false;
    const marker = join(root, MARKER);
    if (!lstatSync(marker, { throwIfNoEntry: false })?.isFile()) return false;
    try {
        return readFileSync(marker, 'utf8') === markerText(st);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

function lock(root: string): (() => void) | undefined {
    const dir = join(root, '.lock');
    for (let i = 0; i < 40; i++) {
        try {
            mkdirSync(dir);
            return () => {
                try {
                    rmdirSync(dir);
                } catch {
                    // already gone
                }
            };
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'ENOENT') return undefined;
            if (code !== 'EEXIST') throw error;
            try {
                // Another session's helper is writing. A lock older than 30 seconds was left behind.
                if (Date.now() - statSync(dir).mtimeMs > 30_000) rmdirSync(dir);
            } catch {
                // gone meanwhile
            }
            // A short wait; this runs rarely, when a session's listing changes.
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
    }
    throw new Error('The Skills stub folder is busy');
}

function remove(path: string): void {
    const st = lstatSync(path, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isSymbolicLink() || !st.isDirectory()) unlinkSync(path);
    else rmSync(path, { recursive: true, force: true });
}

function writeIfChanged(path: string, text: string): boolean {
    try {
        if (!lstatSync(path).isSymbolicLink() && readFileSync(path, 'utf8') === text) return false;
    } catch {
        // not there yet
    }
    const tmp = join(dirname(path), `.SKILL.md.${randomUUID()}.tmp`);
    writeFileSync(tmp, text, { mode: 0o644, flag: 'wx' });
    try {
        renameSync(tmp, path);
    } finally {
        rmSync(tmp, { force: true });
    }
    return true;
}

/** A real folder at `path`: whatever else is there (a file, a symbolic link) is removed first. */
function realDir(path: string): void {
    const st = lstatSync(path, { throwIfNoEntry: false });
    if (st && (st.isSymbolicLink() || !st.isDirectory())) remove(path);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) mkdirSync(path);
}

/**
 * Makes `root` hold exactly the stubs for what was listed, at most MAX_STUBS in all: writes what is
 * new or changed, removes what is no longer served, and leaves alone the folders of the servers in
 * `keep`. Says how many files it wrote and how many folders it removed.
 */
export function syncStubs(root: string, s: StubSync, options: { identity?: Identity; canWrite?: StubWriter } = {}): { written: number; removed: number; omitted: number } {
    const { identity = DEFAULT_IDENTITY, canWrite = true } = options;
    const unchanged = { written: 0, removed: 0, omitted: 0 };
    if (!holds(canWrite)) return unchanged;
    mkdirSync(dirname(root), { recursive: true });
    try {
        mkdirSync(root);
        writeFileSync(join(root, MARKER), markerText(lstatSync(root, { bigint: true })), { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        // Copies leave pre-existing unmarked folders alone. The full adapter still syncs legacy stubs.
        if (options.canWrite === undefined) realDir(root);
        else if (!marked(root)) return unchanged;
    }
    const unlock = lock(root);
    if (!unlock) return unchanged;
    let written = 0;
    let removed = 0;
    let omitted = 0;
    try {
        if (!holds(canWrite) || (options.canWrite !== undefined && !marked(root))) return unchanged;
        const all = [...s.listed.values()].flat().filter((l) => !l.declined && rootOf(l.entry.uri) !== undefined);
        const shown = all.slice(0, MAX_STUBS);
        omitted = all.length - shown.length;
        const names = stubNames(shown, identity);
        const wanted = new Map<string, Set<string>>();
        for (const label of s.listed.keys()) wanted.set(labelDir(label), new Set());
        for (const l of shown) {
            realDir(join(root, labelDir(l.label)));
            const dir = stubDir(root, l.label, l.entry.uri);
            wanted.get(labelDir(l.label))!.add(sha256(l.entry.uri).slice(0, 16));
            realDir(dir);
            if (writeIfChanged(join(dir, 'SKILL.md'), renderStub(l, names.get(l)!, identity))) written++;
        }
        const kept = new Set([...s.keep].map(labelDir));
        for (const entry of readdirSync(root, { withFileTypes: true })) {
            if (!LABEL_DIR.test(entry.name)) continue;
            const path = join(root, entry.name);
            const want = wanted.get(entry.name);
            if (!want) {
                if (kept.has(entry.name)) continue;
                remove(path);
                removed++;
                continue;
            }
            if (entry.isSymbolicLink() || !entry.isDirectory()) {
                remove(path);
                removed++;
                continue;
            }
            for (const skill of readdirSync(path)) {
                if (!SKILL_DIR.test(skill) || want.has(skill)) continue;
                remove(join(path, skill));
                removed++;
            }
        }
    } finally {
        unlock();
    }
    return { written, removed, omitted };
}

/** Remove only a root created by syncStubs, while the caller still owns its writer claim. */
export function removeStubFolder(root: string, canWrite: StubWriter = true): boolean {
    if (!holds(canWrite) || !marked(root)) return false;
    const unlock = lock(root);
    if (!unlock) return false;
    const retired = join(dirname(root), `.skills-${randomUUID()}`);
    try {
        if (!holds(canWrite) || !marked(root)) {
            unlock();
            return false;
        }
        // Move the lock with the folder. A new writer can now create its own root at the old path.
        renameSync(root, retired);
    } catch (error) {
        unlock();
        throw error;
    }
    rmSync(retired, { recursive: true, force: true });
    return true;
}

/**
 * Removes the stubs an earlier version wrote into the plugin's own folder (`<plugin>/skills/served`,
 * up to 0.1.4), so a copy of the plugin that still has them does not list them twice. Only folders
 * of the stubs' shape are removed, and a symbolic link is never followed.
 */
export function removeOldStubs(pluginRoot: string): number {
    const old = join(pluginRoot, 'skills', 'served');
    const st = lstatSync(old, { throwIfNoEntry: false });
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return 0;
    let removed = 0;
    for (const entry of readdirSync(old)) {
        if (!LABEL_DIR.test(entry) && entry !== '.lock') continue;
        remove(join(old, entry));
        removed++;
    }
    try {
        rmdirSync(old);
    } catch {
        // something else is in there: it is left as it is
    }
    return removed;
}

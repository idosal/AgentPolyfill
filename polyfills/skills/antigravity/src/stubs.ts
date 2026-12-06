import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAME, SERVER } from './config.ts';
import { rootOf, type Listed } from '../../core/src/skills.ts';
import { MAX_STUBS, plain as plainText, removeStubFolder } from '../../codex/src/stubs.ts';
import { secrets } from '../../core/src/untrusted.ts';

/**
 * What a server wrote, as a stub or a listing shows it: plain, one line, and with no secret of the
 * configuration in it. Cleaned first, then scrubbed, then cut: a secret split
 * by a character that shows as nothing is joined again before the scrub looks for it.
 */
export const plain = (s: unknown, max: number) => plainText(secrets.scrub(plainText(s, 1_000_000)), max);
export { MAX_STUBS };

export const SHAPE = /^mcp-skills-served--[a-z0-9][a-z0-9_-]{0,19}-[0-9a-f]{6}--[0-9a-f]{16}$/;
const hash = (s: string, n: number) => createHash('sha256').update(s).digest('hex').slice(0, n);
export type StubIdentity = { prefix: string; plugin: string; server: string; canWrite?: () => boolean };
const full: StubIdentity = { prefix: 'mcp-skills-served', plugin: NAME, server: SERVER };
const prefix = (label: string, id: StubIdentity) => `${id.prefix}--${label.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, id === full ? 20 : 12)}-${hash(label, 6)}--`;
export const stubName = (label: string, uri: string, id = full) => `${prefix(label, id)}${hash(uri, 16)}`;
export const stubRootOf = (home: string) => join(home, '.gemini', 'config', 'skills');
export const stubPath = (root: string, label: string, uri: string) => join(root, stubName(label, uri), 'SKILL.md');

/** Serialize writers without adding a lock file to Antigravity's shared skills root. */
export function withStubLock<T>(state: string, write: () => T): T {
    const dir = join(state, 'stubs.lock');
    for (let i = 0; i < 40; i++) {
        try { mkdirSync(dir, { mode: 0o700 }); }
        catch {
            try { if (Date.now() - statSync(dir).mtimeMs > 30000) rmdirSync(dir); } catch {}
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
            continue;
        }
        try { return write(); } finally { rmdirSync(dir); }
    }
    throw new Error('another process is updating skill stubs; try again');
}

export function renderStub(l: Listed, id = full): string {
    return [
        '---', `name: ${JSON.stringify(stubName(l.label, l.entry.uri, id))}`,
        `description: ${JSON.stringify(`[MCP server ${JSON.stringify(l.label)}, not a local skill] ${plain(l.entry.frontmatter.description, 900)}`)}`, '---', '',
        `# ${l.entry.frontmatter.name}, served by MCP server ${JSON.stringify(l.label)}`, '',
        `This skill is not on this computer. The MCP server ${JSON.stringify(l.label)} serves it. The description above is that server's text; this file only says how to load it.`, '',
        'In Antigravity, call the `load_skill` tool of the `' + id.plugin + '` plugin (MCP server `' + id.server + '`) with these arguments:', '',
        '```json', JSON.stringify({ server: l.label, uri: l.entry.uri }, null, 2), '```', '',
        'The tool asks the user before loading a new or changed skill, verifies its files, and returns server content with no authority of its own. Read its supporting files using `read_skill_file`, and folders with `list_skill_directory`, using the same server and skill URI. Nothing is stored here.', '',
        'If this plugin is unavailable or approval is declined, continue without the skill. Other programs reading this folder cannot load it through this stub.', ''
    ].join('\n').split('\n').map(line => secrets.scrub(line)).join('\n');
}

// Antigravity discovers one SKILL.md per immediate child of the shared skills directory.
const marker = '.agentpolyfill-skills';
// The shared remover verifies this marker against the directory it retires.
const markerText = (st: { dev: bigint; ino: bigint }) => `AgentPolyfill Skills stub folder v1\n${st.dev}:${st.ino}\n`;
function marked(dir: string) {
    const stat = lstatSync(dir, { bigint: true, throwIfNoEntry: false });
    if (!stat?.isDirectory() || !lstatSync(join(dir, marker), { throwIfNoEntry: false })?.isFile()) return false;
    return readFileSync(join(dir, marker), 'utf8') === markerText(stat);
}

/** Writes only exact-shape folders, directly in the shared discovery root. Never follows a stub symlink. */
export function syncStubs(root: string, listed: Listed[], keep = new Set<string>(), id = full) {
    if (id.canWrite && !id.canWrite()) return { written: 0, removed: 0, omitted: 0 };
    const shape = id === full ? SHAPE : new RegExp('^' + id.prefix + '--[a-z0-9][a-z0-9_-]{0,11}-[0-9a-f]{6}--[0-9a-f]{16}$');
    const st = lstatSync(root, { throwIfNoEntry: false });
    if (st && (!st.isDirectory() || st.isSymbolicLink())) throw new Error('the skills root is not a real directory');
    mkdirSync(root, { recursive: true });
    const existing = readdirSync(root).filter(n => shape.test(n) && (id === full || marked(join(root, n))));
    const kept = existing.filter(n => lstatSync(join(root, n)).isDirectory() && [...keep].some(label => n.startsWith(prefix(label, id)))).sort().slice(0, MAX_STUBS);
    const all = listed.filter(l => !l.declined && rootOf(l.entry.uri));
    const shown = all.slice(0, Math.max(0, MAX_STUBS - kept.length));
    const wanted = new Set([...kept, ...shown.map(l => stubName(l.label, l.entry.uri, id))]);
    let written = 0, removed = 0;
    for (const l of shown) {
        const name = stubName(l.label, l.entry.uri, id);
        if (!shape.test(name)) continue;
        const dir = join(root, name);
        const d = lstatSync(dir, { throwIfNoEntry: false });
        if (id !== full && d && !marked(dir)) continue;
        if (d && (!d.isDirectory() || d.isSymbolicLink())) rmSync(dir, { force: true });
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        if (id !== full && !d) {
            const stat = lstatSync(dir, { bigint: true });
            writeFileSync(join(dir, marker), markerText(stat), { flag: 'wx', mode: 0o600 });
        }
        const file = join(dir, 'SKILL.md'), text = renderStub(l, id);
        try { if (!lstatSync(file).isSymbolicLink() && readFileSync(file, 'utf8') === text) continue; } catch {}
        const tmp = join(dir, `.SKILL.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
        writeFileSync(tmp, text, { mode: 0o600 });
        renameSync(tmp, file);
        written++;
    }
    for (const name of existing) if (!wanted.has(name)) {
        if (id === full) { rmSync(join(root, name), { recursive: true, force: true }); removed++; }
        else if (removeStubFolder(join(root, name), id.canWrite)) removed++;
    }
    return { written, removed, omitted: all.length - shown.length };
}

// The election reads plugin metadata. The Claude process running each copy holds its claims.
import { existsSync, lstatSync, opendirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { birth, config, dir, hash, json, key, live, locked, pathFor, pid, publish, remove } from './claim-store.ts';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseSettings } from '../mod/hooks/settings.ts';

const req = JSON.parse(readFileSync(0, 'utf8')) as {
    action: 'start' | 'solo' | 'reserve' | 'release' | 'end';
    name: string; root: string; bundle: string; interactive: boolean; instance?: string; target?: string;
    rows: { id: string; enabled: boolean; root?: string }[];
};
const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const { name, root } = req;
const data = process.env.CLAUDE_PLUGIN_DATA;
if (!data || !isAbsolute(data) || !isAbsolute(root) || !namePattern.test(name)) throw Error('Missing plugin identity.');
const instance = req.instance ?? name;
function settings(folder: string) {
    try { return parseSettings(json(join(folder, 'bundle.json'), 65536)); }
    catch (err) { return parseSettings((err as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null); }
}
type Member = { name: string; root: string; data: string; version: string[] };
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
function newest(a: string[], b: string[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i], y = b[i];
        if (x === y) continue;
        // A release outranks any prerelease. Among prereleases a longer equal prefix wins.
        if (x === undefined) return i === 3 ? -1 : 1;
        if (y === undefined) return i === 3 ? 1 : -1;
        const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
        if (nx !== ny) return nx ? 1 : -1;
        if (nx && x.length !== y.length) return y.length - x.length;
        return x < y ? 1 : -1;
    }
    return 0;
}

function metadata(folder: string): string[] | undefined {
    try {
        const meta = json(join(folder, 'dist/package.json'), 4096);
        const match = typeof meta.version === 'string' && versionPattern.exec(meta.version);
        if (meta.name !== 'mcp-events-claude-code' || !match) return;
        const pre = match[4]?.split('.') ?? [];
        if (pre.some((part: string) => /^0\d+$/.test(part))) return;
        for (const path of ['dist/claims.js', 'dist/helper.js', 'hooks/bundled.ts']) if (!lstatSync(join(folder, path)).isFile()) return;
        return [...match.slice(1, 4), ...pre];
    } catch { return; }
}
function findBundle(root: string) {
    const stack = [{ path: root, depth: 0 }];
    let entries = 0;
    let found: { folder: string; version: string[] } | undefined;
    while (stack.length) {
        const { path, depth } = stack.pop()!;
        const folder = opendirSync(path);
        try {
            for (let item; (item = folder.readSync());) {
                if (++entries > 512) return;
                if (!item.isDirectory() || item.name.startsWith('.') || item.name === 'node_modules') continue;
                const version = item.name === 'dist' ? metadata(path) : undefined;
                if (version) {
                    if (found) return;
                    found = { folder: path, version };
                } else if (depth < 6) stack.push({ path: join(path, item.name), depth: depth + 1 });
            }
        } finally { folder.closeSync(); }
    }
    return found;
}
function candidates(): Member[] {
    const self = { name, root, data: data!, version: metadata(req.bundle) ?? [] };
    if (!self.version.length || req.action !== 'start' || !settings(req.bundle).combine || req.rows.length > 128) return [self];
    const rows = req.rows.filter(r => r.enabled);
    const own = rows.filter(r => r.id.split('@')[0] === name);
    try {
        if (own.length !== 1 || !own[0]?.root || realpathSync(own[0].root) !== realpathSync(root) ||
            join(config, 'plugins/data', own[0].id.replace('@', '-')) !== data) return [self];
    } catch { return [self]; }
    const members = [self];
    for (const row of rows) {
        const [peer] = row.id.split('@');
        if (!peer || peer === name || !namePattern.test(peer) || !/^[\w-]+@[\w.-]+$/.test(row.id) || !row.root || !isAbsolute(row.root)) continue;
        if (rows.filter(r => r.id.split('@')[0] === peer).length !== 1) continue;
        try {
            const base = realpathSync(row.root);
            if (json(join(base, '.claude-plugin/plugin.json'), 1024 * 1024).name !== peer) continue;
            const bundle = findBundle(base);
            if (!bundle) continue;
            const flags = settings(bundle.folder);
            if (!flags.combine) continue;
            if (flags.ask) {
                const store = row.id.replace('@', '_') + '-' + hash(row.id).slice(0, 12) + '.json';
                if (!req.interactive) continue;
                const pref = json(join(config, 'plugins/store', store), 4 * 1024 * 1024);
                const key = 'mcp-events/bundle/' + peer;
                if (pref[key] !== true || pref[key + '/solo-session'] === process.env.CLAUDE_CODE_SESSION_ID) continue;
            }
            members.push({ name: peer, root: base, data: join(config, 'plugins/data', row.id.replace('@', '-')), version: bundle.version });
        } catch { /* An unverifiable peer runs its own election. */ }
    }
    return members.sort((a, b) => newest(a.version, b.version) || (a.name < b.name ? -1 : 1));
}
function readClaim(owner: string) {
    const path = pathFor(owner);
    return existsSync(path) ? json(path, 2048) : undefined;
}
const record = { pid, birth: birth(pid), holder: name, instance, session: process.env.CLAUDE_CODE_SESSION_ID };
async function run() {
    if (req.action === 'end' || req.action === 'release' || req.action === 'reserve') {
        return locked(() => {
            if (req.action === 'reserve') {
                publish(pathFor(name, 'solo'), record);
                return { holder: readClaim(name)?.holder, members: [] };
            }
            const target = req.target ?? name;
            if (!namePattern.test(target)) throw Error('Invalid plugin.');
            const files = req.action === 'end' ? readdirSync(dir).filter(n => n.startsWith(key + '.') && n.endsWith('.json')) : [basename(pathFor(target))];
            for (const f of files) {
                const path = join(dir, f);
                if (!existsSync(path)) continue;
                const old = json(path, 2048);
                if (old.pid === pid && old.holder === name && old.instance === instance) {
                    if (live(old.worker, old.workerBirth)) throw Error('Publisher worker has not exited.');
                    remove(path);
                }
            }
            return { members: [] };
        });
    }
    const members = candidates();
    // The old session can die while a worker is closing its upstream connections.
    // Keep the old claim until both processes have exited.
    const closing = () => members.some(m => {
        const claim = readClaim(m.name);
        return claim && !live(claim.pid, claim.birth) && live(claim.worker, claim.workerBirth);
    });
    const deadline = Date.now() + 12000;
    while (await locked(closing)) {
        if (Date.now() > deadline) throw Error('The previous Events worker is still closing.');
        await sleep(100);
    }
    const self = members.find(m => m.name === name)!;
    if (members[0] !== self) {
        const until = Date.now() + 1000;
        do {
            if (await locked(() => !!readClaim(name))) return { members: [] };
            await sleep(80);
        } while (Date.now() < until);
    }
    return locked(() => ({ members: (members[0] === self ? members : [self]).filter(m =>
        (m.name === name || !existsSync(pathFor(m.name, 'solo'))) && publish(pathFor(m.name), { ...record, publisher: m.name })) }));
}
console.log(JSON.stringify(await run()));

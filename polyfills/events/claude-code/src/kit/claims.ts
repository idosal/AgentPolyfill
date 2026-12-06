// The election reads plugin metadata. The Claude process running each copy holds its claims.
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { birth, createClaimStore, hash, json, live, remove } from './claim-store.ts';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseSettings } from '../hook-policy.ts';

import type { Family } from '../../mod/hooks/kit/policy.js';
import type { BundleLayout } from '../../mod/hooks/kit/layout.ts';

export async function allocate(family: Family, layout: BundleLayout) {
    const { acquire, config, dir, hasClaim, key, locked, pathFor, pid, publish } = createClaimStore(family);
    // Claude writes the request through a pipe. Wait for EOF even when the pipe is not ready yet.
    let input = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) input += chunk;
    const req = JSON.parse(input) as {
        action: 'start' | 'resume' | 'solo' | 'reserve' | 'release' | 'end';
        name: string; root: string; bundle: string; interactive: boolean; loadedAt: number; instance?: string; target?: string; retry?: boolean;
        rows: { id: string; enabled: boolean; root?: string }[];
    };
    const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
    if (!['start', 'resume', 'solo', 'reserve', 'release', 'end'].includes(req.action) ||
        !Array.isArray(req.rows) || typeof req.bundle !== 'string' || !isAbsolute(req.bundle)) throw Error('Invalid request.');
    const { name, root } = req;
    const data = process.env.CLAUDE_PLUGIN_DATA;
    if (!data || !isAbsolute(data) || typeof root !== 'string' || !isAbsolute(root) || typeof name !== 'string' || !namePattern.test(name)) throw Error('Missing plugin identity.');
    const instance = req.instance ?? name;
    function settings(folder: string) {
        try { return parseSettings(json(join(folder, 'bundle.json'), 65536), family.askDefault); }
        catch (err) { return parseSettings((err as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null, family.askDefault); }
    }
    type Member = { name: string; root: string; data: string; folder: string; version: string[] };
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
            if (meta.name !== family.marker || !match) return;
            const pre = match[4]?.split('.') ?? [];
            if (pre.some((part: string) => /^0\d+$/.test(part))) return;
            for (const path of ['dist/claims.js', 'hooks/' + layout.entry, ...(layout.requiredFiles ?? [])]) if (!lstatSync(join(folder, path)).isFile()) return;
            return [...match.slice(1, 4), ...pre];
        } catch { return; }
    }
    function candidates(): Member[] {
        const self = { name, root, data: data!, folder: req.bundle, version: metadata(req.bundle) ?? [] };
        if (!self.version.length || !['start', 'resume'].includes(req.action) || !settings(req.bundle).combine || req.rows.length > 128) return [self];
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
                const store = row.id.replace('@', '_') + '-' + hash(row.id).slice(0, 12) + '.json';
                const pref = json(join(config, 'plugins/store', store), 4 * 1024 * 1024);
                const key = family.names.store + '/' + peer;
                const loaded = pref[key + '/loaded/' + pid + '/' + process.env.CLAUDE_CODE_SESSION_ID];
                if (!Number.isFinite(req.loadedAt) || !Number.isFinite(loaded?.at) ||
                    loaded.at < req.loadedAt || loaded.at > Date.now()) continue;
                const folder = loaded.folder;
                if (typeof folder !== 'string' || !isAbsolute(folder)) continue;
                const path = relative(base, realpathSync(folder));
                if (path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) continue;
                const version = metadata(folder);
                const flags = settings(folder);
                if (!version || !flags.combine || pref[key] === false) continue;
                if (flags.ask && (!req.interactive || pref[key] !== true)) continue;
                if (pref[key + '/solo-session'] === process.env.CLAUDE_CODE_SESSION_ID) continue;
                members.push({ name: peer, root: base, folder, data: join(config, 'plugins/data', row.id.replace('@', '-')), version });
            } catch { /* An unverifiable peer runs its own election. */ }
        }
        return members.sort((a, b) => newest(a.version, b.version) || (a.name < b.name ? -1 : 1));
    }
    function readClaim(owner: string) {
        const path = pathFor(owner);
        return existsSync(path) ? json(path, 2048) : undefined;
    }
    const record = { pid, birth: birth(pid), holder: name, instance, session: process.env.CLAUDE_CODE_SESSION_ID };
    function pendingRetry(owner: string) {
        if (!req.retry || !req.instance) return false;
        const claim = readClaim(owner);
        return claim?.pid === pid && claim.birth === record.birth && claim.holder === name &&
            claim.instance === instance && claim.pending === true && claim.worker === undefined;
    }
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
        let members = candidates();
        if (req.action === 'resume' && members.length < req.rows.filter(r => r.enabled && r.root).length) {
            // After a clear, each hook prepares the new session independently.
            await sleep(1000);
            members = candidates();
        }
        // The old session can die while a worker is closing its upstream connections.
        // Keep the old claim until both processes have exited.
        const closing = () => members.some(m => {
            const claim = readClaim(m.name);
            return claim && !live(claim.pid, claim.birth) && live(claim.worker, claim.workerBirth);
        });
        const deadline = Date.now() + 12000;
        while (await locked(closing)) {
            if (Date.now() > deadline) throw Error('The previous ' + family.label + ' worker is still closing.');
            await sleep(100);
        }
        const self = members.find(m => m.name === name)!;
        if (members[0] !== self) {
            const until = Date.now() + 1000;
            do {
                if (await locked(() => hasClaim(name) && !pendingRetry(name))) return { members: [] };
                await sleep(80);
            } while (Date.now() < until);
        }
        return locked(() => ({ members: (members[0] === self ? members : [self]).filter(m =>
            (m.name === name || !existsSync(pathFor(m.name, 'solo'))) &&
            (pendingRetry(m.name) || acquire(m.name, { ...record, publisher: m.name, pending: true, ...(layout.workerClaims ? {} : { hosted: true }) }))) }));
    }
    return run();
}

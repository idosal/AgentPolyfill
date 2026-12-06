// The service needs a host inventory before its one opportunity to register tools.
// A fresh request directory binds the reply to this service startup.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { InstalledPlugin } from './plugin-servers.ts';

function privateDirectory(path: string) {
    mkdirSync(path, { mode: 0o700, recursive: true });
    const stat = lstatSync(path);
    if (!stat.isDirectory() || !process.getuid || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error('Events requires a private directory.');
}

export function rendezvous(home: string, session: string, bundle: string) {
    const base = join(home, 'events-start');
    privateDirectory(base);
    const group = createHash('sha256').update(JSON.stringify([process.ppid, session.toLowerCase(), bundle])).digest('hex');
    const dir = join(base, group);
    privateDirectory(dir);
    return dir;
}

export async function requestInventory(dir: string) {
    const request = join(dir, process.pid + '-' + randomUUID());
    privateDirectory(request);
    try {
        for (let i = 0; i < 200; i++) {
            try { return JSON.parse(readFileSync(join(request, 'plugins.json'), 'utf8')) as InstalledPlugin[]; }
            catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
            await delay(25);
        }
        return [];
    } finally {
        rmSync(request, { recursive: true, force: true });
        try { rmdirSync(dir); } catch { /* Another startup can share the directory. */ }
    }
}

export async function replyInventory(dir: string, plugins: InstalledPlugin[]) {
    const snapshot = JSON.stringify(plugins.map(({ name, marketplace, rootPath, enabled, version, source, installed, directSourceId }) =>
        ({ name, marketplace, rootPath, enabled, version, source, installed, directSourceId })));
    for (let i = 0; i < 200; i++) {
        let sent = false;
        for (const item of readdirSync(dir, { withFileTypes: true })) {
            const match = /^(\d+)-[0-9a-f-]{36}$/.exec(item.name);
            if (!match || !item.isDirectory()) continue;
            const request = join(dir, item.name);
            try { process.kill(Number(match[1]), 0); } catch { continue; }
            const tmp = join(request, randomUUID());
            try {
                writeFileSync(tmp, snapshot, { flag: 'wx', mode: 0o600 });
                renameSync(tmp, join(request, 'plugins.json'));
                sent = true;
            } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
        }
        if (sent) return;
        await delay(25);
    }
}

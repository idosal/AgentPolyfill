// Directory mounts are visible only in their original Copilot process. Keep their
// host-reported identity available to the settings command for that process's lifetime.
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Family } from '../../../core/src/bundle/family.ts';
import type { InstalledPlugin } from './plugin-servers.ts';
import type { Member } from './bundle.ts';
import { ownerKey, terminalOpen } from './choice.ts';
import { warn } from './diagnostics.ts';
import { THREAD_ID } from './host.ts';
import { privateDirectory } from './session-inventory.ts';

function liveMounts(dir: string) {
    const live = [];
    for (const file of readdirSync(dir, { withFileTypes: true })) {
        // Older records have only the host PID. New records also distinguish overlapping reloads.
        const match = /^([1-9]\d*)-([0-9a-f-]{36})-([0-9a-f]{64})(?:-([1-9]\d*))?$/i.exec(file.name);
        if (!file.isFile() || !match || !THREAD_ID.test(match[2]!)) continue;
        const path = join(dir, file.name);
        const pid = Number(match[1]);
        try {
            process.kill(pid, 0);
            if (match[4]) process.kill(Number(match[4]), 0);
            live.push({ path, pid, session: match[2]!, key: match[3]! });
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ESRCH') rmSync(path, { force: true });
        }
    }
    return live;
}

export function rememberMount(family: Family, home: string, sessionId: string, copy: Member) {
    if (!copy.origin.startsWith('path:')) return;
    const dir = join(home, family.names.mounts);
    privateDirectory(family, dir);
    liveMounts(dir);
    const path = join(dir, process.ppid + '-' + sessionId + '-' + copy.key + '-' + process.pid);
    const tmp = join(dir, randomUUID());
    try {
        writeFileSync(tmp, JSON.stringify({ sessionId, name: copy.owner, version: copy.plugin.version, rootPath: copy.root,
            enabled: true, marketplace: '' }), { flag: 'wx', mode: 0o600 });
        renameSync(tmp, path);
    } finally { rmSync(tmp, { force: true }); }
    return () => {
        try { rmSync(path, { force: true }); }
        catch { /* A later registration can prune it if the directory becomes writable again. */ }
    };
}

export function mountedCopies(family: Family, home: string): InstalledPlugin[] {
    const dir = join(home, family.names.mounts);
    privateDirectory(family, dir);
    const rows: InstalledPlugin[] = [];
    const unreadable = () => warn(`Copilot could not confirm a live mount record in ${family.names.mounts}, so open the mounted plugin in Copilot to check it.`);
    for (const { path, pid, session, key } of liveMounts(dir)) {
        if (!terminalOpen(home, session, pid)) continue;
        try {
            const row = JSON.parse(readFileSync(path, 'utf8'));
            if (row.sessionId === session && ownerKey(row.name, 'path:' + row.rootPath) === key) {
                rows.push({ name: row.name, version: row.version, rootPath: row.rootPath, marketplace: '', enabled: true });
            } else unreadable();
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') unreadable();
        }
    }
    return rows;
}

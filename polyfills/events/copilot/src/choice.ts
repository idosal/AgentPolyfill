// Choices belong to the installed owner and are shared by its sessions.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lockAction } from './bundle-lock.ts';

export function ownerKey(owner: string, origin: string) {
    return createHash('sha256').update(JSON.stringify([owner, origin])).digest('hex');
}

export function choice(home: string, key: string): 'on' | 'off' | undefined {
    try { return readFileSync(join(home, 'events-choices', key), 'utf8') === 'on' ? 'on' : 'off'; }
    catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : 'off'; }
}

export function saveChoice(home: string, key: string, answer: 'on' | 'off' | 'reset') {
    const dir = join(home, 'events-choices');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, key);
    if (answer === 'reset') return rmSync(file, { force: true });
    const tmp = join(dir, randomUUID());
    try {
        writeFileSync(tmp, answer, { flag: 'wx', mode: 0o600 });
        renameSync(tmp, file);
    } finally { rmSync(tmp, { force: true }); }
}

export function firstUnavailableNotice(home: string, key: string) {
    const dir = join(home, 'events-notices');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { writeFileSync(join(dir, key), '', { flag: 'wx', mode: 0o600 }); return true; }
    catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw e;
    }
}

export function terminalOpen(home: string, id: string, hostPid = process.ppid) {
    try {
        const row = JSON.parse(readFileSync(join(home, 'open-sessions-state.json'), 'utf8'))[id];
        const file = join(home, 'session-state', id, 'inuse.' + hostPid + '.lock');
        const created = statSync(file).birthtimeMs;
        return row?.schemaVersion === 1 && created > 0 && Date.parse(row.openedAt) >= Math.floor(created)
            && readFileSync(file, 'utf8').trim() === String(hostPid);
    } catch { return false; }
}

export async function changeChoice(home: string, key: string, action: () => Promise<void>) {
    const unlock = await lockAction(home, 'owner choices', key);
    if (!unlock) return false;
    try { await action(); return true; }
    finally { await unlock(); }
}

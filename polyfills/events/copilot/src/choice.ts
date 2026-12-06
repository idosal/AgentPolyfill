// Choices belong to the installed owner and are shared by its sessions.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClaimStore } from '../../core/src/bundle/index.ts';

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

export function terminalOpen(home: string, id: string) {
    try {
        const row = JSON.parse(readFileSync(join(home, 'open-sessions-state.json'), 'utf8'))[id];
        const file = join(home, 'session-state', id, 'inuse.' + process.ppid + '.lock');
        const created = statSync(file).birthtimeMs;
        return row?.schemaVersion === 1 && created > 0 && Date.parse(row.openedAt) >= Math.floor(created)
            && readFileSync(file, 'utf8').trim() === String(process.ppid);
    } catch { return false; }
}

export async function changeChoice(home: string, key: string, action: () => Promise<void>) {
    const store = createClaimStore({ directory: join(home, 'events-claims'), session: 'owner choices', holder: key, hostPid: process.pid });
    if (!await store.take(key)) return false;
    try { await action(); return true; }
    finally { await store.release(key); }
}

// An exclusive SQLite transaction is released by the OS when the process exits.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Family } from '../../../core/src/bundle/family.ts';
import { createClaimStore } from '../../../core/src/bundle/index.ts';
import { privateDirectory } from './session-inventory.ts';

export function sharedClaims(family: Family, home: string, session: string, holder: string) {
    try { return createClaimStore({ directory: join(home, family.names.claims), session, hostPid: process.pid, holder, label: family.label }); }
    catch { return undefined; }
}

// Both combined and separate service must exclude a second copy of the same owner,
// even if the shared claims directory changes permissions between two launches.
export function localLock(family: Family, home: string, session: string, key: string) {
    const dir = join(home, family.names.locks);
    privateDirectory(family, dir);
    const name = createHash('sha256').update(JSON.stringify([session, key])).digest('hex');
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const db = new DatabaseSync(join(dir, name));
    try { db.exec('BEGIN EXCLUSIVE'); }
    catch (error) {
        db.close();
        if ((error as { errcode?: number }).errcode === 5) return; // SQLITE_BUSY
        throw error;
    }
    return () => db.close();
}

// Wake and choice locks also coordinate with releases that only use the shared store.
export async function lockAction(family: Family, home: string, session: string, key: string) {
    const unlock = localLock(family, home, session, key);
    if (!unlock) return;
    const shared = sharedClaims(family, home, session, key);
    if (!shared) return unlock;
    let acquired: boolean;
    try { acquired = await shared.take(key); }
    catch { return unlock; }
    if (!acquired) { unlock(); return; }
    return async () => { try { await shared.release(key); } finally { unlock(); } };
}

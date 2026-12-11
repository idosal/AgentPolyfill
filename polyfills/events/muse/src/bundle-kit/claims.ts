import { mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createClaimStore } from '../../../core/src/bundle/index.ts';
import { live } from '../../../core/src/bundle/process.ts';
import { writeAtomic } from './state.ts';
import type { Member } from './types.ts';
import { claimOwners } from './policy.ts';

type View = { directory: string; session: string; self: Member; members: Member[] };

const serviceDir = (member: Member, session: string) => join(member.base, 'bundle-service', session);

// Both modes use the same OS lock. Process exit frees it even after a crash or PID reuse.
async function lockService(member: Member, session: string, holder: string) {
    const { DatabaseSync } = await import('node:sqlite');
    const dir = serviceDir(member, session);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const lock = new DatabaseSync(join(dir, 'lock.sqlite'));
    const file = join(dir, 'holder.json');
    try {
        lock.exec('BEGIN EXCLUSIVE');
        writeAtomic(file, JSON.stringify({ holder, pid: process.pid }));
    } catch (error) {
        lock.close();
        throw error;
    }
    return () => {
        try { unlinkSync(file); }
        finally { lock.close(); }
    };
}

export function bundleClaims(label: string, { directory, session, self, members }: View) {
    let shared: ReturnType<typeof createClaimStore> | undefined;
    try {
        shared = createClaimStore({ directory, session, hostPid: process.pid, holder: self.owner, label });
    } catch {
        // The declaring plugin can still coordinate in its own data directory.
    }
    const local = new Map<string, () => void>();

    async function release(owner: string) {
        try { local.get(owner)?.(); }
        finally {
            local.delete(owner);
            await shared?.release(owner);
        }
    }

    async function acquire() {
        if (!self.permitted) return [];
        let candidates = [self.owner];
        if (shared) {
            try { candidates = await claimOwners(members, self.owner, shared); }
            catch { shared = undefined; }
        }
        for (const member of members) {
            if (!candidates.includes(member.owner)) continue;
            try {
                local.set(member.owner, await lockService(member, session, self.owner));
            } catch {
                // Another server holds this lock, or the owner has no writable state.
                await shared?.release(member.owner);
            }
        }
        return [...local.keys()];
    }

    async function held() {
        const result: Member[] = [];
        for (const member of members) {
            if (!member.permitted || (!shared && member !== self)) continue;
            try {
                const owner = JSON.parse(readFileSync(join(serviceDir(member, session), 'holder.json'), 'utf8'));
                if (owner.holder !== self.owner || !Number.isInteger(owner.pid) || owner.pid <= 0 || !await live({ pid: owner.pid, start: null })) continue;
                if (member !== self) {
                    const claim = await shared?.read(member.owner);
                    if (claim?.holder !== self.owner || claim.pid !== owner.pid) continue;
                }
                result.push(member);
            } catch {
                // No live service for this hook.
            }
        }
        return result;
    }
    return { acquire, held, release };
}

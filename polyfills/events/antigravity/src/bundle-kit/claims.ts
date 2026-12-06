import { createClaimStore, elect } from '../../../core/src/bundle/index.ts';
import { join } from 'node:path';

type Candidate = { owner: string; version: string; permitted: boolean; combine: boolean };
export function sharedClaims(label: string, directory: string, session: string, owner: string, hostPid = process.pid) {
    try { return createClaimStore({ directory, session, holder: owner, hostPid, label }); }
    catch { return undefined; }
}
export async function claimOwners(store: ReturnType<typeof sharedClaims>, owner: string, copies: Candidate[], waitMs = 1000) {
    const self = copies.find(c => c.owner === owner);
    if (!store) return { owners: self?.permitted ? [owner] : [], store };
    let owners: string[] = [];
    if (self?.permitted) {
        const { combined, first } = elect(copies);
        if (first === self) owners = await store.takeMany(combined.map(c => c.owner));
        else if (!self.combine || !await store.wait(owner, waitMs)) owners = await store.takeMany([owner]);
    }
    return { owners, store };
}

export const ownerBase = (base: string, owner: string) => join(base, 'owners', owner);

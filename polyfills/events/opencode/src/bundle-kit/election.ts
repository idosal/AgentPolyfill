import { elect } from '../../../core/src/bundle/election.ts';

export type Candidate = { owner: string; version: string; combine: boolean; allowed: boolean };

export function election(peers: Candidate[], serving: string): string[] {
    const own = peers.find(p => p.owner === serving);
    if (!own?.allowed) return [];
    if (!own.combine) return [serving];
    const { first, combined } = elect(peers.map(({ owner, version, combine, allowed }) => ({ owner, version, combine, permitted: allowed })));
    return first?.owner === serving ? combined.map(p => p.owner) : [];
}

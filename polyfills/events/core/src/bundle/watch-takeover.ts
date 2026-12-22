import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fingerprintOf } from '../events-client.ts';
import { claimant, peekSpool, ProjectState, saveDeliveredPosition, Spool, type SpoolRecord, type Watch } from '../store.ts';
import type { UpstreamConfig } from '../upstream.ts';
import { WakeBudget } from '../wake.ts';
import { moveRecords, privateStore, readState } from './takeover.ts';

type Options = {
    host: 'pi' | 'codex';
    base: string;
    bundled: string;
    origins: Map<string, string>;
    servers: Record<string, UpstreamConfig>;
    allowed: (publisher: string) => boolean;
};

/** More than this waiting is not copied at startup: those watches stay with the package, which still shows it. */
const CARRY_MAX_BYTES = 16 * 1024 * 1024;

// Events the package stored and never showed go with their watches. They are
// copied first, then marked as shown in the package's store, and the watches
// move last, so a run cut short is finished by the next one and shows nothing
// twice. The mark is one position for the whole store: if a watch that stays
// has events waiting too, every watch with events waiting stays. Returns those.
function carryWaiting(from: string, base: string, session: string, watches: Watch[], staying: Set<string>): Set<string> {
    if (watches.every(w => staying.has(w.id))) return staying;
    const { dir, size, delivered, records } = peekSpool(from, session);
    // A batch handed over by a helper that ended before it heard back counts as shown.
    const shown = Math.max(delivered, new WakeBudget({ gapMs: 0, perHour: 0 }, join(dir, 'wakes.json')).handed?.upto ?? 0);
    if (size - shown > CARRY_MAX_BYTES) return new Set(watches.map(w => w.id));
    const waiting = records.filter(r => r.end > shown).map(r => r.rec);
    if (!waiting.length) return staying;
    if (waiting.some(r => staying.has(r.watch ?? ''))) return new Set([...staying, ...waiting.map(r => r.watch ?? '')]);
    const key = (r: SpoolRecord) => [r.watch, r.eventId ?? r.receivedAt + r.text].join('\0');
    const spool = new Spool(base, session);
    const here = new Set(spool.all().map(key));
    const carry = waiting.filter(r => !here.has(key(r)));
    if (carry.length) spool.appendMany(carry.map(({ id: _id, ...r }) => r));
    saveDeliveredPosition(dir, size);
    return staying;
}

// Run before creating the standalone watch manager. Ownership of both files
// is required. A webhook needs its original relay binding and stays there.
export function takeOverWatches(session: string, options: Options) {
    if (!/^[\w-]{1,128}$/.test(session)) return;
    const { base, host, bundled, origins, servers, allowed } = options;
    const folder = host === 'pi' ? 'watches' : 'threads';
    const target = join(base, folder, session);
    const file = (dir: string) => join(dir, 'watches.json');
    const busy = (dir: string) => readState<{ pid: number }>(join(dir, 'owner.json'))?.pid === process.pid && claimant(dir)?.runs === true;
    for (const owner of new Set(origins.values())) {
        if (!/^[a-z0-9_.@-]+$/i.test(owner) || owner === '.' || owner === '..') continue;
        const dir = join(bundled, owner, folder, session);
        if (dir === target || !existsSync(file(dir)) || !allowed(owner) || !privateStore(dir) || busy(dir)) continue;
        const label = host + ' ' + (host === 'pi' ? 'session ' : 'thread ') + session;
        const source = new ProjectState(bundled, label, { dir });
        if (!source.claim(session).owner) continue;
        try {
            const destination = new ProjectState(base, label, { dir: target });
            if (!privateStore(target) || busy(target) || !destination.claim(session).owner) continue;
            try {
                const movable = (watch: Watch) => watch.status !== 'ended' && !watch.webhook && watch.mode !== 'webhook' &&
                    origins.get(watch.server) === owner && Object.hasOwn(servers, watch.server) &&
                    watch.fingerprint === fingerprintOf(servers[watch.server]!);
                source.reload();
                destination.reload();
                const taken = new Set(destination.watches.map(w => w.id));
                const staying = carryWaiting(join(bundled, owner), base, session, source.watches,
                    new Set(source.watches.filter(w => !movable(w) || taken.has(w.id)).map(w => w.id)));
                moveRecords<Watch>(file(dir), file(target), 'watches', watch =>
                    movable(watch) && (taken.has(watch.id) || !staying.has(watch.id)) ? watch : undefined, (a, b) => a.event === b.event && a.mode === b.mode && a.cursor === b.cursor);
            } finally { destination.release(); }
        } finally { source.release(); }
    }
}

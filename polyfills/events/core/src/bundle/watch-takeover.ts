import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fingerprintOf } from '../events-client.ts';
import { ProjectState, type Watch } from '../store.ts';
import type { UpstreamConfig } from '../upstream.ts';
import { moveRecords, privateStore, readState } from './takeover.ts';

type Options = {
    host: 'pi' | 'codex';
    base: string;
    bundled: string;
    origins: Map<string, string>;
    servers: Record<string, UpstreamConfig>;
    allowed: (publisher: string) => boolean;
};

// Run before creating the standalone watch manager. Ownership of both files
// is required. A webhook needs its original relay binding and stays there.
export function takeOverWatches(session: string, options: Options) {
    if (!/^[\w-]{1,128}$/.test(session)) return;
    const { base, host, bundled, origins, servers, allowed } = options;
    const folder = host === 'pi' ? 'watches' : 'threads';
    const target = join(base, folder, session);
    const file = (dir: string) => join(dir, 'watches.json');
    const busy = (dir: string) => readState<{ pid: number }>(join(dir, 'owner.json'))?.pid === process.pid;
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
                moveRecords<Watch>(file(dir), file(target), 'watches', watch => {
                    if (watch.status === 'ended' || watch.webhook || watch.mode === 'webhook' ||
                        origins.get(watch.server) !== owner || !Object.hasOwn(servers, watch.server)) return;
                    if (watch.fingerprint !== fingerprintOf(servers[watch.server]!)) return;
                    return watch;
                }, (a, b) => a.event === b.event && a.mode === b.mode && a.cursor === b.cursor);
            } finally { destination.release(); }
        } finally { source.release(); }
    }
}

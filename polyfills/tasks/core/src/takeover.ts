import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { moveRecords, privateStore, readState } from '../../../events/core/src/bundle/takeover.ts';
import { fingerprintOf } from './connection.ts';
import { claimSessionOwner } from './owner.ts';
import { LOCAL_ID, type TaskRecord } from './store.ts';
import { toolAllowed, type ServerTable } from './upstream.ts';

type Origin = { owner: string; name: string };
type Options = {
    host: 'pi' | 'codex';
    bundled: string;
    origins: Map<string, string>;
    table: ServerTable;
    allowed: (owner: string) => boolean;
};

// Called with the standalone session claim held, before the first runner starts.
// Never start the tool again. Only adopt records which can still be polled
// under the exact publisher and server name confirmed by the host.
export function takeOverTasks(options: Options, session: string, destination: string) {
    const { host, bundled, origins, table, allowed } = options;
    if (!/^[\w-]{1,128}$/.test(session) || !origins.size || !privateStore(destination)) return;
    const combined = join(bundled, 'combined', 'threads', session);
    const groups = new Set(['combined', ...origins.values()]);
    const index = join(combined, 'routing', 'publishers.json');
    const fallback = /^group-[a-f0-9]{64}$/;
    if (host === 'codex' && existsSync(index) && privateStore(join(combined, 'routing'))) {
        // Discover interrupted elections here. Read the live routing table again
        // under its claim before interpreting any handle.
        const snapshot = readState<{ groups: Record<string, unknown> }>(index);
        for (const key of Object.keys(snapshot?.groups ?? {})) if (fallback.test(key)) groups.add(key);
    }
    for (const group of groups) {
        if (!/^[a-z0-9_.@-]+$/i.test(group) || group === '.' || group === '..') continue;
        const dir = join(bundled, group, 'threads', session);
        const file = join(dir, 'tasks.json');
        if (!existsSync(file) || !privateStore(dir) || dir === destination) continue;
        const routing = host === 'pi' ? join(dir, 'publishers') : join(combined, 'routing');
        const indexed = host === 'pi' || group === 'combined' || fallback.test(group);
        const lock = indexed && privateStore(routing) ? claimSessionOwner(routing, { storeBase: bundled }) : undefined;
        if (indexed && !lock) continue;
        try {
            if (indexed && existsSync(join(routing, 'transfer.json'))) continue;
            const release = claimSessionOwner(dir, { storeBase: bundled });
            if (!release) continue;
            try {
                const pi = host === 'pi' && readState<{ sources: Record<string, string> }>(join(routing, 'scope.json'));
                const codex = host === 'codex' && indexed && readState<{ groups: Record<string, { sources: Record<string, Origin>; members: string[] }> }>(index);
                moveRecords<TaskRecord>(file, join(destination, 'tasks.json'), 'tasks', task => {
                    if (!LOCAL_ID.test(task.id) || (!task.announce && task.outcome !== 'open')) return;
                    const source = pi && pi.sources[task.server];
                    const [owner, name] = source ? JSON.parse(source) : [];
                    const origin = host === 'pi' ? { owner, name } : codex ? codex.groups[group]?.sources[task.server] :
                        !indexed ? { owner: group, name: task.server } : undefined;
                    if (!origin || !origins.has(origin.name) || origins.get(origin.name) !== origin.owner || !allowed(origin.owner)) return;
                    if (codex && !codex.groups[group]?.members.includes(origin.owner)) return;
                    const config = table.servers[origin.name];
                    if (!config || !toolAllowed(config, task.tool) || fingerprintOf(config) !== task.fingerprint) return;
                    return { ...task, server: origin.name };
                }, (a, b) => a.taskId === b.taskId && a.tool === b.tool);
            } finally { release(); }
        } finally { lock?.(); }
    }
}

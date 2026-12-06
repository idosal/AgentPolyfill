// A Pi session can outlive an installation or a preference. Keep handles bound to
// the declaring installation even if another plugin later registers the same server.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { claimSessionOwner } from '../../core/src/owner.ts';
import { KEEP_FINISHED_MS, type TaskRecord } from '../../core/src/store.ts';

type Sources = Record<string, string>;
type Parked = { origin: string; task: TaskRecord };
type Scope = { sources: Sources; parked: Parked[] };
type Data = { tasks: TaskRecord[]; wakes?: number[] };
type Transfer = { scope: Scope; data: Data };

function read<T>(file: string): T | undefined {
    try { return JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

function write(file: string, value: unknown) {
    const tmp = file + '.' + randomUUID();
    writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, file);
}

/** Reconcile before the core starts its poller. Another window waits for the current view to close. */
export function claimStore(base: string, session: string, sources: Sources) {
    const dir = join(base, 'threads', session);
    const routing = join(dir, 'publishers');
    mkdirSync(routing, { recursive: true, mode: 0o700 });
    const release = claimSessionOwner(routing, { storeBase: base });
    if (!release) return;
    try {
        const scopeFile = join(routing, 'scope.json'), journal = join(routing, 'transfer.json');
        const file = join(dir, 'tasks.json');
        const publish = (transfer: Transfer) => {
            write(file, transfer.data);
            write(scopeFile, transfer.scope);
            unlinkSync(journal);
        };
        const pending = read<Transfer>(journal);
        if (pending) publish(pending);
        const prior = read<Scope>(scopeFile);
        if (!prior || !isDeepStrictEqual(prior.sources, sources)) {
            const data = read<Data>(file) ?? { tasks: [] };
            const records = [...prior?.parked ?? []];
            for (const task of data.tasks) {
                const origin = prior?.sources[task.server];
                if (typeof origin !== 'string') throw Error('Tasks could not identify the plugin that started a saved task.');
                records.push({ origin, task });
            }
            const labels = new Map(Object.entries(sources).map(([label, origin]) => [origin, label]));
            const active: TaskRecord[] = [], parked: Parked[] = [];
            const counts = new Map<string, number>();
            for (const { origin, task } of records) {
                if (labels.has(origin)) counts.set(task.id, (counts.get(task.id) ?? 0) + 1);
            }
            for (const record of records) {
                const { task, origin } = record;
                const label = labels.get(origin);
                if (label && counts.get(task.id) === 1) active.push({ ...task, server: label });
                else if (task.outcome === 'open' || Date.now() - Date.parse(task.checkedAt ?? task.startedAt) < KEEP_FINISHED_MS) parked.push(record);
            }
            const transfer = { scope: { sources, parked }, data: { ...data, tasks: active } };
            // A successor can replay both files if Pi exits between the two renames.
            write(journal, transfer);
            publish(transfer);
        }
        return release;
    } catch (error) { release(); throw error; }
}

// A thread normally has one combined store. Codex can also run independent groups
// in the same thread, for example while a publisher is answering its first question.
// When the groups rejoin, move their records under the original handles before polling.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { claimSessionOwner } from '../../core/src/owner.ts';
import { KEEP_FINISHED_MS, type TaskRecord } from '../../core/src/store.ts';

type Origin = { owner: string; name: string; policy?: string };
type Sources = Record<string, Origin>;
type Tasks = { tasks: TaskRecord[]; wakes: number[] };
type Stored = { origin: Origin; task: TaskRecord };
type Group = { members: string[]; sources: Sources };
type Index = { groups: Record<string, Group>; parked: Stored[] };
type Transfer = { stores: Record<string, Tasks>; index: Index };

export const fallbackGroup = (ids: string[]) => 'group-' + createHash('sha256').update(JSON.stringify([...ids].sort())).digest('hex');

function directory(parent: string, part: string) {
    const path = join(parent, part);
    try { mkdirSync(path, { mode: 0o700 }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    const stat = lstatSync(path);
    if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) throw Error('Tasks needs private state directories.');
    return path;
}

function read<T>(path: string, fallback: T): T {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return fallback;
    if (!stat.isFile() || stat.nlink !== 1) throw Error('Tasks needs a regular state file.');
    return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function write(path: string, value: unknown) {
    const tmp = path + '.' + randomUUID();
    writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
}

export function storeBase(home: string, group: string, thread: string) {
    const base = directory(directory(home, 'bundled-tasks'), group);
    directory(directory(base, 'threads'), thread);
    return base;
}

/** Cheap, read-only check. The regular claim and transfer still determine ownership. */
export function hasPendingTasks(home: string, thread: string, members: string[], combine: boolean): boolean {
    const location = (key: string) => join(home, 'bundled-tasks', key, 'threads', thread);
    const live = (t: TaskRecord) => t.outcome === 'open' || !!t.announce;
    const pending = (key: string) => read<Tasks>(join(location(key), 'tasks.json'), { tasks: [], wakes: [] }).tasks.some(live);
    if (!combine) return members.some(pending);
    const routing = join(location('combined'), 'routing');
    if (lstatSync(join(routing, 'transfer.json'), { throwIfNoEntry: false })) return true;
    const index = read<Index>(join(routing, 'publishers.json'), { groups: {}, parked: [] });
    return index.parked.some(row => members.includes(row.origin.owner) && live(row.task)) ||
        Object.entries(index.groups).some(([key, group]) =>
            (key === 'combined' || /^group-[a-f0-9]{64}$/.test(key)) && group.members.some(id => members.includes(id)) && pending(key));
}

export async function prepareGroup(home: string, thread: string, group: string, members: string[], sources: Sources,
    accept?: (label: string, task: TaskRecord) => boolean) {
    const base = storeBase(home, group, thread);
    const shared = storeBase(home, 'combined', thread);
    const routing = directory(join(shared, 'threads', thread), 'routing');
    const indexFile = join(routing, 'publishers.json');
    const journal = join(routing, 'transfer.json');
    const storeFile = (key: string) => {
        if (key !== 'combined' && !/^group-[a-f0-9]{64}$/.test(key)) throw Error('Unknown Tasks group.');
        return join(storeBase(home, key, thread), 'threads', thread, 'tasks.json');
    };
    function publish(transfer: Transfer) {
        for (const [key, tasks] of Object.entries(transfer.stores)) write(storeFile(key), tasks);
        write(indexFile, transfer.index);
        unlinkSync(journal);
    }
    // Disjoint new groups can both inherit part of one previous group.
    // Serialize only the transfer. Each live poller already has its publishers' claims.
    const deadline = performance.now() + 5000;
    let release;
    while (!(release = claimSessionOwner(routing, { storeBase: shared }))) {
        if (performance.now() >= deadline) throw Error('Tasks could not open the session store.');
        await delay(25);
    }
    try {
        const pending = read<Transfer | undefined>(journal, undefined);
        if (pending) publish(pending);
        const index = read<Index>(indexFile, { groups: {}, parked: [] });
        const current = { members: [...members].sort(), sources };
        const overlap = Object.entries(index.groups).filter(([key, old]) => key === group || old.members.some(id => members.includes(id)));
        if (overlap.length === 1 && isDeepStrictEqual(index.groups[group], current)) return base;

        const target: Tasks = { tasks: [], wakes: [] };
        const stores: Record<string, Tasks> = {};
        const cutoff = Date.now() - KEEP_FINISHED_MS;
        const incoming = index.parked.filter(({ task }) => task.outcome === 'open' || Date.parse(task.checkedAt ?? task.startedAt) > cutoff);
        index.parked = [];
        for (const [key, old] of overlap) {
            const data = read<Tasks>(storeFile(key), { tasks: [], wakes: [] });
            const remaining: TaskRecord[] = [];
            for (const task of data.tasks) {
                const origin = old.sources[task.server];
                if (!origin) throw Error('Tasks could not verify the publisher of a saved handle.');
                if (key === group || members.includes(origin.owner)) incoming.push({ origin, task });
                else remaining.push(task);
            }
            target.wakes.push(...(data.wakes ?? []));
            if (key !== group) {
                stores[key] = { tasks: remaining, wakes: data.wakes ?? [] };
                old.members = old.members.filter(id => !members.includes(id));
            }
        }
        const presented = new Map(Object.entries(sources).map(([label, source]) => [JSON.stringify([source.owner, source.name]), label]));
        const counts = new Map<string, number>();
        for (const { origin, task } of incoming) {
            if (presented.has(JSON.stringify([origin.owner, origin.name]))) counts.set(task.id, (counts.get(task.id) ?? 0) + 1);
        }
        for (const stored of incoming) {
            const label = presented.get(JSON.stringify([stored.origin.owner, stored.origin.name]));
            // Two independently issued equal handles cannot safely identify either task in the union.
            if (!label || counts.get(stored.task.id)! > 1 || (accept && !accept(label, stored.task))) {
                index.parked.push(stored);
                continue;
            }
            target.tasks.push({ ...stored.task, server: label });
        }
        target.wakes = [...new Set(target.wakes)];
        stores[group] = target;
        index.groups[group] = current;
        const transfer = { stores, index };
        // A crash between two renames replays the same files before either group serves again.
        write(journal, transfer);
        publish(transfer);
        return base;
    } finally { release(); }
}

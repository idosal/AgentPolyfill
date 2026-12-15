// Upgrade only while both stores are exclusively held. Write the new owner
// first. An interrupted move can replay using the original handle and creation
// identity. A collision with another record always stays at its source.
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function privateStore(folder: string) {
    const entry = lstatSync(folder, { throwIfNoEntry: false });
    return entry?.isDirectory() && (!process.getuid || (entry.uid === process.getuid() && !(entry.mode & 0o077))) &&
        realpathSync(folder) === resolve(folder);
}

export function readState<T>(file: string): T | undefined {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077)))
        throw Error('Expected private session state.');
    return JSON.parse(readFileSync(file, 'utf8'));
}

function save(file: string, data: unknown) {
    const tmp = file + '.' + randomUUID();
    writeFileSync(tmp, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 });
    try { renameSync(tmp, file); }
    catch (error) { try { unlinkSync(tmp); } catch {} throw error; }
}

export function moveRecords<T extends { id: string; server: string; fingerprint?: string; createdAt: string }>(
    from: string, to: string, key: 'tasks' | 'watches', select: (record: T) => T | undefined,
    same: (a: T, b: T) => boolean,
) {
    type Data = { tasks?: T[]; watches?: T[]; wakes?: number[]; version?: number };
    const source = readState<Data>(from);
    const prior = readState<Data>(to);
    if (prior === null) return;
    const target = prior ?? (key === 'tasks' ? { tasks: [] } : { version: 1, watches: [] });
    const records = source?.[key], existing = target[key];
    if (!source || !Array.isArray(records) || !Array.isArray(existing)) return;
    const ids = new Map(existing.map(r => [r.id, r]));
    const remaining = records.filter(record => {
        const next = select(record);
        if (!next) return true;
        const old = ids.get(record.id);
        if (old) return !(old.server === next.server && old.fingerprint === next.fingerprint &&
            old.createdAt === next.createdAt && same(old, next));
        existing.push(next);
        ids.set(next.id, next);
        return false;
    });
    if (remaining.length === records.length) return;
    if (key === 'tasks') target.wakes = [...new Set([...(target.wakes ?? []), ...(source.wakes ?? [])])].sort((a, b) => a - b);
    save(to, target);
    save(from, { ...source, [key]: remaining });
}

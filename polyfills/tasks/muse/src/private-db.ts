import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

// Standalone connectors without a Muse prompt hook do not need SQLite.
export function privateDatabase(base: string, filename: string): DatabaseSync {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
    mkdirSync(base, { recursive: true, mode: 0o700 });
    const dir = lstatSync(base);
    if (!dir.isDirectory() || (process.getuid && (dir.uid !== process.getuid() || (dir.mode & 0o077))))
        throw Error('Tasks needs a private data folder.');
    const file = join(base, filename);
    const fd = openSync(file, constants.O_CREAT | constants.O_RDWR | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077))))
            throw Error('Tasks needs a private handle store.');
    } finally { closeSync(fd); }
    return new DatabaseSync(file);
}

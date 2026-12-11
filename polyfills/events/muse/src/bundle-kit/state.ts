import { randomUUID } from 'node:crypto';
import { chmodSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export function writeAtomic(file: string, data: string) {
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
        writeFileSync(tmp, data, { mode: 0o600, flag: 'wx', flush: true });
        chmodSync(tmp, 0o600);
        renameSync(tmp, file);
    } finally {
        rmSync(tmp, { force: true });
    }
}

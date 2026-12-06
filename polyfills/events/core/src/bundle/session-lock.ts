import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { live, processStart } from './process.ts';

const markerPattern = /^(\d+)\.(unknown|[a-f0-9]{64})\.[a-f0-9-]{36}$/;
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

async function abandoned(marker: string) {
    const match = markerPattern.exec(marker);
    return !!match && !await live({ pid: Number(match[1]), start: match[2] === 'unknown' ? null : match[2]! });
}

// Only the observed generation's marker can be unlinked. A successor's directory is nonempty.
function remove(dir: string, marker: string) {
    try { unlinkSync(join(dir, marker)); }
    catch (error) { if (code(error) !== 'ENOENT') throw error; }
    try { rmdirSync(dir); }
    catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(code(error) ?? '')) throw error; }
}

export async function sweepStages(dir: string) {
    for (const entry of readdirSync(dir)) {
        if (entry.startsWith('stage-') && await abandoned(entry.slice(6))) remove(join(dir, entry), entry.slice(6));
    }
}

export async function withWriter<T>(dir: string, change: (markerFile: string) => Promise<T>): Promise<T> {
    const marker = process.pid + '.' + (await processStart(process.pid) ?? 'unknown') + '.' + randomUUID();
    const stage = join(dir, 'stage-' + marker);
    const lock = join(dir, 'writer');
    mkdirSync(stage, { mode: 0o700 });
    let owned = stage;
    try {
        writeFileSync(join(stage, marker), '', { mode: 0o600, flag: 'wx' });
        const deadline = performance.now() + 3000;
        for (;;) {
            try {
                renameSync(stage, lock);
                owned = lock;
                break;
            } catch (error) {
                if (code(error) !== 'EEXIST' && code(error) !== 'ENOTEMPTY') throw error;
            }
            let markers: string[];
            try { markers = readdirSync(lock); }
            catch (error) { if (code(error) !== 'ENOENT') throw error; markers = []; }
            if (markers.length === 1 && await abandoned(markers[0]!)) remove(lock, markers[0]!);
            if (performance.now() >= deadline) throw Error('Timed out waiting for the session claim writer.');
            await delay(8);
        }
        return await change(join(lock, marker));
    } finally { remove(owned, marker); }
}

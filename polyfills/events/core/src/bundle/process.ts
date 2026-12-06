import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

export type Identity = { pid: number; start: string | null };
const run = promisify(execFile);

async function startTime(pid: number): Promise<string | null> {
    let value: string;
    try {
        if (process.platform === 'linux') {
            const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
            const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
            if (!ticks) return null;
            value = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + '/' + ticks;
        } else {
            value = (await run('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
                env: { LC_ALL: 'C', TZ: 'UTC' }, timeout: 500, maxBuffer: 4096
            })).stdout.trim();
        }
    } catch { return null; }
    return value ? createHash('sha256').update(value).digest('hex') : null;
}

let selfStart: Promise<string | null> | undefined;
export function processStart(pid: number): Promise<string | null> {
    if (pid === process.pid) return selfStart ??= startTime(pid);
    return startTime(pid);
}

export async function live({ pid, start }: Identity): Promise<boolean> {
    try { process.kill(pid, 0); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
        if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    }
    const current = start && await processStart(pid);
    return !current || current === start;
}

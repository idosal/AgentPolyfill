import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

export type Identity = { pid: number; start: string | null };
const run = promisify(execFile);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const ps = (pid: number) => ['-p', String(pid), '-o', 'lstart='];
const PS_OPTIONS = { env: { LC_ALL: 'C', TZ: 'UTC' }, timeout: 500, maxBuffer: 4096 };

/** On Linux: the boot and the clock ticks into it at which the process began. */
function linuxStart(pid: number): { boot: string; ticks: string } | null {
    const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
    const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    return ticks ? { boot: readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), ticks } : null;
}

async function startTime(pid: number): Promise<string | null> {
    let value: string;
    try {
        if (process.platform === 'linux') {
            const start = linuxStart(pid);
            if (!start) return null;
            value = start.boot + '/' + start.ticks;
        } else {
            value = (await run('/bin/ps', ps(pid), PS_OPTIONS)).stdout.trim();
        }
    } catch { return null; }
    return value ? digest(value) : null;
}

let selfStart: Promise<string | null> | undefined;
export function processStart(pid: number): Promise<string | null> {
    if (pid === process.pid) return selfStart ??= startTime(pid);
    return startTime(pid);
}

/**
 * When a process began, asked without waiting: `start` as `processStart` gives it (null on
 * Windows), and `at` on the wall clock in milliseconds, exact to about a second. Null where the
 * system does not say.
 */
export function processBegan(pid: number): { start: string | null; at: number } | null {
    try {
        if (process.platform === 'linux') {
            const start = linuxStart(pid);
            const boot = Number(/^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'))?.[1]);
            // The kernel counts these ticks a hundred to the second, whatever its own rate.
            return start && boot ? { start: digest(start.boot + '/' + start.ticks), at: boot * 1000 + Number(start.ticks) * 10 } : null;
        }
        const options = { encoding: 'utf8' as const, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], windowsHide: true };
        if (process.platform === 'win32') {
            const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
            const text = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id ' + pid + ").StartTime.ToUniversalTime().ToString('o')"], { ...options, timeout: 5000 });
            const at = Date.parse(text.trim());
            return Number.isFinite(at) ? { start: null, at } : null;
        }
        // "Mon Dec 21 09:15:02 2026", in UTC.
        const value = execFileSync('/bin/ps', ps(pid), { ...PS_OPTIONS, ...options }).trim();
        const [, month, day, clock, year] = value.split(/\s+/);
        const at = Date.parse(`${day} ${month} ${year} ${clock} GMT`);
        return Number.isFinite(at) ? { start: digest(value), at } : null;
    } catch { return null; }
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

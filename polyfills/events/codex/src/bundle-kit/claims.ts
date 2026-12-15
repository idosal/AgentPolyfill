// A nonempty directory can be renamed into a vacant path but cannot replace
// another nonempty directory. Its unique marker also makes stale removal safe
// if a second process has already removed and replaced the directory.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Family } from '../../../core/src/bundle/family.ts';
import { stateDirectories } from './state.ts';

export const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const markerPattern = /^(\d+)\.(unknown|[a-f\d]{20})\.[a-f\d-]{36}$/;
const claimPattern = /^[a-f\d-]{36}\.[a-f\d]{64}$/;
const code = (e: unknown) => (e as NodeJS.ErrnoException).code;
const run = promisify(execFile);

async function processStamp(pid: number): Promise<string> {
    const options = { timeout: 1500, maxBuffer: 4096, windowsHide: true };
    let start: string;
    try {
        if (process.platform === 'linux') {
            const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
            const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
            if (!ticks) return 'unknown';
            start = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() + '/' + ticks;
        } else if (process.platform === 'darwin') {
            start = (await run('/bin/ps', ['-p', String(pid), '-o', 'lstart='],
                { ...options, env: { LC_ALL: 'C', TZ: 'UTC' } })).stdout.trim();
        } else if (process.platform === 'win32' && process.env.SystemRoot) {
            const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
            start = (await run(shell, ['-NoProfile', '-NonInteractive', '-Command',
                '(Get-Process -Id ' + pid + ').StartTime.ToUniversalTime().Ticks'], options)).stdout.trim();
        } else return 'unknown';
        return start ? createHash('sha256').update(start).digest('hex').slice(0, 20) : 'unknown';
    } catch { return 'unknown'; }
}

async function dead(match: RegExpExecArray, stamps: Map<number, Promise<string>>): Promise<boolean> {
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid < 1) return false;
    try { process.kill(pid, 0); }
    catch (e) { return code(e) === 'ESRCH'; }
    if (match[2] === 'unknown') return false;
    let lookup = stamps.get(pid);
    if (lookup) {
        const cached = await lookup;
        if (cached === match[2] || cached === 'unknown') return false;
    }
    // A PID may have changed hands since this sweep visited another claim.
    // Check after reading this marker before removing it.
    lookup = processStamp(pid);
    stamps.set(pid, lookup);
    const current = await lookup;
    return current !== 'unknown' && current !== match[2];
}

function remove(dir: string, marker?: string) {
    if (marker) {
        try { unlinkSync(join(dir, marker)); } catch (e) { if (code(e) !== 'ENOENT') throw e; }
    }
    try { rmdirSync(dir); }
    catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(code(e) ?? '')) throw e; }
}

// Only this marker can be removed. A newer holder has a different filename.
async function vacant(dir: string, stamps = new Map<number, Promise<string>>()): Promise<boolean> {
    let entries: string[];
    try { entries = readdirSync(dir); }
    catch (e) { if (code(e) === 'ENOENT') return true; throw e; }
    if (entries.length === 0) { remove(dir); return true; }
    const marker = entries[0]!;
    const match = markerPattern.exec(marker);
    if (entries.length !== 1 || !match || !await dead(match, stamps)) return false;
    remove(dir, marker);
    return true;
}

function claimsDirectory(family: Family, home: string, create = false): string {
    const root = join(home, family.names.claims);
    if (create) mkdirSync(home, { recursive: true, mode: 0o700 });
    for (const dir of stateDirectories(root, family.names.claims)) {
        if (create) {
            try { mkdirSync(dir, { mode: 0o700 }); }
            catch (error) { if (code(error) !== 'EEXIST') throw error; }
        }
        const info = lstatSync(dir);
        if (!info.isDirectory() || (dir === root && process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0))) {
            throw Error(family.label + ' needs a private claim directory.');
        }
    }
    return root;
}

// Startup cleanup never creates a directory or follows a link.
export async function sweepClaims(family: Family, home: string) {
    let root: string;
    try { root = claimsDirectory(family, home); }
    catch { return; }
    const stamps = new Map<number, Promise<string>>();
    for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = join(root, entry.name);
        const stage = entry.name.startsWith('stage-') && markerPattern.exec(entry.name.slice(6));
        if (claimPattern.test(entry.name) || (stage && await dead(stage, stamps))) await vacant(dir, stamps);
    }
}

export class ServiceClaims {
    private readonly family: Family;
    private readonly home: string;
    readonly root: string;
    readonly copy: string;
    private owned = new Map<string, string>();
    private readonly stamp: Promise<string>;

    constructor(family: Family, home: string, copy: string) {
        this.family = family;
        this.home = home;
        this.copy = copy;
        this.root = claimsDirectory(family, home, true);
        this.stamp = processStamp(process.pid);
        // Claims outlive worker and upstream shutdown. A hard kill leaves a
        // dead PID, which any subsequent contender or startup can reclaim.
        process.once('exit', () => {
            for (const [dir, marker] of this.owned) {
                try { remove(dir, marker); } catch { /* Reaped after exit. */ }
            }
        });
    }

    private path(thread: string, owner: string): string {
        const key = thread + '.' + createHash('sha256').update(owner).digest('hex');
        return join(this.root, key);
    }

    elsewhere(thread: string, owner: string) {
        const dir = this.path(thread, owner);
        let where = `another ${this.family.label} copy`;
        try {
            const [marker] = readdirSync(dir);
            if (marker && markerPattern.test(marker)) {
                const { copy } = JSON.parse(readFileSync(join(dir, marker), 'utf8'));
                if (typeof copy === 'string') where = copy.split('@')[0] + '-' + this.family.key;
            }
        } catch { /* The holder may have exited. */ }
        return { isError: true, text: owner.split('@')[0] + ' is already served in this session. Use ' + where + '.' };
    }

    private async take(thread: string, owner: string, stamps: Map<number, Promise<string>>): Promise<boolean> {
        const dir = this.path(thread, owner);
        if (this.owned.has(dir)) return true;
        if (!await vacant(dir, stamps)) return this.owned.has(dir);
        const marker = process.pid + '.' + await this.stamp + '.' + randomUUID();
        const stage = join(this.root, 'stage-' + marker);
        mkdirSync(stage, { mode: 0o700 });
        try {
            writeFileSync(join(stage, marker), JSON.stringify({ thread, owner, copy: this.copy, pid: process.pid }), { mode: 0o600, flag: 'wx' });
            try { renameSync(stage, dir); }
            catch (e) {
                if (['ENOTEMPTY', 'EEXIST'].includes(code(e) ?? '') || (code(e) === 'EPERM' && !await vacant(dir, stamps))) return this.owned.has(dir);
                throw e;
            }
            this.owned.set(dir, marker);
            return true;
        } finally { remove(stage, marker); }
    }

    // A launch marker affects tool visibility only. A call still has to acquire
    // its own thread claims. Never hide a backup on a host that cannot refresh it.
    watchGroup(members: string[], refreshable: () => Promise<boolean>) {
        if (members.length < 2 || process.ppid <= 1) return;
        try {
            // Avoid an extra CLI call for installations without this opt-in.
            if (!readFileSync(join(this.home, 'config.toml'), 'utf8').includes('mcp_tool_list_changed')) return;
        } catch { return; }
        const launch = '00000000-0000-0000-0000-000000000000';
        const key = JSON.stringify(['catalog', process.ppid, ...members]);
        if (members[0] === this.copy) {
            void this.take(launch, key, new Map()).catch(() => {});
            return;
        }
        const dir = this.path(launch, key);
        return (show: (visible: boolean) => void) => {
            let stopped = false;
            let timer: NodeJS.Timeout | undefined;
            const until = performance.now() + 5000;
            const check = (hidden: boolean) => {
                if (stopped) return;
                let live = false;
                try {
                    const [marker] = readdirSync(dir);
                    const match = marker && markerPattern.exec(marker);
                    if (match && !this.owned.size) {
                        process.kill(Number(match[1]), 0);
                        live = true;
                    }
                } catch { /* absent or exited */ }
                if (live !== hidden) show(!live);
                // Stop watching once the leader has gone or the grace period for
                // a concurrent start has elapsed. No CLI polling on the idle path.
                if (live || (!hidden && performance.now() < until))
                    timer = setTimeout(() => check(live), live ? 1500 : 200).unref();
            };
            void refreshable().then(enabled => { if (enabled) check(false); }).catch(() => {});
            return () => { stopped = true; clearTimeout(timer); };
        };
    }

    async acquire(thread: string, owners: string[], follower: boolean): Promise<Set<string>> {
        if (!THREAD_ID.test(thread)) throw Error(this.family.label + ' needs a Codex thread ID.');
        const stamps = new Map([[process.pid, this.stamp]]);
        if (follower) {
            const dir = this.path(thread, this.copy);
            const deadline = performance.now() + 250;
            while (!this.owned.has(dir) && performance.now() < deadline) {
                if (!await vacant(dir, stamps)) return this.owned.has(dir) ? new Set([this.copy]) : new Set();
                await delay(Math.min(25, Math.max(0, deadline - performance.now())));
            }
        }
        const held = new Set<string>();
        await Promise.all(owners.map(async owner => {
            if (await this.take(thread, owner, stamps)) held.add(owner);
        }));
        return held;
    }
}

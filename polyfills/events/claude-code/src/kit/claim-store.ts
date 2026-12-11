import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { Family } from '../../mod/hooks/kit/policy.js';

export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function json(path: string, limit: number) {
    if (!lstatSync(path).isFile()) throw Error('Expected a regular file.');
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const { size } = fstatSync(fd);
        if (size > limit) throw Error('File is too large.');
        const buf = Buffer.alloc(size + 1);
        let n = 0;
        while (n < buf.length) {
            const count = readSync(fd, buf, n, buf.length - n, null);
            if (!count) break;
            n += count;
        }
        if (n !== size) throw Error('File changed while reading.');
        return JSON.parse(buf.toString('utf8', 0, n));
    } finally { closeSync(fd); }
}
// A start time distinguishes a live process from a later user of the same PID.
const births = new Map<number, string | undefined>();
export function birth(id: number): string | undefined {
    if (births.has(id)) return births.get(id);
    let value: string | undefined;
    try {
        if (process.platform === 'linux') {
            const proc = readFileSync('/proc/' + id + '/stat', 'utf8');
            value = proc.slice(proc.lastIndexOf(')') + 2).split(' ')[19];
        } else if (process.platform === 'win32') {
            const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
            value = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id ' + id + ').StartTime.ToUniversalTime().Ticks'],
                { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 }).trim();
        } else {
            value = execFileSync('/bin/ps', ['-p', String(id), '-o', 'lstart='], {
                encoding: 'utf8', env: { LC_ALL: 'C', TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'ignore'], timeout: 500
            }).trim();
        }
    } catch { /* When start times are unavailable a live PID retains its claim. */ }
    const fingerprint = value ? hash(value).slice(0, 20) : undefined;
    births.set(id, fingerprint);
    return fingerprint;
}
export function live(id: number, expected?: string) {
    if (!Number.isSafeInteger(id) || id < 1) return false;
    try { process.kill(id, 0); }
    catch (e) { return (e as NodeJS.ErrnoException).code !== 'ESRCH'; }
    const current = expected && birth(id);
    return !current || current === expected;
}
export function remove(path: string) {
    try { unlinkSync(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}

export function createClaimStore(family: Family) {
    const pid = Number(process.env.CLAUDE_PID || process.ppid);
    const session = process.env.CLAUDE_CODE_SESSION_ID;
    if (!session || !Number.isSafeInteger(pid) || pid < 1) throw Error('Missing Claude session identity.');
    const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    const dir = join(config, family.names.claims!);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) throw Error(family.label + ' needs a private claims directory.');
    const key = hash(session);
    const pathFor = (owner: string, kind = 'claim') => join(dir, key + '.' + hash(owner) + '.' + kind + '.json');

    // Numbered tickets serialize stale replacement, release and group acquisition.
    // Each competing command publishes one unique ticket. Only its process can change it.
    async function locked<T>(fn: () => T) {
        const ticket = 'ticket-' + process.pid + '-' + (birth(process.pid) ?? '') + '-' + randomUUID();
        const file = join(dir, ticket);
        const deadline = Date.now() + 3000;
        function tickets() {
            return readdirSync(dir).filter(n => n.startsWith('ticket-')).flatMap(n => {
                const path = join(dir, n);
                const [, pid, start] = n.split('-');
                if (!live(Number(pid), start)) { remove(path); return []; }
                try { return [{ n, order: Number(readFileSync(path, 'utf8')) || 0 }]; }
                catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
            });
        }
        writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
        try {
            const order = 1 + Math.max(0, ...tickets().map(t => t.order));
            // A single write publishes the ticket. An empty ticket is still choosing.
            writeFileSync(file, String(order));
            while (tickets().some(t => t.n !== ticket && (t.order < order || (t.order === order && t.n < ticket)))) {
                if (Date.now() > deadline) throw Error(family.label + ' claim operation timed out.');
                await sleep(8);
            }
            for (const stage of readdirSync(dir).filter(n => n.startsWith('stage-'))) remove(join(dir, stage));
            for (const entry of readdirSync(dir).filter(n => n.endsWith('.json'))) {
                const path = join(dir, entry);
                let record;
                try { record = json(path, 2048); } catch { continue; }
                if (!live(record?.pid, record?.birth) && !live(record?.worker, record?.workerBirth)) remove(path);
            }
            return fn();
        } finally { remove(file); }
    }

    // Called inside the ticket lock. link publishes a complete record only if the name is free.
    function publish(path: string, record: object, replace = false) {
        const stage = join(dir, 'stage-' + randomUUID());
        writeFileSync(stage, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
        try {
            if (replace) renameSync(stage, path);
            else linkSync(stage, path);
            return true;
        } catch (e) {
            if (!replace && (e as NodeJS.ErrnoException).code === 'EEXIST') return false;
            throw e;
        } finally { remove(stage); }
    }

    // Only an allocation awaiting its first worker can expire while its host is alive.
    // Older direct workers use their own PID and have no separate worker field.
    function hasClaim(owner: string) {
        const path = pathFor(owner);
        if (!existsSync(path)) return false;
        const claim = json(path, 2048);
        return claim.hosted === true || claim.worker !== undefined || (claim.pending !== true && claim.pid !== pid) ||
            Date.now() - lstatSync(path).mtimeMs < 10_000;
    }

    function acquire(owner: string, record: object) {
        const path = pathFor(owner);
        return !hasClaim(owner) && publish(path, record, existsSync(path));
    }

    function attach(owner: string, holder: string, instance: string) {
        return locked(() => {
            const path = pathFor(owner);
            const claim = json(path, 2048);
            if (claim.pid !== pid || !live(pid, claim.birth) || claim.holder !== holder || claim.instance !== instance || live(claim.worker, claim.workerBirth)) {
                throw Error('This copy does not hold the publisher claim.');
            }
            publish(path, { ...claim, worker: process.pid, workerBirth: birth(process.pid) }, true);
        });
    }

    // Direct launches use the same publisher claim and keep it for the worker's lifetime.
    async function claimDirect(owner: string) {
        const path = pathFor(owner);
        const instance = randomUUID();
        const record = { pid: process.pid, birth: birth(process.pid), holder: owner, publisher: owner, instance, session };
        if (!await locked(() => acquire(owner, { ...record, worker: process.pid, workerBirth: record.birth }))) return;
        return () => locked(() => {
            if (json(path, 2048).instance === instance) remove(path);
        });
    }
    return { pid, config, dir, key, pathFor, locked, publish, hasClaim, acquire, attach, claimDirect };
}

import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { live, processStart, type Identity } from './process.ts';
import { sweepStages, withWriter } from './session-lock.ts';

type Options = { directory: string; session: string; hostPid: number; holder: string; label?: string };
type Claim = Identity & { holder: string; owner: string; instance: string };
type Holder = { holder: string; pid: number };

function requirePrivate(dir: string, label: string) {
    const info = lstatSync(dir);
    if (!info.isDirectory() || !process.getuid || info.uid !== process.getuid() || (info.mode & 0o077)) {
        throw Error(label + ' needs a private claims directory.');
    }
    // macOS ACLs can grant access beyond the POSIX mode bits.
    if (process.platform === 'darwin') {
        const listing = execFileSync('/bin/ls', ['-lden', '--', dir], {
            encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 500
        });
        if (/\n\s*\d+: /.test(listing)) throw Error(label + ' needs a private claims directory without an ACL.');
    }
}

function readClaims(file: string): Map<string, Claim> {
    let text: string;
    try { text = readFileSync(file, 'utf8'); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
        throw error;
    }
    const records: Claim[] = JSON.parse(text);
    return new Map(records.map(claim => [claim.owner, claim]));
}

export function createClaimStore({ directory, session, hostPid, holder, label = 'Events' }: Options) {
    function requireName(name: string) {
        if (typeof name !== 'string' || !name) throw Error(label + ' needs a nonempty identifier.');
    }
    requireName(session);
    requireName(holder);
    if (!isAbsolute(directory) || !process.getuid) throw Error(label + ' needs an absolute, private POSIX claims directory.');
    if (!Number.isInteger(hostPid) || hostPid < 1 || hostPid > 0x7fffffff) throw Error('Invalid host PID.');
    mkdirSync(directory, { mode: 0o700, recursive: true });
    requirePrivate(directory, label);
    const dir = join(directory, 'session-' + createHash('sha256').update(session, 'utf16le').digest('hex'));
    mkdirSync(dir, { mode: 0o700, recursive: true });
    requirePrivate(dir, label);
    const file = join(dir, 'claims.json');
    const instance = randomUUID();
    const hostStart = processStart(hostPid);

    function checkDirectory() {
        requirePrivate(directory, label);
        requirePrivate(dir, label);
    }

    async function edit<T>(change: (claims: Map<string, Claim>) => Promise<T> | T) {
        checkDirectory();
        return withWriter(dir, async marker => {
            const claims = readClaims(file);
            const result = await change(claims);
            // Moving the marker publishes the whole batch and vacates the writer in one rename.
            writeFileSync(marker, JSON.stringify([...claims.values()]), { flag: 'r+' });
            renameSync(marker, file);
            return result;
        });
    }

    async function takeMany(owners: readonly string[]): Promise<string[]> {
        const requested = [...new Set(owners)];
        requested.forEach(requireName);
        const identity = { pid: hostPid, start: await hostStart };
        return edit(async claims => {
            const taken: string[] = [];
            for (const owner of requested) {
                const previous = claims.get(owner);
                if (!previous || !await live(previous)) taken.push(owner);
            }
            if (!await live(identity)) return [];
            for (const owner of taken) claims.set(owner, { ...identity, holder, owner, instance });
            return taken;
        });
    }

    async function read(owner: string): Promise<Holder | undefined> {
        requireName(owner);
        checkDirectory();
        const claim = readClaims(file).get(owner);
        if (claim && await live(claim)) return { holder: claim.holder, pid: claim.pid };
    }

    async function wait(owner: string, timeoutMs: number): Promise<Holder | undefined> {
        if (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 0x7fffffff) throw Error('Invalid claim wait timeout.');
        const deadline = performance.now() + timeoutMs;
        async function poll() {
            do {
                const claim = await read(owner);
                if (claim) return claim;
                const left = deadline - performance.now();
                if (left <= 0) return;
                await delay(Math.min(20, left));
            } while (performance.now() < deadline);
        }
        let timer: NodeJS.Timeout | undefined;
        const expired = new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), timeoutMs); });
        try { return await Promise.race([poll(), expired]); }
        finally { clearTimeout(timer); }
    }

    return {
        takeMany, read, wait,
        async take(owner: string): Promise<boolean> { return (await takeMany([owner])).length === 1; },
        async release(owner: string): Promise<boolean> {
            requireName(owner);
            return edit(claims => claims.get(owner)?.instance === instance && claims.delete(owner));
        },
        async sweep(): Promise<number> {
            return edit(async claims => {
                await sweepStages(dir);
                const before = claims.size;
                for (const [owner, claim] of claims) if (!await live(claim)) claims.delete(owner);
                return before - claims.size;
            });
        }
    };
}

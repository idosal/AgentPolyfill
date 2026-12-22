import { randomUUID } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN, type Identity } from './identity.ts';

const TOKEN = /^([1-9]\d*)-[0-9a-f-]{36}$/;

const FULL_MARKER = `${PLUGIN} owner.v2\n`;
const COPY_MARKER = 'tasks owner.v2\n';
const isMarker = (value: string) => value === FULL_MARKER || value === COPY_MARKER;

function errorCode(error: unknown): string | undefined {
    return (error as NodeJS.ErrnoException).code;
}

function dead(pid: number): boolean {
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return false;
    } catch (error) {
        return errorCode(error) === 'ESRCH';
    }
}

// Remove exactly the recorded token. A delayed reclaimer cannot remove a successor's
// different token, and rmdir cannot remove the successor's nonempty directory.
function removeToken(lock: string, token: string): void {
    try { unlinkSync(join(lock, token)); } catch { /* Already removed or inaccessible. */ }
    try { rmdirSync(lock); } catch { /* Absent, not empty, or inaccessible. */ }
}

function publishBarrier(path: string, prepared: string): void {
    try {
        linkSync(prepared, path);
    } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error;
    }
}

// An older helper uses an exclusive empty directory to serialize reclaims. A regular
// file at that name prevents it reclaiming while we migrate; an existing legacy
// directory is ambiguous, so leave it alone. Reserve the original PID path too, so
// a later old helper cannot acquire it by exclusive creation.
function migrateLegacy(session: string, prepared: string): boolean {
    const owner = join(session, 'owner.pid');
    try {
        if (isMarker(readFileSync(owner, 'utf8'))) return true;
    } catch (error) {
        if (errorCode(error) !== 'ENOENT') return false;
    }
    const reclaim = `${owner}.reclaim`;
    publishBarrier(reclaim, prepared);
    if (!lstatSync(reclaim).isFile() || !isMarker(readFileSync(reclaim, 'utf8'))) return false;
    let old: string | undefined;
    try {
        old = readFileSync(owner, 'utf8');
    } catch (error) {
        if (errorCode(error) !== 'ENOENT') return false;
    }
    if (old !== undefined && !isMarker(old)) {
        if (!/^[1-9]\d*$/.test(old) || !dead(Number(old))) return false;
        unlinkSync(owner);
    }
    publishBarrier(owner, prepared);
    return isMarker(readFileSync(owner, 'utf8'));
}

export type ReleaseOwner = () => void;

/** Claim the local session until released or this process exits. */
export function claimSessionOwner(session: string, identity?: Identity): ReleaseOwner | undefined {
    // All leaders sharing this store must recognize the same marker after a takeover.
    const marker = identity?.storeBase === undefined ? FULL_MARKER : COPY_MARKER;
    return claim(session, 'owner.v2', staging => {
        const barrier = join(staging, 'legacy');
        writeFileSync(barrier, marker, { mode: 0o600 });
        return migrateLegacy(session, barrier);
    });
}

/** Claim the telling of a session: of the windows that could wake it, one does at a time. */
export const claimTelling = (session: string): ReleaseOwner | undefined => claim(session, 'telling.v1');

function writable(session: string): boolean {
    try {
        rmdirSync(mkdtempSync(join(session, '.owner-')));
        return true;
    } catch {
        return false;
    }
}

const pause = new Int32Array(new SharedArrayBuffer(4));
/**
 * Runs a short synchronous change to a session's file with every other process kept out of it. After two
 * seconds it runs all the same: a holder that is suspended must not stop this session.
 */
export function withStoreLock<T>(session: string, change: () => T): T {
    const end = Date.now() + 2000;
    let release = claim(session, 'store.v1');
    // Another process can let go right after it won, so a missing lock alone doesn't end the wait. A folder that
    // can't be written does: the change reports that.
    while (!release && Date.now() < end && (existsSync(join(session, 'store.v1')) || writable(session))) {
        Atomics.wait(pause, 0, 0, 5);
        release = claim(session, 'store.v1');
    }
    try {
        return change();
    } finally {
        release?.();
    }
}

/** Claims `name` in a session's folder until released or this process exits. `confirm` can still refuse it once it is held. */
function claim(session: string, name: string, confirm: (staging: string) => boolean = () => true): ReleaseOwner | undefined {
    const lock = join(session, name);
    let contents: string[];
    try {
        contents = readdirSync(lock);
    } catch (error) {
        if (errorCode(error) !== 'ENOENT') return;
        contents = [];
    }
    if (contents.length) {
        const token = contents[0]!;
        const match = contents.length === 1 ? TOKEN.exec(token) : null;
        if (!match || !dead(Number(match[1]))) return;
        removeToken(lock, token);
    } else {
        // A crash can leave an empty directory in the gap between unlink and rmdir.
        try { rmdirSync(lock); } catch (error) {
            if (errorCode(error) !== 'ENOENT') return;
        }
    }

    const token = `${process.pid}-${randomUUID()}`;
    let staging: string | undefined;
    let published = false;
    let held = false;
    try {
        staging = mkdtempSync(join(session, '.owner-'));
        const candidate = join(staging, 'lock');
        mkdirSync(candidate, { mode: 0o700 });
        writeFileSync(join(candidate, token), '', { mode: 0o600 });
        renameSync(candidate, lock);
        published = true;
        held = confirm(staging);
        if (held) return () => removeToken(lock, token);
    } catch {
        // Another claimant published first, the filesystem refused, or a legacy owner changed.
    } finally {
        if (published && !held) removeToken(lock, token);
        if (staging) {
            try { rmSync(staging, { recursive: true, force: true }); } catch { /* No published lock here. */ }
        }
    }
}

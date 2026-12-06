// The choice belongs to the installed owner across versions and state overrides.
import { closeSync, constants, fstatSync, openSync, readSync, mkdirSync, mkdtempSync, lstatSync, readdirSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Ask } from './mcp-server.ts';

type Choice = 'on' | 'off' | 'pending';

export function bundleSettings(entry: string): { ask: boolean; combine: boolean } {
    const file = join(dirname(entry), 'bundle.json');
    const invalid = { ask: true, combine: false };
    let fd: number;
    try {
        if (!lstatSync(file).isFile()) return invalid;
        fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { ask: false, combine: true } : invalid;
    }
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > 16_384) return invalid;
        const bytes = Buffer.alloc(16_385);
        let length = 0;
        while (length < bytes.length) {
            const count = readSync(fd, bytes, length, bytes.length - length, null);
            if (!count) break;
            length += count;
        }
        if (length === bytes.length) return invalid;
        const settings = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
        if (!settings || typeof settings !== 'object' || Array.isArray(settings) ||
            (Object.hasOwn(settings, 'ask') && typeof settings.ask !== 'boolean') ||
            (Object.hasOwn(settings, 'combine') && typeof settings.combine !== 'boolean')) return invalid;
        return { ask: settings.ask ?? false, combine: settings.combine ?? true };
    } catch {
        return invalid;
    } finally { closeSync(fd); }
}

export function choiceFile(home: string, id: string): string {
    return join(home, 'bundled-events', id, 'choice');
}

// Check both components below CODEX_HOME before accessing the owner's files.
function choiceDirectory(file: string, create = false): string {
    const owner = dirname(file);
    for (const dir of [dirname(owner), owner]) {
        if (create) {
            try { mkdirSync(dir, { mode: 0o700 }); }
            catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
        }
        if (!lstatSync(dir).isDirectory()) throw Error('Events needs a real directory for the saved choice.');
    }
    return owner;
}

export function choice(file: string): Choice {
    try {
        choiceDirectory(file);
        if (!lstatSync(file).isFile()) return 'off';
        const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.nlink !== 1 || stat.size !== 3) return 'off';
            const bytes = Buffer.alloc(3);
            return readSync(fd, bytes, 0, 3, null) === 3 && bytes.toString() === 'on\n' ? 'on' : 'off';
        } finally { closeSync(fd); }
    }
    catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'pending' : 'off'; }
}

export function resetChoice(file: string): void {
    try {
        choiceDirectory(file);
        unlinkSync(file);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}

// A form times out after 30 seconds. Allow another 30 seconds for cleanup.
function freshQuestion(path: string): boolean {
    const marker = lstatSync(path, { throwIfNoEntry: false });
    return !!marker && marker.isDirectory() && Date.now() - marker.mtimeMs < 60_000;
}

function removeQuestion(path: string): void {
    try { rmdirSync(path); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}

// Each contender publishes a unique claim before inspecting the others. At most
// one sees no live competitor. Removing a dead claim cannot remove a newer one.
export async function requestChoice(file: string, owner: string, ask: Ask): Promise<Choice | 'busy'> {
    const dir = choiceDirectory(file, true);
    const claim = mkdtempSync(join(dir, 'asking-' + process.pid + '-'));
    try {
        for (const entry of readdirSync(dir)) {
            const match = /^asking-(\d+)-[\w-]+$/.exec(entry);
            if (!match || entry === basename(claim)) continue;
            const other = join(dir, entry);
            if (!freshQuestion(other)) {
                removeQuestion(other);
                continue;
            }
            try { process.kill(Number(match[1]), 0); }
            catch (e) {
                if ((e as NodeJS.ErrnoException).code === 'ESRCH') {
                    removeQuestion(other);
                    continue;
                }
            }
            return 'busy';
        }
        const saved = choice(file);
        if (saved !== 'pending') return saved;
        const answer = await ask(`Turn on Events for ${owner}? Codex can watch events on this plugin's own servers and wake this session when one arrives.`);
        const decision = answer?.action === 'accept' && (answer.content as { decision?: unknown } | undefined)?.decision;
        const reason = (answer?._meta as { codex_approval_cancellation_reason?: unknown } | undefined)?.codex_approval_cancellation_reason;
        const dismissed = answer?.action === 'cancel' && (reason === undefined || reason === 'user');
        if (decision !== 'on' && decision !== 'no' && !dismissed) return 'pending';
        choiceDirectory(file);
        if (!freshQuestion(claim)) return 'pending';
        const result = decision === 'on' ? 'on' : 'off';
        writeFileSync(file, result + '\n', { mode: 0o600, flag: 'wx' });
        return result;
    } finally {
        choiceDirectory(file);
        removeQuestion(claim);
    }
}

import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, rmdirSync, renameSync, fchmodSync, fsyncSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BundleContext } from './host.ts';
import type { Family } from '../../../core/src/bundle/family.ts';
import { readSettings } from '../../../core/src/bundle/settings.ts';

export type ChoiceOptions = { family: Family; explain?: (owner: string) => string };

// A nonblocking open also bounds a race that replaces a regular file with a pipe.
export function smallFile(path: string, limit: number): string | undefined {
    let fd: number;
    try {
        if (!lstatSync(path).isFile()) throw Error('Expected a regular file');
        fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; }
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > limit) throw Error('Invalid file');
        const buffer = Buffer.alloc(limit + 1);
        let used = 0;
        while (used < buffer.length) {
            const n = readSync(fd, buffer, used, buffer.length - used, null);
            if (!n) break;
            used += n;
        }
        if (used > limit) throw Error('File too large');
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used));
    } finally { closeSync(fd); }
}

export function bundleSettings(family: Family, folder: string) {
    return readSettings(join(folder, 'bundle.json'), { ask: family.askDefault });
}

export function saved(file: string): boolean | undefined {
    try {
        const raw = smallFile(file, 4);
        return raw === undefined ? undefined : raw === 'on\n';
    } catch { return false; }
}

// Publish a unique marker before checking for another live dialog. Contenders
// back off and reread the decision. A dead process cannot remove a new marker.
export async function choose({ family, explain }: ChoiceOptions, file: string, name: string, ctx: BundleContext, lifetime: AbortSignal, change = false): Promise<void> {
    if (!ctx.hasUI || lifetime.aborted) return;
    const expires = Date.now() + 30_000;
    const deadline = AbortSignal.timeout(30_000);
    const signal = AbortSignal.any([lifetime, deadline]);
    const dir = dirname(file);
    let marker: string | undefined;
    try {
        while (!signal.aborted) {
            if (!change && saved(file) !== undefined) return;
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            const ticket = 'asking-' + process.pid + '-' + expires + '-' + randomUUID();
            marker = join(dir, ticket);
            mkdirSync(marker, { mode: 0o700 });
            const busy = readdirSync(dir).some(entry => {
                const match = /^asking-(\d+)-(\d+)-/.exec(entry);
                if (!match || entry === ticket) return false;
                if (Date.now() <= Number(match[2])) {
                    try { process.kill(Number(match[1]), 0); return true; }
                    catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ESRCH') return true; }
                }
                try { rmdirSync(join(dir, entry)); } catch { /* Already cleared. */ }
                return false;
            });
            if (!busy) {
                if (!change && saved(file) !== undefined) return;
                const detail = explain?.(name);
                const question = `Turn on ${family.label} for ${name}? ` + (detail ? detail + ' ' : '') +
                    `To change this later, type "${family.key} preference ${name}".`;
                const answer = await ctx.ui.select(question, ['Not now', 'Turn on'], { signal });
                if (signal.aborted || Date.now() >= expires) return;
                // Closing the dialog that changes an answer leaves the answer as it was.
                if (change && answer !== 'Turn on' && answer !== 'Not now') return;
                const on = answer === 'Turn on';
                const tmp = `${file}.${process.pid}.tmp`;
                try {
                    const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
                    try {
                        writeFileSync(fd, on ? 'on\n' : 'off\n');
                        fchmodSync(fd, 0o600);
                        fsyncSync(fd);
                    } finally { closeSync(fd); }
                    renameSync(tmp, file);
                } finally {
                    try { unlinkSync(tmp); } catch { /* Already renamed. */ }
                }
                return;
            }
            rmdirSync(marker);
            marker = undefined;
            await delay(50 + Math.random() * 50, undefined, { signal });
        }
    } catch {
        if (!signal.aborted) ctx.ui.notify('Pi could not save the ' + family.label + ' preference for ' + name + '.', 'warning');
    } finally {
        if (marker) { try { rmdirSync(marker); } catch { /* Expired while this process was suspended. */ } }
    }
}

import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { writeAtomic } from '../../core/src/store.ts';

// A nonblocking open also bounds a race that replaces a regular file with a pipe.
function smallFile(path: string, limit: number): string | undefined {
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

export function bundleSettings(folder: string): { ask: boolean; combine: boolean } {
    try {
        const raw = smallFile(join(folder, 'bundle.json'), 16384);
        const v = raw === undefined ? {} : JSON.parse(raw);
        if (!v || typeof v !== 'object' || Array.isArray(v) ||
            ['ask', 'combine'].some(key => Object.hasOwn(v, key) && typeof v[key] !== 'boolean')) throw Error();
        return { ask: v.ask ?? false, combine: v.combine ?? true };
    } catch { return { ask: true, combine: false }; }
}

export function saved(file: string): boolean | undefined {
    try {
        const raw = smallFile(file, 4);
        return raw === undefined ? undefined : raw === 'on\n';
    } catch { return false; }
}

// Publish a unique marker before checking for another live dialog. Contenders
// back off and reread the decision. A dead process cannot remove a new marker.
export async function choose(file: string, name: string, ctx: ExtensionContext, lifetime: AbortSignal, change = false): Promise<void> {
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
                const question = `Turn on Events for ${name}? ${name}'s servers can then notify Pi (for example when a job finishes), and Pi starts a turn in this session when they do. ` +
                    `To change this later, type "events preference ${name}".`;
                const answer = await ctx.ui.select(question, ['Not now', 'Turn on'], { signal });
                if (signal.aborted || Date.now() >= expires) return;
                // Closing the dialog that changes an answer leaves the answer as it was.
                if (change && answer !== 'Turn on' && answer !== 'Not now') return;
                const on = answer === 'Turn on';
                writeAtomic(file, on ? 'on\n' : 'off\n');
                return;
            }
            rmdirSync(marker);
            marker = undefined;
            await delay(50 + Math.random() * 50, undefined, { signal });
        }
    } catch {
        if (!signal.aborted) ctx.ui.notify('Pi could not save the Events preference for ' + name + '.', 'warning');
    } finally {
        if (marker) { try { rmdirSync(marker); } catch { /* Expired while this process was suspended. */ } }
    }
}

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClaimStore } from '../../../core/src/bundle/index.ts';
import type { Host, Options } from './types.ts';

type Answer = 'on' | 'off' | 'unset';
function file(base: string, owner: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner)) throw Error('Invalid plugin name.');
    return join(base, 'choices', owner + '.json');
}
function saved(base: string, owner: string, unreadable?: () => void): { answer: Answer; generation?: string; appNotified?: boolean } {
    try {
        const record = JSON.parse(readFileSync(file(base, owner), 'utf8'));
        if (record?.answer === 'on' || record?.answer === 'off' || (record?.answer === 'unset' && record.appNotified === true)) return record;
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { answer: 'unset' };
    }
    unreadable?.();
    return { answer: 'off' };
}
export const choice = (base: string, owner: string, unreadable?: () => void) => saved(base, owner, unreadable).answer;

export const choiceCommand = (entry: string, answer: string) => "node '" + entry.replaceAll("'", "'\\''") + "' --choice " + answer;

export function choices(options: Options, host: Host) {
    const { family } = options;
    async function change<T>(base: string, owner: string, fn: (path: string) => T | Promise<T>) {
        const path = file(base, owner);
        const until = Date.now() + 3000;
        mkdirSync(join(base, 'choices'), { mode: 0o700, recursive: true });
        if (!process.getuid) {
            const dir = join(base, 'choices', owner);
            const lock = host.localLock(dir, family.label + ' preference');
            while (!lock.claim(owner).owner) {
                if (Date.now() > until) throw Error('Preference is busy.');
                await delay(20);
            }
            try { return await fn(path); }
            finally { lock.release(); }
        }
        const lock = createClaimStore({ directory: join(base, 'choice-lock'), session: owner, hostPid: process.pid, holder: owner, label: family.label });
        while (!await lock.take('write')) {
            if (Date.now() > until) throw Error('Preference is busy.');
            await delay(20);
        }
        try { return await fn(path); }
        finally { await lock.release('write'); }
    }
    async function preference(base: string, owner: string, answer: 'on' | 'off' | 'reset') {
        await change(base, owner, path => {
            if (answer === 'reset') rmSync(path, { force: true });
            else host.writePrivate(path, JSON.stringify({ answer }));
        });
    }
    async function appNotice(base: string, owner: string, entry: string, show: (markdown: string) => Promise<void>) {
        return change(base, owner, async path => {
            const previous = saved(base, owner);
            if (previous.answer !== 'unset' || previous.appNotified) return false;
            const detail = options.appDetail?.(owner);
            await show(`${family.label} for ${owner} is off. Turn it on with:\n\n    ${choiceCommand(entry, 'on')}\n\n` +
                `${detail ? detail + '\n\n' : ''}Turn it off again with:\n\n    ${choiceCommand(entry, 'off')}`);
            host.writePrivate(path, JSON.stringify({ answer: 'unset', appNotified: true }));
            return true;
        });
    }

    async function question(base: string, owner: string, interactive: boolean, entry: string) {
        if (!interactive || choice(base, owner) !== 'unset') return;
        return change(base, owner, path => {
            if (choice(base, owner) !== 'unset') return;
            const generation = randomUUID();
            host.writePrivate(path, JSON.stringify({ answer: 'off', generation }));
            const detail = options.questionDetail?.(owner);
            const reason = `Turn on ${family.label} for ${owner}? ${detail ? detail + ' ' : ''}Deny for Not now. Approve to Turn on.\nTo choose again later, run ${choiceCommand(entry, 'reset')}`;
            return { generation, reason };
        });
    }
    async function approve(base: string, owner: string, generation: string) {
        return change(base, owner, path => {
            if (!generation || saved(base, owner).generation !== generation) return false;
            host.writePrivate(path, JSON.stringify({ answer: 'on' }));
            return true;
        });
    }
    return { preference, appNotice, question, approve };
}

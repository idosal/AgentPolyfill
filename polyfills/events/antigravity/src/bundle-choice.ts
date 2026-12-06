import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClaimStore } from '../../core/src/bundle/index.ts';
import { ProjectState } from '../../core/src/store.ts';
import { writePrivate } from '../../../server-cards/antigravity/src/gate.ts';

type Answer = 'on' | 'off' | 'unset';
function file(base: string, owner: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner)) throw Error('Invalid plugin name.');
    return join(base, 'choices', owner + '.json');
}
function saved(base: string, owner: string): { answer: Answer; generation?: string; appNotified?: boolean } {
    try {
        const record = JSON.parse(readFileSync(file(base, owner), 'utf8'));
        if (record?.answer === 'on' || record?.answer === 'off' || (record?.answer === 'unset' && record.appNotified === true)) return record;
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { answer: 'unset' };
    }
    return { answer: 'off' };
}
export const choice = (base: string, owner: string) => saved(base, owner).answer;

async function change<T>(base: string, owner: string, fn: (path: string) => T | Promise<T>) {
    const path = file(base, owner);
    const until = Date.now() + 3000;
    mkdirSync(join(base, 'choices'), { mode: 0o700, recursive: true });
    if (!process.getuid) {
        const dir = join(base, 'choices', owner);
        const lock = new ProjectState(dir, 'Events preference', { dir });
        while (!lock.claim(owner).owner) {
            if (Date.now() > until) throw Error('Preference is busy.');
            await delay(20);
        }
        try { return await fn(path); }
        finally { lock.release(); }
    }
    const lock = createClaimStore({ directory: join(base, 'choice-lock'), session: owner, hostPid: process.pid, holder: owner });
    while (!await lock.take('write')) {
        if (Date.now() > until) throw Error('Preference is busy.');
        await delay(20);
    }
    try { return await fn(path); }
    finally { await lock.release('write'); }
}
export async function preference(base: string, owner: string, answer: 'on' | 'off' | 'reset') {
    await change(base, owner, path => {
        if (answer === 'reset') rmSync(path, { force: true });
        else writePrivate(path, JSON.stringify({ answer }));
    });
}
export const choiceCommand = (entry: string, answer: string) => "node '" + entry.replaceAll("'", "'\\''") + "' --choice " + answer;

export async function appNotice(base: string, owner: string, entry: string, show: (markdown: string) => Promise<void>) {
    return change(base, owner, async path => {
        const previous = saved(base, owner);
        if (previous.answer !== 'unset' || previous.appNotified) return false;
        await show(`Events for ${owner} is off. Turn it on with:\n\n    ${choiceCommand(entry, 'on')}\n\n` +
            `${owner}'s servers can then notify Antigravity (for example when a job finishes). With its wake sidecar enabled, Antigravity starts a turn in this session when they do.\n\nTurn it off again with:\n\n    ${choiceCommand(entry, 'off')}`);
        writePrivate(path, JSON.stringify({ answer: 'unset', appNotified: true }));
        return true;
    });
}

export async function question(base: string, owner: string, interactive: boolean, entry: string) {
    if (!interactive || choice(base, owner) !== 'unset') return;
    return change(base, owner, path => {
        if (choice(base, owner) !== 'unset') return;
        const generation = randomUUID();
        writePrivate(path, JSON.stringify({ answer: 'off', generation }));
        const reason = `Turn on Events for ${owner}? ${owner}'s servers can then notify Antigravity (for example when a job finishes). The CLI shows them on your next turn. The App can start a turn when its wake sidecar is on. Deny for Not now. Approve to Turn on.\nTo choose again later, run ${choiceCommand(entry, 'reset')}`;
        return { generation, reason };
    });
}
export async function approve(base: string, owner: string, generation: string) {
    return change(base, owner, path => {
        if (!generation || saved(base, owner).generation !== generation) return false;
        writePrivate(path, JSON.stringify({ answer: 'on' }));
        return true;
    });
}

// Only a local terminal with known interactive flags identifies a person at the CLI.
export function terminalLaunch(command: string, tty: string) {
    if (!tty || /^[?-]+$/.test(tty)) return false;
    const words = command.trim().split(/\s+/);
    if (basename(words.shift() ?? '') !== 'agy') return false;
    while (words.length) {
        const flag = words.shift()!;
        if (['--continue', '-c', '--sandbox', '--new-project'].includes(flag)) continue;
        if (!['--add-dir', '--agent', '--conversation', '--effort', '--mode', '--model', '--project', '--prompt-interactive', '--resume', '-i', '-r'].includes(flag)) return false;
        const arg = words.shift();
        if (!arg || arg.startsWith('-')) return false;
    }
    return true;
}
export function hostProcess() {
    let pid = process.ppid;
    let appPid: number | undefined;
    try {
        for (let i = 0; i < 12 && pid > 1; i++) {
            const ps = (fields: string[]) => execFileSync('/bin/ps', ['-ww', '-p', String(pid), ...fields.flatMap(f => ['-o', f + '='])],
                { encoding: 'utf8', timeout: 500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            const row = /^(\d+)\s+(\S+)\s+(.+)$/.exec(ps(['ppid', 'tty', 'comm']));
            if (!row) break;
            if (basename(row[3]) === 'agy') return { pid, attended: terminalLaunch(ps(['command']), row[2]) };
            if (/^(?:language_server(?:_.*)?|Antigravity)$/.test(basename(row[3]))) appPid ??= pid;
            pid = Number(row[1]);
        }
    } catch { }
    return { pid: appPid ?? process.ppid, attended: false };
}

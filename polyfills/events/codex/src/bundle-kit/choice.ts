// The choice belongs to the installed owner across versions and state overrides.
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, mkdirSync, mkdtempSync, lstatSync, readdirSync, renameSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { readSettings } from '../../../core/src/bundle/settings.ts';
import type { Family } from '../../../core/src/bundle/family.ts';
import { stateDirectories } from './state.ts';

export type Ask = (message: string, confirm?: string) => Promise<Record<string, unknown> | undefined>;
type Choice = 'on' | 'off' | 'pending';

export function choiceCommand(entry: string, setting: 'on' | 'off' | 'reset'): string {
    // Quote the absolute path for PowerShell on Windows or a POSIX shell.
    const quoted = process.platform === 'win32' ? entry.replace(/[$`]/g, '`$&') : entry.replace(/["$`\\]/g, '\\$&');
    return `node "${quoted}" --choice ${setting}`;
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

export function choiceForm(message: string, modernForm: boolean, confirm = 'Turn on') {
    const choices = [{ const: 'no', title: 'Not now' }, { const: 'on', title: confirm }];
    const decision = { type: 'string', title: 'Your answer', ...(modernForm ? { oneOf: choices } :
        { enum: choices.map(c => c.const), enumNames: choices.map(c => c.title) }) };
    return {
        ...(modernForm && { mode: 'form' }), message,
        requestedSchema: { type: 'object', properties: { decision }, required: ['decision'] }
    };
}

export function createChoices(family: Family) {
    function onNotice(name: string, entry: string): string {
        return `${family.label} is on for ${name}. To turn it off, run ${choiceCommand(entry, 'off')}.`;
    }

    /** One actionable line per layout, without repeating local cache paths for every owner. */
    function noticesFor(members: {id: string; name: string; root: string; defaultEntry?: string}[], notified: Set<string>): string {
        const groups = new Map<string, string[]>();
        for (const {id, name, root, defaultEntry} of members) {
            if (!defaultEntry || notified.has(id)) continue;
            notified.add(id);
            const path = relative(root, defaultEntry);
            const command = path.split(sep).every(p => /^[a-zA-Z0-9_.-]+$/.test(p) && p !== '..')
                ? 'In the installed plugin folder, run ' + choiceCommand(path, 'off')
                : 'Run ' + choiceCommand(defaultEntry, 'off');
            const names = groups.get(command) ?? [];
            names.push(name);
            groups.set(command, names);
        }
        return [...groups].map(([command, names]) =>
            `${family.label} is on for ${names.join(', ')}. ${command} to disable it there.`).join('\n');
    }

    function bundleSettings(entry: string): { ask: boolean; combine: boolean } {
        return readSettings(join(dirname(entry), 'bundle.json'), { ask: family.askDefault });
    }

    function choiceFile(home: string, id: string): string {
        return join(home, family.names.choices, id, 'choice');
    }

    // Check every component below CODEX_HOME before accessing the owner's files.
    function choiceDirectory(file: string, create = false): string {
        const owner = dirname(file);
        for (const dir of stateDirectories(dirname(owner), family.names.choices).concat(owner)) {
            if (create) {
                try { mkdirSync(dir, { mode: 0o700 }); }
                catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
            }
            if (!lstatSync(dir).isDirectory()) throw Error(family.label + ' needs a real directory for the saved choice.');
        }
        return owner;
    }

    function choice(file: string): Choice {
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

    function resetChoice(file: string): void {
        try {
            choiceDirectory(file);
            unlinkSync(file);
        } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    }

    // Replace the directory entry atomically, without writing through any existing link.
    function setChoice(file: string, setting: 'on' | 'off'): void {
        const dir = choiceDirectory(file, true);
        const temp = join(dir, 'choice-' + randomUUID());
        const fd = openSync(temp, 'wx', 0o600);
        try {
            try { writeFileSync(fd, setting + '\n'); }
            finally { closeSync(fd); }
            renameSync(temp, file);
        } catch (error) {
            unlinkSync(temp);
            throw error;
        }
    }

    // Each contender publishes a unique claim before inspecting the others. At most
    // one sees no live competitor. Removing a dead claim cannot remove a newer one.
    async function requestChoice(file: string, ask: () => ReturnType<Ask>): Promise<Choice | 'busy'> {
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
            const answer = await ask();
            const decision = answer?.action === 'accept' && (answer.content as { decision?: unknown } | undefined)?.decision;
            const reason = (answer?._meta as { codex_approval_cancellation_reason?: unknown } | undefined)?.codex_approval_cancellation_reason;
            const dismissed = answer?.action === 'cancel' && (reason === undefined || reason === 'user');
            if (decision !== 'on' && decision !== 'no' && !dismissed) return 'pending';
            choiceDirectory(file);
            if (!freshQuestion(claim)) return 'pending';
            const result = decision === 'on' ? 'on' : 'off';
            try { writeFileSync(file, result + '\n', { mode: 0o600, flag: 'wx' }); }
            catch (e) {
                if ((e as NodeJS.ErrnoException).code === 'EEXIST') return choice(file);
                throw e;
            }
            return result;
        } finally {
            choiceDirectory(file);
            removeQuestion(claim);
        }
    }

    // Concurrent calls in this session share the form. A busy peer can be retried.
    function pendingChoice(file: string, name: string, entry: string, explanation: string) {
        const turnOn = choiceCommand(entry, 'on');
        let permission: Promise<Choice | 'busy'> | undefined;
        return async (meta: Record<string, unknown>, ask?: Ask, setNotice?: (text: string) => void): Promise<string | undefined> => {
            const trigger = (meta['x-codex-turn-metadata'] as { turn_trigger?: unknown })?.turn_trigger;
            let answer: Choice | 'busy' = choice(file);
            if (answer === 'pending' && ask && (trigger === 'user' || trigger === 'composer')) {
                let askedHere = false;
                permission ??= requestChoice(file, () => {
                    askedHere = true;
                    return ask(`Turn on ${family.label} for ${name}? ${explanation} To change your answer later, run ${turnOn} or ${choiceCommand(entry, 'off')}.`);
                }).catch(() => 'pending' as const);
                answer = await permission;
                if (answer === 'busy') permission = undefined;
                if (askedHere && answer === 'on') setNotice?.(onNotice(name, entry));
            }
            if (answer !== 'on') return `${family.label} is off for ${name}. Turning it on is the person's choice. They can run ${turnOn}.`;
        };
    }

    return { bundleSettings, choiceFile, choice, setChoice, resetChoice, requestChoice, onNotice, noticesFor, pendingChoice };
}

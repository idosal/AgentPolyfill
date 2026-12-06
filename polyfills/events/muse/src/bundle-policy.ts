import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClaimStore, elect, readSettings } from '../../core/src/bundle/index.ts';
import { writeAtomic } from '../../core/src/store.ts';

const choiceFile = (base: string) => join(base, 'bundle-choice');

function savedChoice(base: string): boolean | undefined {
    const file = choiceFile(base);
    try {
        const entry = lstatSync(file);
        return entry.isFile() && entry.size === 2 && readFileSync(file, 'utf8') === 'on';
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : false;
    }
}

export function choicePermits(base: string, ask: boolean) {
    return savedChoice(base) ?? !ask;
}

export function bundlePolicy(folder: string, data: string, interactive: boolean | (() => boolean)) {
    const settings = readSettings(join(folder, 'bundle.json'));
    const permitted = choicePermits(data, settings.ask) && (!settings.ask || (typeof interactive === 'function' ? interactive() : interactive));
    return { ...settings, permitted };
}

export function choiceNotice(owner: string, preview = false) {
    const more = preview ? ' Type events help for details.' : '';
    return `Turn on Events for ${owner}?${more} ${owner}'s servers can then notify Muse Code (for example when a job finishes), and Muse Code starts a turn in this session when they do. ` +
        `Type "not now for ${owner}" or "turn on events for ${owner}". To turn it off later, type "turn off events for ${owner}".`;
}

/** What `events help` says about one copy: its state when it is on, the question when it is not. */
export function helpNotice(owner: string, on: boolean) {
    if (!on) return choiceNotice(owner);
    return `Events is on for ${owner}. ${owner}'s servers can notify Muse Code (for example when a job finishes), and Muse Code starts a turn in this session when they do. ` +
        `To turn it off, type "turn off events for ${owner}".`;
}

export function bundleChoice(data: string, owner: string, prompt: string, interactive: boolean, owners = [owner], ask = true) {
    if (!interactive) return;
    const on = 'turn on events for ' + owner;
    const off = 'turn off events for ' + owner;
    const file = choiceFile(data);
    const match = /^(turn on events for|turn off events for|not now for) (.+)$/i.exec(prompt.trim());
    if (match) {
        let id = match[2];
        const candidates = (id: string) => owners.filter(name => name.toLowerCase() === id.toLowerCase());
        let names = candidates(id);
        if (!names.length && id.endsWith('.')) {
            id = id.slice(0, -1);
            names = candidates(id);
        }
        const target = names.length === 1 ? names[0] : names.find(name => name === id);
        if (target !== owner) return;
        const enabled = match[1].toLowerCase() === 'turn on events for';
        mkdirSync(data, { recursive: true, mode: 0o700 });
        writeAtomic(file, enabled ? 'on' : 'off');
        const reason = enabled
            ? `Events for ${owner} is on. Open a new session. To turn it off, type "${off}".`
            : `Events for ${owner} is off. Open a new session. To turn it on, type "${on}".`;
        return { decision: 'block', reason };
    }
    if (!ask || existsSync(file)) return;
    mkdirSync(data, { recursive: true, mode: 0o700 });
    try {
        writeFileSync(file, 'off', { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return;
        throw error;
    }
    return { systemMessage: choiceNotice(owner, true) };
}

type Member = { owner: string; version: string; combine: boolean; permitted: boolean };
export async function claimOwners(
    view: readonly Member[],
    owner: string,
    store: ReturnType<typeof createClaimStore>,
    waitMs = 1800
) {
    const self = view.find((c) => c.owner === owner);
    if (!self?.permitted) return [];
    const { first, combined } = elect(view);
    if (self.combine && first?.owner === owner) return store.takeMany(combined.map((c) => c.owner));
    if (self.combine && (await store.wait(owner, waitMs))) return [];
    return store.takeMany([owner]);
}

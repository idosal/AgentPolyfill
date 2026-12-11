import type { Copy } from './types.ts';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClaimStore, elect, readSettings } from '../../../core/src/bundle/index.ts';
import { writeAtomic } from './state.ts';

const choiceFile = (base: string) => join(base, 'bundle-choice');

export function savedChoice(base: string): 'on' | 'off' | 'unreadable' | undefined {
    const file = choiceFile(base);
    try {
        const entry = lstatSync(file);
        if (entry.isFile() && (entry.size === 2 || entry.size === 3)) {
            const answer = readFileSync(file, 'utf8');
            if (entry.size === 2 && answer === 'on') return 'on';
            if (entry.size === 3 && answer === 'off') return 'off';
        }
        return 'unreadable';
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : 'unreadable';
    }
}

export function choicePermits(base: string, ask: boolean) {
    const answer = savedChoice(base);
    return answer === undefined ? !ask : answer === 'on';
}

export function bundlePolicy({ family }: Copy, folder: string, data: string, interactive: boolean | (() => boolean)) {
    const settings = readSettings(join(folder, 'bundle.json'), { ask: family.askDefault });
    const permitted = choicePermits(data, settings.ask) && (!settings.ask || (typeof interactive === 'function' ? interactive() : interactive));
    return { ...settings, permitted };
}

function decline({ family, options }: Copy) {
    return options.decline ?? ('skip ' + family.key + ' for');
}

export function choiceNotice(copy: Copy, owner: string, preview = false) {
    const { key, label } = copy.family;
    const more = preview ? ` Type ${key} help for details.` : '';
    const detail = copy.options.description?.(owner, false);
    return `Turn on ${label} for ${owner}?${more}${detail ? ' ' + detail : ''} ` +
        `Type "${decline(copy)} ${owner}" or "turn on ${key} for ${owner}". To turn it off later, type "turn off ${key} for ${owner}".`;
}

export function helpNotice(copy: Copy, owner: string, on: boolean) {
    if (!on) return choiceNotice(copy, owner);
    const detail = copy.options.description?.(owner, true);
    return `${copy.family.label} is on for ${owner}.${detail ? ' ' + detail : ''} To turn it off, type "turn off ${copy.family.key} for ${owner}".`;
}

export function bundleChoice(copy: Copy, data: string, owner: string, prompt: string, interactive: boolean, owners = [owner], ask = true) {
    if (!interactive) return;
    const { key, label } = copy.family;
    const enable = 'turn on ' + key + ' for ';
    const disable = 'turn off ' + key + ' for ';
    const on = enable + owner, off = disable + owner;
    const file = choiceFile(data);
    const line = prompt.trim();
    const folded = line.toLowerCase();
    const match = [enable, disable, decline(copy) + ' '].find(prefix => folded.startsWith(prefix.toLowerCase()));
    if (match) {
        let id = line.slice(match.length);
        const candidates = (id: string) => owners.filter(name => name.toLowerCase() === id.toLowerCase());
        let names = candidates(id);
        if (!names.length && id.endsWith('.')) {
            id = id.slice(0, -1);
            names = candidates(id);
        }
        const target = names.length === 1 ? names[0] : names.find(name => name === id);
        if (target !== owner) return;
        const enabled = match === enable;
        mkdirSync(data, { recursive: true, mode: 0o700 });
        writeAtomic(file, enabled ? 'on' : 'off');
        const reason = enabled
            ? `${label} for ${owner} is on. Open a new session. To turn it off, type "${off}".`
            : `${label} for ${owner} is off. Open a new session. To turn it on, type "${on}".`;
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
    return { systemMessage: choiceNotice(copy, owner, true) };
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

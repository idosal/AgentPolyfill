import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClaimStore, elect, readSettings } from '../../core/src/bundle/index.ts';
import { writeAtomic } from '../../core/src/store.ts';

const choiceFile = (base: string) => join(base, 'bundle-choice');

export function optedIn(base: string) {
    const file = choiceFile(base);
    try {
        const entry = lstatSync(file);
        return entry.isFile() && entry.size === 2 && readFileSync(file, 'utf8') === 'on';
    } catch {
        return false;
    }
}

export function bundlePolicy(folder: string, data: string, interactive: boolean | (() => boolean)) {
    const settings = readSettings(join(folder, 'bundle.json'));
    const permitted = !settings.ask || ((typeof interactive === 'function' ? interactive() : interactive) && optedIn(data));
    return { ...settings, permitted };
}

export function bundleChoice(data: string, owner: string, prompt: string, interactive: boolean) {
    if (!interactive) return;
    const on = 'turn on events for ' + owner;
    const off = 'turn off events for ' + owner;
    const decline = 'not now for ' + owner;
    const file = choiceFile(data);
    const answer = prompt.trim();
    if (answer === on || answer === off || answer === decline) {
        mkdirSync(data, { recursive: true, mode: 0o700 });
        writeAtomic(file, answer === on ? 'on' : 'off');
        return 'Events for ' + owner + (answer === on ? ' enabled' : ' disabled') + '. Open a new session.';
    }
    if (existsSync(file)) return;
    mkdirSync(data, { recursive: true, mode: 0o700 });
    try {
        writeFileSync(file, 'off', { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return;
        throw error;
    }
    return `Type "${on}" to receive alerts from this plugin's MCP servers. Open a new session after enabling Events. Dismiss this notice to leave Events off.`;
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

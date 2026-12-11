import { readFileSync } from 'node:fs';
import type { Family } from '../../../core/src/bundle/index.ts';

export function savedSettings(file: string, family: Family, keys: readonly string[], env: NodeJS.ProcessEnv, defaults: NodeJS.ProcessEnv = {}, unreadable?: () => void) {
    const allowed = new Set([family.off, ...(family.offAliases ?? []), ...keys]);
    let saved: Record<string, string> = {};
    try {
        const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('object required');
        saved = Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => allowed.has(e[0]) && typeof e[1] === 'string'));
    } catch (e) {
        // An unreadable settings file may contain stand-down: fail closed.
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
            unreadable?.();
            saved[family.off] = '1';
        }
    }
    return { ...defaults, ...saved, ...env };
}

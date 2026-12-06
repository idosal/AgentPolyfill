import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { plainObject } from './object.ts';

type Settings = { ask: boolean; combine: boolean };

export function parseSettings(value: unknown, defaults?: Partial<Settings>): Settings {
    if (plainObject(value)) {
        const ask = Object.hasOwn(value, 'ask') ? value.ask : defaults?.ask ?? false;
        const combine = Object.hasOwn(value, 'combine') ? value.combine : defaults?.combine ?? true;
        if (typeof ask === 'boolean' && typeof combine === 'boolean') return { ask, combine };
    }
    return { ask: true, combine: false };
}

// An absent file has no declarations. Invalid or unreadable content yields null.
function readBundle(file: string): unknown {
    const limit = 16_384;
    try {
        if (!lstatSync(file).isFile()) return null;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
    }
    try {
        const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.size > limit) return null;
            const bytes = Buffer.alloc(limit + 1);
            let length = 0;
            while (length < bytes.length) {
                const count = readSync(fd, bytes, length, bytes.length - length, null);
                if (count === 0) break;
                length += count;
            }
            if (length > limit) return null;
            const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
            return JSON.parse(text);
        } finally { closeSync(fd); }
    } catch { return null; }
}

export function readSettings(file: string, defaults?: Partial<Settings>): Settings {
    return parseSettings(readBundle(file), defaults);
}

export function readList(file: string, key: string, limit: number): string[] {
    const value = readBundle(file);
    if (!plainObject(value) || !Object.hasOwn(value, key)) return [];
    const entries = value[key];
    if (!Array.isArray(entries) || !Number.isSafeInteger(limit) || entries.length > limit) return [];
    const seen = new Set<string>();
    for (const entry of entries) {
        if (typeof entry !== 'string' || !entry || [...entry].length > 2048 || /\p{Cc}/u.test(entry) || seen.has(entry)) return [];
        seen.add(entry);
    }
    return entries;
}

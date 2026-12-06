import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';

export function parseSettings(value: unknown): { ask: boolean; combine: boolean } {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const prototype = Object.getPrototypeOf(value);
        if (prototype === null || Object.getPrototypeOf(prototype) === null) {
            const obj = value as Record<string, unknown>;
            const ask = Object.hasOwn(obj, 'ask') ? obj.ask : false;
            const combine = Object.hasOwn(obj, 'combine') ? obj.combine : true;
            if (typeof ask === 'boolean' && typeof combine === 'boolean') return { ask, combine };
        }
    }
    return { ask: true, combine: false };
}

export function readSettings(file: string): ReturnType<typeof parseSettings> {
    const limit = 16_384;
    try {
        if (!lstatSync(file).isFile()) return parseSettings(null);
    } catch (error) {
        return parseSettings((error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null);
    }
    try {
        const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.size > limit) return parseSettings(null);
            const bytes = Buffer.alloc(limit + 1);
            let length = 0;
            while (length < bytes.length) {
                const count = readSync(fd, bytes, length, bytes.length - length, null);
                if (count === 0) break;
                length += count;
            }
            if (length > limit) return parseSettings(null);
            const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
            return parseSettings(JSON.parse(text));
        } finally { closeSync(fd); }
    } catch { return parseSettings(null); }
}

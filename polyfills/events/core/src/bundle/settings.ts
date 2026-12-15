import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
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
function readBundle(file: string, limit = 16_384): unknown {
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

const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'uv.lock', 'poetry.lock'];

// Read only bounded, plugin-relative JSON. Codex can move an inline declaration
// into a separate file during installation, so follow the installed pointer.
function declarations(root: string) {
    const cache = new Map<string, unknown>();
    function load(file: string): unknown {
        if (cache.has(file)) return cache.get(file);
        if (!/^[a-zA-Z0-9_.@/ -]+\.json$/i.test(file) || cache.size >= 32) return;
        let path = root;
        for (const part of file.split('/')) {
            if (!part || part === '.' || part === '..') return;
            path = join(path, part);
            if (lstatSync(path).isSymbolicLink()) return;
        }
        const doc = readBundle(path, 1024 * 1024);
        cache.set(file, doc);
        return doc;
    }
    return (source: unknown, name: string, hash: unknown) => {
        if (typeof source !== 'string') return false;
        try {
            let file = source;
            if (source === '@codex') {
                const manifest = load('.codex-plugin/plugin.json');
                if (!plainObject(manifest)) return false;
                const pointer = manifest.mcpServers ?? '.mcp.json';
                if (typeof pointer !== 'string') return false;
                file = pointer.replace(/^\.\//, '');
            }
            const doc = load(file);
            if (!plainObject(doc)) return false;
            const table = doc.mcpServers ?? doc;
            const rows = plainObject(doc.capabilities) ? doc.capabilities.mcpServers : undefined;
            const selected = Array.isArray(rows) ? rows.filter(row => plainObject(row) && row.id === name)
                : plainObject(table) && Object.hasOwn(table, name) ? [table[name]] : [];
            return selected.length === 1 && plainObject(selected[0]) &&
                createHash('sha256').update(JSON.stringify([name, selected[0]])).digest('hex') === hash;
        } catch { return false; }
    };
}

// Probe hints can only narrow discovery. Missing, stale or unverifiable
// evidence falls back to the host's ordinary scoped capability negotiation.
function currentExclusions(file: string, hint: unknown, entries: string[]): string[] {
    const now = Date.now();
    if (!plainObject(hint) || typeof hint.expiresAt !== 'number' || !Number.isSafeInteger(hint.expiresAt) ||
        hint.expiresAt <= now || hint.expiresAt > now + 7 * 86400000 ||
        !Array.isArray(hint.inputs) || !hint.inputs.length || hint.inputs.length > 32) return [];
    const parent = dirname(dirname(file));
    if (!['lib', 'vendor'].includes(basename(parent))) return [];
    const root = dirname(parent);
    const matchesDeclaration = declarations(root);
    const inputs = hint.inputs;
    if (hint.version !== undefined) {
        if (hint.version !== 2 || !Array.isArray(hint.byServer)) return [];
        for (const name of LOCKFILES) {
            try {
                if (lstatSync(join(root, name), { throwIfNoEntry: false }) && !inputs.some(row => Array.isArray(row) && row[0] === name)) return [];
            } catch { return []; }
        }
    }
    let budget = 8 * 1024 * 1024;
    const checked = hint.inputs.map(input => {
        try {
            if (!Array.isArray(input) || input.length !== 2 || typeof input[0] !== 'string' ||
                !/^[a-zA-Z0-9_.@/ -]+$/.test(input[0]) || !/\.(?:[cm]?js|[cm]?ts|py|rb|sh|json|yaml|lock)$/i.test(input[0])) return false;
            let path = dirname(parent);
            for (const part of input[0].split('/')) {
                if (!part || part === '.' || part === '..') return false;
                path = join(path, part);
                if (lstatSync(path).isSymbolicLink()) return false;
            }
            const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
            try {
                const stat = fstatSync(fd);
                if (!stat.isFile() || stat.size > budget) return false;
                budget -= stat.size;
                const hash = createHash('sha256'), buf = Buffer.allocUnsafe(65536);
                for (let remaining = stat.size; remaining > 0;) {
                    const n = readSync(fd, buf, 0, Math.min(buf.length, remaining), null);
                    if (!n) return false;
                    hash.update(buf.subarray(0, n));
                    remaining -= n;
                }
                if (hash.digest('hex') !== input[1]) return false;
            } finally { closeSync(fd); }
            return true;
        } catch { return false; }
    });
    if (!Object.hasOwn(hint, 'byServer')) return checked.every(Boolean) ? entries : [];
    if (!Array.isArray(hint.byServer)) return [];
    const matches = new Set<string>();
    for (const pair of hint.byServer) {
        if (Array.isArray(pair) && pair.length === (hint.version ? 4 : 2) && typeof pair[0] === 'string' && Array.isArray(pair[1]) && pair[1].length && pair[1].length <= 32 &&
            pair[1].every(i => Number.isInteger(i) && checked[i] === true) &&
            (!hint.version || matchesDeclaration(pair[2], pair[0], pair[3]))) matches.add(pair[0]);
    }
    return entries.filter(name => matches.has(name));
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
    return key === 'skipServers' && Object.hasOwn(value, 'autoDiscovery')
        ? currentExclusions(file, value.autoDiscovery, entries) : entries;
}

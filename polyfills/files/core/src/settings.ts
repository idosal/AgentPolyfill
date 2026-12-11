// What every form of the polyfill has: the settings a person gives it in the environment their host starts
// in, the folder it keeps, and its log.

import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { oneLine, secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp, type ServerTable } from '../../../tasks/core/src/upstream.ts';
import type { AppOptions } from './app.ts';
import { LIMITS } from './download.ts';
import { downloadsIn, pathComponent, PLUGIN, type Identity } from './identity.ts';

type Env = NodeJS.ProcessEnv;
type Log = (s: string) => void;

/** The origins in MCP_FILES_ORIGINS. Set to something that isn't a list of origins, it allows none. */
export function allowedOrigins(value: string | undefined, log: Log = () => {}): ReadonlySet<string> | undefined {
    if (value === undefined || !value.trim()) return undefined;
    const out = new Set<string>();
    for (const entry of value.split(',').map((s) => s.trim()).filter(Boolean)) {
        const url = URL.canParse(entry) ? new URL(entry) : undefined;
        if (url && ['https:', 'http:'].includes(url.protocol) && url.pathname === '/' && !url.search && !url.hash && !url.username) out.add(url.origin);
        else log('an entry of MCP_FILES_ORIGINS is not an origin such as https://files.example.com, and is left out');
    }
    return out;
}

/** Reads the Files settings. Passing a copy identity also supplies the app's names and its scoped log. */
export function settings(env: Env, base: string | (Identity & { stateBase: string }), log?: Log): Pick<AppOptions, 'allowed' | 'limits' | 'connectTimeoutMs' | 'identity' | 'log'> & { downloads: string } {
    const copy = typeof base === 'string' ? undefined : base;
    const stateBase = typeof base === 'string' ? base : base.stateBase;
    const write = log ?? (copy && openLog(stateBase, copy.logBaseName));
    const dir = env.MCP_FILES_DIR?.trim();
    const mb = Number(env.MCP_FILES_MAX_MB);
    return {
        ...(copy && { identity: copy, log: write }),
        downloads: dir ? resolve(dir) : downloadsIn(stateBase, copy?.downloadsFolder),
        allowed: allowedOrigins(env.MCP_FILES_ORIGINS, write),
        limits: { ...LIMITS, ...(mb > 0 ? { bytes: Math.floor(mb * 1024 * 1024) } : {}) },
        connectTimeoutMs: Number(env.MCP_FILES_CONNECT_TIMEOUT_MS) || 10000
    };
}

/**
 * Takes the secrets of a server table out of everything that is scrubbed from here on. Not what is in the
 * downloads folder's own path, such as a HOME a server is given, or in a server's name: the model has to be told
 * where a file is, and the person which server is called.
 */
export function keepSecret(table: ServerTable, downloads: string): void {
    const shown = [downloads, ...Object.keys(table.servers)];
    for (const cfg of Object.values(table.servers)) {
        const url = isHttp(cfg) && URL.canParse(cfg.url) ? new URL(cfg.url) : undefined;
        const held = [...Object.values((isHttp(cfg) ? cfg.headers : cfg.env) ?? {}), ...(url ? [url.username, url.password, ...url.searchParams.values()] : [])];
        const kept = held.filter((v) => !shown.some((s) => s.includes(v)));
        // Also as JSON writes it: a quote or a backslash in a secret is escaped there, and the plain form isn't found.
        secrets.add(...kept, ...kept.map((v) => JSON.stringify(v).slice(1, -1)).filter((v, i) => v !== kept[i]));
    }
}

/** The log, in the folder the polyfill keeps: private to the person, a few megabytes at most, with known secrets taken out. No address a file came from is ever written to it. */
export function openLog(base: string, logBaseName = PLUGIN): Log {
    const file = join(base, `${pathComponent(logBaseName)}.log`);
    try {
        mkdirSync(base, { recursive: true, mode: 0o700 });
        chmodSync(base, 0o700);
        if (existsSync(file) && statSync(file).size > 2 * 1024 * 1024) renameSync(file, `${file}.1`);
        if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600 });
        chmodSync(file, 0o600);
    } catch {
        // best effort
    }
    return (s) => {
        try {
            appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(s), 600)}\n`);
        } catch {
            // best effort
        }
    };
}

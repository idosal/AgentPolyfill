import { isAbsolute, resolve } from 'node:path';
import { copilotCopy } from '../../../core/src/bundle/copyServer.ts';
import { checkLocalPaths, pluginDeclaration, resolvePluginEntry, validPlugins, type InstalledPlugin } from './plugin-servers.ts';

import { LookupFailure, pluginListFailure, serverListFailure, warn } from './diagnostics.ts';

type Json = Record<string, unknown>;
const isTable = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,63}$/;

/** What Copilot says about one configured server (`session.rpc.mcp.listConfigured()`). */
export type Configured = { name: string; enabled: boolean; source?: string; sourcePlugin?: string; sourcePluginVersion?: string };

export type DiscoveryRpc = {
    mcp?: { listConfigured?: () => Promise<{ servers: Configured[] }> };
    plugins?: { list?: () => Promise<{ plugins: InstalledPlugin[] }>; reload?: () => Promise<unknown> };
};

// `${NAME:-default}`, `${NAME}` and `$NAME`, the forms Copilot 1.0.115 expands.
const VAR = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g;

/**
 * Expands variables from `env` as Copilot does (seen with 1.0.115):
 *   - `${NAME:-default}` takes the default when NAME is unset or empty;
 *   - `${NAME}` unset is left as written, and named in `missing`: a reference this extension can't
 *     fill is usually a token Copilot strips from extensions, so the server is left out;
 *   - `$NAME` unset is left as written, as Copilot leaves it (a URL may hold `$select`);
 *   - a default that itself holds a variable (`${A:-${B}}`) is not supported, and is named in
 *     `missing`, so the server is left out rather than reached with a half-expanded value.
 * Every value put in (a variable's or a default) goes in `used`, to be kept out of logs and tool results.
 */
export function expand(s: string, env: NodeJS.ProcessEnv, missing: Set<string>, used?: Set<string>): string {
    if (/\$\{[A-Za-z_][A-Za-z0-9_]*:-[^}]*\$/.test(s)) {
        missing.add(`${/\$\{([A-Za-z_][A-Za-z0-9_]*):-/.exec(s)![1]} (a default that holds another variable)`);
        return s;
    }
    return s.replace(VAR, (whole, braced: string | undefined, fallback: string | undefined, bare: string | undefined) => {
        const name = (braced ?? bare)!;
        const v = env[name];
        if (fallback !== undefined && !v) {
            if (fallback) used?.add(fallback);
            return fallback;
        }
        if (v === undefined) {
            if (braced !== undefined) missing.add(name);
            return whole;
        }
        // Whatever a variable held may be a secret, wherever it lands (a URL's path, an argument).
        used?.add(v);
        return v;
    });
}

const stringMap = (v: unknown): Record<string, string> | undefined => (isTable(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : undefined);

/** A server as this reader gives it: with Copilot's own list of the server's tools it offers, when the entry limits them. */
export type CopilotUpstream = (
    { command: string; args?: string[]; env?: Record<string, string>; cwd?: string } |
    { url: string; headers?: Record<string, string> }
) & { enabledTools?: string[]; pluginIdentity?: string };

/** The tools an entry's `tools` list lets Copilot offer: all of them (`*`, or no list), or only those named. */
function enabledTools(v: Json): { enabledTools?: string[] } {
    if (!Array.isArray(v.tools) || v.tools.includes('*')) return {};
    return { enabledTools: v.tools.filter((t): t is string => typeof t === 'string') };
}

/** One server's entry, with its permission and transport settings, or why it is left out. Relative `cwd` is the file's folder. */
export function parseServer(label: string, v: Json, env: NodeJS.ProcessEnv, base: string, used?: Set<string>): CopilotUpstream | { skip: string } {
    const missing = new Set<string>();
    const x = (s: string) => expand(s, env, missing, used);
    const leave = () => ({ skip: `it needs the environment variable${missing.size > 1 ? 's' : ''} ${[...missing].join(', ')}, which this extension does not have (Copilot strips sensitive variables from extensions)` });
    const type = typeof v.type === 'string' ? v.type : undefined;
    if (isTable(v.oauth) || v.auth === 'oauth') return { skip: "it signs in through Copilot, and this extension has no access to Copilot's sign-in" };
    if (typeof v.command === 'string' && (type === undefined || type === 'local' || type === 'stdio')) {
        const args = Array.isArray(v.args) ? v.args.filter((a): a is string => typeof a === 'string').map(x) : [];
        const env2 = Object.fromEntries(Object.entries(stringMap(v.env) ?? {}).map(([k, val]) => [k, x(val)]));
        const cwd = typeof v.cwd === 'string' && v.cwd ? x(v.cwd) : undefined;
        const command = x(v.command);
        if (missing.size) return leave();
        return { command, args, env: Object.keys(env2).length ? env2 : undefined, cwd: cwd ? (isAbsolute(cwd) ? cwd : resolve(base, cwd)) : undefined, ...enabledTools(v) };
    }
    if (typeof v.url === 'string') {
        if (type === 'sse') return { skip: `it is an SSE server, and the ${label} client speaks Streamable HTTP and stdio only` };
        if (type !== undefined && type !== 'http') return { skip: 'its transport is not supported (only stdio and Streamable HTTP are)' };
        const url = x(v.url);
        const headers = Object.fromEntries(Object.entries(stringMap(v.headers) ?? {}).map(([k, val]) => [k, x(val)]));
        if (missing.size) return leave();
        return { url, headers: Object.keys(headers).length ? headers : undefined, ...enabledTools(v) };
    }
    return { skip: 'its transport is not supported (only stdio and Streamable HTTP are)' };
}

export function ambiguousServer(name: string) {
    const why = `Copilot lists more than one server named ${name}, so open /mcp to check which entry is in use.`;
    warn(why);
    return why;
}

export function ambiguousNames(configured: Configured[]) {
    const seen = new Set<string>(), ambiguous = new Set<string>();
    for (const { name } of configured) {
        if (seen.has(name)) ambiguous.add(name);
        seen.add(name);
    }
    return ambiguous;
}

export function readPluginServer(label: string, row: Configured, plugins: InstalledPlugin[] | undefined,
    home: string, env: NodeJS.ProcessEnv, used: Set<string> | undefined, full?: string, declaring?: InstalledPlugin) {
    const unavailable = (why: string) => {
        if (declaring) warn(why);
        return { skip: why };
    };
    const unconfirmed = () => unavailable(`Copilot could not confirm the ${row.name} server entry for this installed plugin, so open /mcp to check its source.`);
    const matches = plugins?.filter(p => p.name === row.sourcePlugin && p.enabled === true);
    const owner = matches?.length === 1 ? matches[0] : undefined;
    if (declaring && (!owner || owner.name !== declaring.name || owner.rootPath !== declaring.rootPath ||
        owner.marketplace !== declaring.marketplace || owner.directSourceId !== declaring.directSourceId ||
        owner.version !== declaring.version)) return unconfirmed();
    if (owner && full && owner.name !== full && owner.installed !== false &&
        (!owner.source || owner.source === 'live' || owner.source === 'installed') && owner.version === row.sourcePluginVersion) {
        try {
            const raw = pluginDeclaration(row.name, owner);
            if (declaring && copilotCopy(raw?.entry)) return;
            const found = raw && resolvePluginEntry(raw, owner, home, env);
            if (found) {
                const cfg = parseServer(label, found.entry, found.env, found.root, used);
                if ('skip' in cfg) return cfg;
                if ('command' in cfg) checkLocalPaths(found.root, cfg);
                cfg.pluginIdentity = JSON.stringify([owner.id, owner.marketplace, owner.name, owner.version, found.root]);
                return cfg;
            }
        } catch (e) {
            if (e instanceof LookupFailure) return unavailable(e.message);
        }
    }
    if (declaring) return unconfirmed();
    return { skip: `the plugin ${row.sourcePlugin ?? '(unnamed)'} has no matching enabled installation or supported declaration` };
}

export async function configuredRows(rpc: DiscoveryRpc | undefined, incomplete?: () => void) {
    try {
        const rows = (await rpc?.mcp?.listConfigured?.())?.servers;
        if (Array.isArray(rows) && rows.every(row => row && typeof row === 'object')) {
            if (rows.some(row => typeof row.name !== 'string' || typeof row.enabled !== 'boolean')) incomplete?.();
            return rows;
        }
    } catch { /* The RPC error can include configuration contents. */ }
    throw serverListFailure();
}

export async function installedRows(rpc: DiscoveryRpc | undefined) {
    try {
        const rows = (await rpc?.plugins?.list?.())?.plugins;
        if (validPlugins(rows)) return rows;
    } catch { /* Only the method name is reported. */ }
    throw pluginListFailure();
}

export async function declaredServers(label: string, full: string, rpc: DiscoveryRpc | undefined, owner: InstalledPlugin,
    home: string, env: NodeJS.ProcessEnv, skipped: Record<string, string> = {},
    excluded = new Set<string>()): Promise<Record<string, CopilotUpstream>> {
    const servers: Record<string, CopilotUpstream> = Object.create(null);
    try {
        const configured = await configuredRows(rpc, () => {
            skipped['(server inventory)'] = serverListFailure().message;
            warn(skipped['(server inventory)']);
        });
        const plugins = await installedRows(rpc);
        const ambiguous = ambiguousNames(configured);
        for (const row of configured) {
            if (!row.enabled || row.source !== 'plugin' || row.sourcePlugin !== owner.name ||
                typeof row.name !== 'string' || !SERVER_NAME.test(row.name) || excluded.has(row.name)) continue;
            if (ambiguous.has(row.name)) {
                skipped[row.name] = ambiguousServer(row.name);
                continue;
            }
            const cfg = readPluginServer(label, row, plugins, home, env, undefined, full, owner);
            if (!cfg) continue;
            if ('skip' in cfg) skipped[row.name] = cfg.skip;
            else servers[row.name] = cfg;
        }
    } catch (e) {
        const why = e instanceof LookupFailure ? e.message : serverListFailure().message;
        skipped['(all servers)'] = why;
        warn(why);
        return {};
    }
    return servers;
}

// Which MCP servers to look for events on: the ones Copilot itself uses in this session.
//
// Copilot gives an extension the names of the session's servers and whether each is on
// (`session.rpc.mcp.listConfigured()`, after folder trust, `disabledMcpServers` and your
// organisation's policy), but not how to reach them. This extension opens its own connection
// to each, so it reads that from the files Copilot reads, and never reaches further:
//
//   - only a server the session lists as enabled is used, and it is read from the source Copilot
//     names for it: a server Copilot has from your user file is never taken from a project's
//     file of the same name, and project files are read only when Copilot itself uses one (it
//     reads them only in a trusted folder). When Copilot cannot say, this extension connects to
//     none: it can't judge folder trust or your organisation's policy by itself;
//   - files, later winning as in Copilot: $COPILOT_HOME/mcp-config.json (default ~/.copilot),
//     then `.mcp.json` / `.github/mcp.json` from the repository root down to the working folder
//     (a nearer file wins; a folder's `.github/mcp.json` is ignored when it has a `.mcp.json`);
//   - `$VAR`, `${VAR}` and `${VAR:-default}` in a server's command, args, env, cwd, url and
//     headers are expanded from this extension's environment, as Copilot expands them
//     (1.0.115). Copilot strips sensitive variables (GITHUB_TOKEN, say) from an extension, so a
//     server that needs one this extension lacks is left out with the reason (Copilot itself
//     would pass the reference on unexpanded);
//   - an entry's `tools` list, when it names tools rather than `*`, is the server's tools Copilot
//     offers (seen with 1.0.105), and goes with the server as `enabledTools`;
//   - a server that signs in through Copilot (OAuth, `/mcp auth`) is left alone: Copilot keeps
//     that sign-in to itself, and this extension never reads Copilot's stored credentials;
//   - plugin servers require a matching enabled installation reported by the session;
//   - servers given for one run (`--additional-mcp-config`) and the
//     built-in GitHub server are not read: they are listed as unavailable, with the reason.
//
// Narrow it with:
//   MCP_EVENTS_CONFIG   a file of your own ({"mcpServers": {...}}), used instead of Copilot's files
//                       and its list: every server in it is yours to have chosen
//   MCP_EVENTS_SERVERS  only these server names (comma-separated)
//   MCP_EVENTS_SKIP     never these server names

import { existsSync, readFileSync } from 'node:fs';
import { checkLocalPaths, pluginEntry, type InstalledPlugin } from './plugin-servers.ts';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';
import type { ServerTable, UpstreamConfig } from '../../core/src/upstream.ts';

type Json = Record<string, unknown>;
const isTable = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,63}$/;

/** Copilot's home: COPILOT_HOME, else ~/.copilot. */
export function copilotHome(env: NodeJS.ProcessEnv = process.env): string {
    return env.COPILOT_HOME?.trim() || join(env.HOME || homedir(), '.copilot');
}

/** What Copilot says about one configured server (`session.rpc.mcp.listConfigured()`). */
export type Configured = { name: string; enabled: boolean; source?: string; sourcePlugin?: string; sourcePluginVersion?: string };

/**
 * Strict JSON, as Copilot reads it, with any `//` comment lines dropped first. Only MCP server files
 * are read: mcp-config.json, a trusted project's .mcp.json or .github/mcp.json, and a file you name in
 * MCP_EVENTS_CONFIG. Never Copilot's config.json (it lists signed-in accounts), its OAuth store or the
 * keychain.
 */
function readJson(path: string): Json | undefined {
    const text = readFileSync(path, 'utf8')
        .split('\n')
        .filter((l) => !/^\s*\/\//.test(l))
        .join('\n');
    const j = JSON.parse(text) as unknown;
    return isTable(j) ? j : undefined;
}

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
export type CopilotUpstream = UpstreamConfig & { enabledTools?: string[]; pluginIdentity?: string };

/** The tools an entry's `tools` list lets Copilot offer: all of them (`*`, or no list), or only those named. */
function enabledTools(v: Json): { enabledTools?: string[] } {
    if (!Array.isArray(v.tools) || v.tools.includes('*')) return {};
    return { enabledTools: v.tools.filter((t): t is string => typeof t === 'string') };
}

/** One server's entry, as the Events client takes it, or why it is left out. Relative `cwd` is the file's folder. */
export function parseServer(v: Json, env: NodeJS.ProcessEnv, base: string, used?: Set<string>): CopilotUpstream | { skip: string } {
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
        if (type === 'sse') return { skip: 'it is an SSE server, and the Events client speaks Streamable HTTP and stdio only' };
        if (type !== undefined && type !== 'http') return { skip: `its transport (${type}) is not supported (only stdio and Streamable HTTP are)` };
        const url = x(v.url);
        const headers = Object.fromEntries(Object.entries(stringMap(v.headers) ?? {}).map(([k, val]) => [k, x(val)]));
        if (missing.size) return leave();
        return { url, headers: Object.keys(headers).length ? headers : undefined, ...enabledTools(v) };
    }
    return { skip: 'its transport is not supported (only stdio and Streamable HTTP are)' };
}

/** The repository root above `cwd` (the nearest folder with `.git`), or `cwd` itself outside git. */
function repoRoot(cwd: string): string {
    for (let d = resolve(cwd); ; d = dirname(d)) {
        if (existsSync(join(d, '.git'))) return d;
        if (d === parse(d).root) return resolve(cwd);
    }
}

/** The workspace files Copilot reads for `cwd`, farthest first, so that a nearer one wins. */
export function workspaceFiles(cwd: string): string[] {
    const root = repoRoot(cwd);
    const dirs: string[] = [];
    for (let d = resolve(cwd); ; d = dirname(d)) {
        dirs.unshift(d);
        if (d === root || d === parse(d).root) break;
    }
    const out: string[] = [];
    for (const d of dirs) {
        if (existsSync(join(d, '.mcp.json'))) out.push(join(d, '.mcp.json'));
        else if (existsSync(join(d, '.github', 'mcp.json'))) out.push(join(d, '.github', 'mcp.json'));
    }
    return out;
}

export type ReadOptions = {
    /** The session's working folder. */
    cwd?: string;
    /** What Copilot says it uses in this session; undefined when it could not say. */
    configured?: Configured[];
    plugins?: InstalledPlugin[];
    ownPlugin?: string;
    declaringPlugin?: InstalledPlugin;
};

export type CopilotServers = Omit<ServerTable, 'servers'> & {
    servers: Record<string, CopilotUpstream>;
    /** The values variables expanded to: secrets to keep out of logs and tool results. */
    expanded: string[];
};

export type DiscoveryRpc = {
    mcp?: { listConfigured?: () => Promise<{ servers: Configured[] }> };
    plugins?: { list?: () => Promise<{ plugins: InstalledPlugin[] }> };
};

export async function sessionServers(rpc: DiscoveryRpc | undefined, env: NodeJS.ProcessEnv, ownPlugin: string, log?: (s: string) => void, declaringPlugin?: InstalledPlugin) {
    const options: ReadOptions = { ownPlugin, declaringPlugin };
    if (declaringPlugin) env = { ...env, MCP_EVENTS_CONFIG: undefined };
    if (!env.MCP_EVENTS_CONFIG) {
        try {
            options.configured = (await rpc?.mcp?.listConfigured?.())?.servers;
            if (options.configured?.some(c => c.enabled && c.source === 'plugin' && c.sourcePlugin !== ownPlugin)) {
                options.plugins = (await rpc?.plugins?.list?.())?.plugins;
            }
        } catch {
            // An unavailable inventory grants no plugin servers.
        }
    }
    return { ...readCopilotServers(env, log, options), configured: options.configured };
}

/** The servers this extension may connect to, and the ones left out with their reasons. */
export function readCopilotServers(env: NodeJS.ProcessEnv = process.env, log: (s: string) => void = () => {}, o: ReadOptions = {}): CopilotServers {
    const used = new Set<string>();
    const out: CopilotServers = { servers: {}, skipped: {}, expanded: [] };
    const home = copilotHome(env);
    const cwd = o.cwd ?? process.cwd();
    if (!o.configured && !env.MCP_EVENTS_CONFIG) {
        const why = "Copilot did not say which MCP servers this session uses (session.rpc.mcp.listConfigured, in Copilot 1.0.115 and newer), so this extension connects to none: it can't judge folder trust or your organisation's policy by itself. MCP_EVENTS_CONFIG can name a servers file of your own instead";
        out.skipped['(all servers)'] = why;
        log(why);
        return out;
    }
    // name -> [entry, the folder it is relative to], by where it was read
    const user = new Map<string, [Json, string]>();
    const workspace = new Map<string, [Json, string]>();
    const take = (path: string, into: Map<string, [Json, string]>) => {
        let j: Json | undefined;
        try {
            j = existsSync(path) ? readJson(path) : undefined;
        } catch (e) {
            // Never the parser's own message: it quotes the text around the error, which may be a token.
            log(`${path} could not be read (${e instanceof SyntaxError ? 'it is not valid JSON' : 'it could not be opened'}); its servers are left out`);
            return;
        }
        const table = j?.mcpServers;
        if (!isTable(table)) return;
        for (const [name, value] of Object.entries(table)) if (SERVER_NAME.test(name) && isTable(value)) into.set(name, [value, dirname(path)]);
    };
    if (env.MCP_EVENTS_CONFIG) take(resolve(env.MCP_EVENTS_CONFIG), user);
    else if (!o.declaringPlugin) {
        take(join(home, 'mcp-config.json'), user);
        // Project files count only when Copilot says it uses a server from one: it reads them only
        // once the folder is trusted.
        if (o.configured!.some((c) => c.enabled && c.source === 'workspace')) for (const f of workspaceFiles(cwd)) take(f, workspace);
    }

    const add = (name: string, entry: Json, base: string) => {
        const r = parseServer(entry, env, base, used);
        if ('skip' in r) out.skipped[name] = r.skip;
        else out.servers[name] = r;
    };
    if (o.configured && !env.MCP_EVENTS_CONFIG) {
        const seen = new Set<string>();
        const ambiguous = new Set<string>();
        for (const c of o.configured) {
            if (seen.has(c.name)) ambiguous.add(c.name);
            seen.add(c.name);
        }
        for (const c of o.configured) {
            if (o.declaringPlugin && (c.source !== 'plugin' || c.sourcePlugin !== o.declaringPlugin.name)) continue;
            if (ambiguous.has(c.name)) continue;
            if (!SERVER_NAME.test(c.name)) continue;
            if (!c.enabled) continue;
            if (c.source === 'builtin') continue;
            if (c.source === 'plugin') {
                const matches = o.plugins?.filter(p => p.name === c.sourcePlugin && p.enabled === true);
                const owner = matches?.length === 1 ? matches[0] : undefined;
                if (o.declaringPlugin && (!owner || owner.rootPath !== o.declaringPlugin.rootPath ||
                    owner.marketplace !== o.declaringPlugin.marketplace || owner.directSourceId !== o.declaringPlugin.directSourceId ||
                    owner.version !== o.declaringPlugin.version)) continue;
                let reason = `the plugin ${c.sourcePlugin ?? '(unnamed)'} has no matching enabled installation or supported declaration`;
                if (owner && o.ownPlugin && owner.name !== o.ownPlugin && owner.installed !== false &&
                    (!owner.source || owner.source === 'live' || owner.source === 'installed') &&
                    owner.version === c.sourcePluginVersion) {
                    try {
                        const found = pluginEntry(c.name, owner, home, env);
                        if (found) {
                            const cfg = parseServer(found.entry, found.env, found.root, used);
                            if ('skip' in cfg) reason = cfg.skip;
                            else {
                                if ('command' in cfg) checkLocalPaths(found.root, cfg);
                                cfg.pluginIdentity = JSON.stringify([owner.id, owner.marketplace, owner.name, owner.version, found.root]);
                                out.servers[c.name] = cfg;
                                continue;
                            }
                        }
                    } catch {
                        // Invalid, missing or outside the installed root. Never log declaration contents.
                    }
                }
                out.skipped[c.name] = reason;
                continue;
            }
            // From where Copilot has it, and nowhere else: a project file can't stand in for your own.
            const f = c.source === 'workspace' ? workspace.get(c.name) : c.source === 'user' || c.source === undefined ? user.get(c.name) : undefined;
            if (!f) {
                out.skipped[c.name] = c.source === 'managed' ? 'your organisation provides it, and this extension cannot read its configuration' : 'Copilot uses it, but it is not in mcp-config.json or a workspace file (given for one run with --additional-mcp-config?), so this extension cannot see how to reach it';
                continue;
            }
            add(c.name, f[0], f[1]);
        }
    } else {
        // MCP_EVENTS_CONFIG: a file of your own, every server in it.
        for (const [name, [entry, base]] of user) add(name, entry, base);
    }

    const only = env.MCP_EVENTS_SERVERS?.split(',').map((s) => s.trim()).filter(Boolean);
    const skip = new Set(env.MCP_EVENTS_SKIP?.split(',').map((s) => s.trim()).filter(Boolean) ?? []);
    for (const name of Object.keys(out.servers)) {
        if ((only && !only.includes(name)) || skip.has(name)) {
            delete out.servers[name];
            out.skipped[name] = 'excluded by MCP_EVENTS_SERVERS / MCP_EVENTS_SKIP';
        }
    }
    out.expanded = [...used];
    return out;
}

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
import type { InstalledPlugin } from './plugin-servers.ts';
import { eventsFamily } from './events-family.ts';
import { ambiguousNames, ambiguousServer, configuredRows, installedRows, parseServer as parseEntry, readPluginServer, SERVER_NAME, type Configured, type DiscoveryRpc } from './bundle-kit/servers.ts';
import { copilotHome } from './bundle-kit/host.ts';
import { dirname, join, parse, resolve } from 'node:path';
import type { ServerTable, UpstreamConfig } from '../../core/src/upstream.ts';

export { expand, type Configured, type DiscoveryRpc } from './bundle-kit/servers.ts';
export { copilotHome };
import { LookupFailure, serverListFailure, warn } from './bundle-kit/diagnostics.ts';

type Json = Record<string, unknown>;
const isTable = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export type CopilotUpstream = UpstreamConfig & { enabledTools?: string[]; pluginIdentity?: string };
export function parseServer(v: Json, env: NodeJS.ProcessEnv, base: string, used?: Set<string>): CopilotUpstream | { skip: string } {
    return parseEntry(eventsFamily.label, v, env, base, used);
}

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

export async function sessionServers(rpc: DiscoveryRpc | undefined, env: NodeJS.ProcessEnv, ownPlugin: string, log?: (s: string) => void, declaringPlugin?: InstalledPlugin) {
    const options: ReadOptions = { ownPlugin, declaringPlugin };
    if (declaringPlugin) env = { ...env, MCP_EVENTS_CONFIG: undefined };
    let incomplete = false;
    if (!env.MCP_EVENTS_CONFIG) {
        try {
            options.configured = declaringPlugin ? await configuredRows(rpc, () => { incomplete = true; }) :
                (await rpc?.mcp?.listConfigured?.())?.servers;
            if (options.configured?.some(c => c.enabled && c.source === 'plugin' && c.sourcePlugin !== ownPlugin)) {
                options.plugins = declaringPlugin ? await installedRows(rpc) : (await rpc?.plugins?.list?.())?.plugins;
            }
        } catch (e) {
            if (declaringPlugin && e instanceof LookupFailure) {
                warn(e.message);
                return { servers: {} as CopilotServers['servers'], skipped: { '(all servers)': e.message },
                    expanded: [], configured: options.configured };
            }
        }
    }
    const table = readCopilotServers(env, log, options);
    if (incomplete) {
        table.skipped['(server inventory)'] = serverListFailure().message;
        warn(table.skipped['(server inventory)']);
    }
    return { ...table, configured: options.configured };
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
        const ambiguous = ambiguousNames(o.configured);
        for (const c of o.configured) {
            if (o.declaringPlugin && (c.source !== 'plugin' || c.sourcePlugin !== o.declaringPlugin.name)) continue;
            if (typeof c.name !== 'string' || !SERVER_NAME.test(c.name)) continue;
            if (ambiguous.has(c.name)) {
                if (o.declaringPlugin && c.enabled) out.skipped[c.name] = ambiguousServer(c.name);
                continue;
            }
            if (!c.enabled) continue;
            if (c.source === 'builtin') continue;
            if (c.source === 'plugin') {
                const result = readPluginServer(eventsFamily.label, c, o.plugins, home, env, used, o.ownPlugin, o.declaringPlugin);
                if (result && 'skip' in result) out.skipped[c.name] = result.skip;
                else if (result) out.servers[c.name] = result;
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

// Which MCP servers to look for files on: the ones in Codex's own configuration, read by the Tasks
// plugin's reader under its rules (polyfills/tasks/codex/src/codex-config.ts): never a server Codex has
// switched off or signs in to itself, and none at all where an organisation manages Codex.
//
// Narrow it with:
//   MCP_FILES_CONFIG   a file of your own, TOML ([mcp_servers.*]) or JSON ({"mcpServers": {...}}),
//                      used instead of config.toml
//   MCP_FILES_SERVERS  only these server names (comma-separated)
//   MCP_FILES_SKIP     never these server names

import { resolve } from 'node:path';
import { pluginServers } from './plugin-inventory.ts';
import { isHttp, type ServerTable } from '../../../tasks/core/src/upstream.ts';
import { readCodexServers, type ReadOptions as TasksReadOptions } from '../../../tasks/codex/src/codex-config.ts';

type ReadOptions = Pick<TasksReadOptions, 'managedFiles' | 'systemFiles'> & { httpRows?: unknown[] };

/** This plugin's own MCP server, if someone listed it in config.toml by hand: connecting to it would loop. */
const SELF = /(?:mcp-files[^\\/]*(?:[\\/][^\\/]+){0,3}[\\/]dist[\\/]helper\.js|[\\/]files[\\/]codex[\\/](?:plugin[\\/]dist[\\/]helper\.js|src[\\/]helper\.ts))$/;

export function codexServers(env: NodeJS.ProcessEnv, log: (s: string) => void = () => {}, o: ReadOptions = {}): ServerTable {
    const named = { ...env, MCP_TASKS_CONFIG: env.MCP_FILES_CONFIG, MCP_TASKS_SERVERS: env.MCP_FILES_SERVERS, MCP_TASKS_SKIP: env.MCP_FILES_SKIP };
    // The shared reader also sees three Files settings under their Tasks aliases.
    const pluginSettings = /^(?:MCP_FILES_|CODEX_HOME$|MCP_TASKS_(?:CONFIG|SERVERS|SKIP)$)/i;
    const { servers, skipped } = readCodexServers(named, log, { ...o, pluginServers: (home, env, personal) => pluginServers(home, env, personal, o.httpRows), pluginSettings });
    const out: ServerTable = { servers: {}, skipped };
    for (const [name, why] of Object.entries(skipped)) {
        if (why === 'excluded by MCP_TASKS_SERVERS / MCP_TASKS_SKIP') out.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
    }
    const missing = missingVars(named, o);
    for (const [name, cfg] of Object.entries(servers)) {
        if (!isHttp(cfg) && [cfg.command, ...(cfg.args ?? [])].some(a => SELF.test(a) || (cfg.cwd && SELF.test(resolve(cfg.cwd, a))))) continue;
        const vars = missing(name).filter((v) => isHttp(cfg) || cfg.env?.[v] === undefined);
        if (vars.length) out.skipped[name] = `it takes ${vars.join(', ')} from your environment, which Codex does not pass to this plugin; put ${vars.length > 1 ? 'them' : 'it'} in the server's own env table, or leave ${vars.length > 1 ? 'them' : 'it'} out of its env_vars`;
        else out.servers[name] = cfg;
    }
    return out;
}

/**
 * The variables a local server takes from Codex's environment (`env_vars`) that this helper doesn't have.
 * Started without one, the server could run as another account than it does in Codex. The reader leaves them
 * out, so it reads once more from an environment that has them all.
 */
function missingVars(env: NodeJS.ProcessEnv, o: ReadOptions): (name: string) => string[] {
    const MISSING = '\0missing';
    const full = new Proxy(env, { get: (e, k) => Reflect.get(e, k) ?? (typeof k === 'string' && !/^(?:MCP_TASKS_|CODEX_HOME$|HOME$|PROGRAMDATA$)/i.test(k) ? MISSING : undefined) });
    const { servers } = readCodexServers(full, undefined, o);
    return (name) => {
        const cfg = servers[name];
        return cfg && !isHttp(cfg) ? Object.entries(cfg.env ?? {}).flatMap(([k, v]) => (v === MISSING ? [k] : [])) : [];
    };
}

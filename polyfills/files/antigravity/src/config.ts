import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { pluginServers } from '../../../events/antigravity/src/plugin-servers.ts';
import { object, serverTable } from './server-table.ts';

/** The file Antigravity keeps your MCP servers in. */
export const configPath = (env: NodeJS.ProcessEnv = process.env) => join(env.HOME || homedir(), '.gemini', 'config', 'mcp_config.json');

export function readServers(env: NodeJS.ProcessEnv = process.env): ServerTable {
    const file = env.MCP_FILES_CONFIG ? resolve(env.MCP_FILES_CONFIG) : configPath(env);
    const out: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    let servers: unknown;
    try {
        const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
        if (!object(raw)) throw Error();
        servers = raw.mcpServers;
    } catch (e) {
        // A parser's message can quote a credential: it isn't repeated.
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
            out.skipped['(all servers)'] = 'mcp_config.json could not be read as JSON; no server was used';
            return out;
        }
    }
    if (servers === undefined) servers = {};
    if (!object(servers)) {
        out.skipped['(all servers)'] = 'mcpServers in mcp_config.json is not an object; no server was used';
        return out;
    }
    const plugins = env.MCP_FILES_CONFIG || env.MCP_FILES_PLUGINS === 'off' ? {} : pluginServers(file, servers, 'mcp-files', env);
    return serverTable(file, env, servers, plugins);
}

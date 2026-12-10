// Which MCP servers to look for files on: the ones in Antigravity's personal MCP configuration,
// ~/.gemini/config/mcp_config.json, read under the rules the Events plugin for Antigravity reads it by
// (polyfills/events/antigravity/src/config.ts). Never Antigravity's OAuth store or other credentials.
//
//   - a server that is `disabled`, or signs in through Antigravity (`authProviderType`, `oauth`), is left alone;
//   - local `command`, `args`, `env` and `cwd` (relative to the file's folder), and remote `serverUrl` or `url`
//     with plain `headers`. Values are literal: Antigravity documents no `${VAR}` expansion;
//   - `enabledTools` and `disabledTools` limit the server's tools, as they do in Antigravity;
//   - servers other plugins bring aren't read, and neither is this plugin itself.
//
// Narrow it with MCP_FILES_CONFIG (a file of your own, used instead), MCP_FILES_SERVERS and MCP_FILES_SKIP.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is Record<string, string> => object(v) && Object.values(v).every((x) => typeof x === 'string');
const SELF = /(?:mcp-files|files[/\\]antigravity).*[/\\](?:server\.mjs|main\.ts)$/;

const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
/** The server's tools Antigravity offers: `enabledTools` (only these) and `disabledTools` (never these). */
function tools(v: Record<string, unknown>): { enabledTools?: string[]; disabledTools?: string[] } {
    const [enabled, disabled] = [names(v.enabledTools), names(v.disabledTools)];
    // An empty allowlist sets nothing (Antigravity hides the server's other tools only "when set").
    return { ...(enabled?.length ? { enabledTools: enabled } : {}), ...(disabled?.length ? { disabledTools: disabled } : {}) };
}

/** The file Antigravity keeps your MCP servers in. */
export const configPath = (env: NodeJS.ProcessEnv = process.env) => join(env.HOME || homedir(), '.gemini', 'config', 'mcp_config.json');

export function readServers(env: NodeJS.ProcessEnv = process.env): ServerTable {
    const file = env.MCP_FILES_CONFIG ? resolve(env.MCP_FILES_CONFIG) : configPath(env);
    const out: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    let servers: unknown;
    try {
        servers = (JSON.parse(readFileSync(file, 'utf8')) as { mcpServers?: unknown }).mcpServers;
    } catch (e) {
        // A parser's message can quote a credential: it isn't repeated.
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return out;
        out.skipped['(all servers)'] = 'mcp_config.json could not be read as JSON; no server was used';
        return out;
    }
    if (servers === undefined) return out;
    if (!object(servers)) {
        out.skipped['(all servers)'] = 'mcpServers in mcp_config.json is not an object; no server was used';
        return out;
    }
    const names = (list: string | undefined) => list?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    const [only, skip] = [names(env.MCP_FILES_SERVERS), names(env.MCP_FILES_SKIP)];
    for (const [name, v] of Object.entries(servers)) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,63}$/.test(name)) continue;
        const omit = (why: string) => (out.skipped[name] = why);
        if (!object(v)) omit('its configuration is not an object');
        else if (/^mcp[-_]files(?:$|[_-])/.test(name)) omit('this is the Files plugin itself');
        else if (v.disabled === true) omit('it is switched off in Antigravity (disabled: true)');
        else if ('authProviderType' in v || 'oauth' in v) omit("it signs in through Antigravity, and mcp-files can't use Antigravity's sign-in");
        else if ((only.length && !only.includes(name)) || skip.includes(name)) omit('excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP');
        else if (typeof v.command === 'string' && v.command.trim()) {
            if ((v.args !== undefined && (!Array.isArray(v.args) || !v.args.every((a) => typeof a === 'string'))) || (v.env !== undefined && !strings(v.env)) || (v.cwd !== undefined && typeof v.cwd !== 'string')) {
                omit('its args, env or cwd are not in the documented form');
                continue;
            }
            const args = (v.args ?? []) as string[];
            if ([v.command, ...args].some((a) => SELF.test(a) || a === process.argv[1])) {
                omit('this is the Files plugin itself');
                continue;
            }
            out.servers[name] = { command: v.command, args, ...(v.env ? { env: v.env } : {}), ...(v.cwd ? { cwd: resolve(dirname(file), v.cwd as string) } : {}), ...tools(v) };
        } else if (typeof (v.serverUrl ?? v.url) === 'string') {
            const url = (v.serverUrl ?? v.url) as string;
            if (!URL.canParse(url) || !['http:', 'https:'].includes(new URL(url).protocol)) omit('its URL is not an HTTP or HTTPS address');
            else if (v.headers !== undefined && !strings(v.headers)) omit('its headers are not plain text values');
            else out.servers[name] = { url, ...(v.headers ? { headers: v.headers } : {}), ...tools(v) };
        } else omit('its transport is not supported (only stdio and Streamable HTTP are)');
    }
    return out;
}

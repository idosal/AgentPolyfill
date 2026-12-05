// What the plugin's MCP server and its hooks share in Muse: the plugin's id and server, the session, the folder
// Muse gives the plugin, its settings, and the servers the person selected for it.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { findMuse, museManaged, readMuseSettings, serverChoice, serverEnabled } from '../../../events/muse/src/muse-config.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';

export const PLUGIN_ID = 'mcp-files';
export const SERVER_ID = 'files';
/** call_file_tool, as Muse names it to the model and to hooks. */
export const CALL_TOOL = 'mcp__plugin_mcp_files_files__call_file_tool';
const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sessionOf = (v: unknown): string | undefined => (typeof v === 'string' && SESSION.test(v.trim()) ? v.trim().toLowerCase() : undefined);

/** The folder Muse gives the plugin (removed with `muse plugins remove --delete-data`). */
export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
    if (env.MUSE_PLUGIN_DATA_DIR && isAbsolute(env.MUSE_PLUGIN_DATA_DIR)) return env.MUSE_PLUGIN_DATA_DIR;
    const data = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : join(env.HOME || homedir(), '.local', 'share');
    return join(data, 'muse', 'plugins', 'data', PLUGIN_ID);
}

/**
 * The settings: Muse passes a plugin none of the person's environment, so MCP_FILES_* settings are strings in
 * settings.json in the plugin's folder, under what the environment already has. One that can't be read turns the
 * plugin off.
 */
export function withSettings(env: NodeJS.ProcessEnv, base: string): NodeJS.ProcessEnv {
    const file = join(base, 'settings.json');
    try {
        const j = JSON.parse(readFileSync(file, 'utf8')) as unknown;
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('an object is needed');
        const out = { ...env };
        for (const [k, v] of Object.entries(j)) if (/^MCP_FILES_(OFF|DIR|MAX_MB|ORIGINS|SKIP|CONNECT_TIMEOUT_MS)$/.test(k) && typeof v === 'string' && out[k] === undefined) out[k] = v;
        return out;
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return env;
        return { ...env, MCP_FILES_OFF: '1' };
    }
}

/** Whether the person has the plugin's server turned on in Muse. */
export const enabled = (env: NodeJS.ProcessEnv) => serverEnabled(env, env.MUSE_PLUGIN_ID || PLUGIN_ID, SERVER_ID);

export const managedPolicy = (env: NodeJS.ProcessEnv) => museManaged(findMuse(env), env);

/**
 * The servers to look for files on: every connection in Muse's user settings, or, where the person named some for
 * this plugin (muse-servers.json in its folder, written by tools/muse-grok/select-muse-sources.mjs), only those,
 * under the Events reader's rules. None where an organisation manages Muse.
 */
export function readServers(env: NodeJS.ProcessEnv, log: (s: string) => void, managed: string | undefined): ServerTable {
    const skip = env.MCP_FILES_SKIP?.split(',').map((s) => s.trim()).filter(Boolean);
    const self = (arg: string) => /[\\/](?:mcp-files[^\\/]*|files[\\/]muse)(?:[\\/][^\\/]+){0,3}[\\/](?:dist[\\/]server\.mjs|src[\\/]server\.ts)$/.test(arg);
    const { servers, skipped } = readMuseSettings(env, { ...serverChoice(env), skip, isSelf: self, log, managed });
    return { servers, skipped: Object.fromEntries(Object.entries(skipped).map(([k, v]) => [k, v.replace('this plugin', 'mcp-files')])) };
}

import { dirname, resolve } from 'node:path';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';

export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is Record<string, string> => object(v) && Object.values(v).every((x) => typeof x === 'string');
const SELF = /(?:mcp-files|files[/\\]antigravity).*[/\\](?:server\.mjs|main\.ts)$/;

const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
/** The server's tools Antigravity offers: `enabledTools` (only these) and `disabledTools` (never these). */
function tools(v: Record<string, unknown>): { enabledTools?: string[]; disabledTools?: string[] } {
    const [enabled, disabled] = [names(v.enabledTools), names(v.disabledTools)];
    // An empty allowlist sets nothing (Antigravity hides the server's other tools only "when set").
    return { ...(enabled?.length ? { enabledTools: enabled } : {}), ...(disabled?.length ? { disabledTools: disabled } : {}) };
}

/** The bundle supplies only the portable declarations authorized by the host kit. */
export function serverTable(file: string, env: NodeJS.ProcessEnv, servers: Record<string, unknown>, plugins: Record<string, unknown>): ServerTable {
    const out: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    const names = (list: string | undefined) => list?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    const [only, skip] = [names(env.MCP_FILES_SERVERS), names(env.MCP_FILES_SKIP)];
    for (const [name, v] of Object.entries({ ...plugins, ...servers })) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,63}$/.test(name)) continue;
        const omit = (why: string) => (out.skipped[name] = why);
        if (!object(v)) omit('its configuration is not an object');
        else if (!Object.hasOwn(plugins, name) && /^mcp[-_]files(?:$|[_-])/.test(name)) omit('this is the Files plugin itself');
        else if (v.disabled === true) omit('it is switched off in Antigravity (disabled: true)');
        else if ('authProviderType' in v || 'oauth' in v) omit("it signs in through Antigravity, and mcp-files can't use Antigravity's sign-in");
        else if ((only.length && !only.includes(name)) || skip.includes(name)) omit('excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP');
        else if (typeof v.command === 'string' && v.command.trim()) {
            if ((v.args !== undefined && (!Array.isArray(v.args) || !v.args.every((a) => typeof a === 'string'))) || (v.env !== undefined && !strings(v.env)) || (v.cwd !== undefined && typeof v.cwd !== 'string')) {
                omit('its args, env or cwd are not in the documented form');
                continue;
            }
            const args = (v.args ?? []) as string[];
            if (!Object.hasOwn(plugins, name) && [v.command, ...args].some((a) => SELF.test(a) || a === process.argv[1])) {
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

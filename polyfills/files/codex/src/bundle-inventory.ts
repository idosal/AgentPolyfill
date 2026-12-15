import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createBundleKit, defineFamily, type BundleMember, type BundlePlan } from '../../../events/codex/src/bundle-kit/index.ts';
import { parseServer, readCodexServers } from '../../../tasks/codex/src/codex-config.ts';
import { helperEnvironment } from '../../../tasks/core/src/headers-helper.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { codexCommand, personalCopy, transportFor } from './plugin-inventory.ts';

export const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    marker: 'mcp-files-codex', askDefault: false, names: { choices: 'bundled-files', claims: 'files-claims' }
});
export const kit = createBundleKit(family, {
    findCodex(env) {
        const bin = codexCommand(env);
        return bin && { command: bin[0]!, args: bin.slice(1) };
    },
    launcherEnv: [...Object.keys(helperEnvironment()), 'MCP_FILES_OFF', 'MCP_FILES_SERVERS', 'MCP_FILES_SKIP', 'MCP_FILES_MAX_MB', 'MCP_FILES_ORIGINS', 'MCP_FILES_CONNECT_TIMEOUT_MS'],
    directChoiceVersion: '0.1.3'
});

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const list = (v?: string) => v?.split(',').map(s => s.trim()).filter(Boolean);

export const { memberEnvironment } = kit;

export async function memberInventory(plan: BundlePlan, thread?: string, startup?: Parameters<typeof kit.accountElection>[3]) {
    return plan.sessionRows!(thread, startup);
}

/** The kit establishes ownership. Files additionally needs the effective tool allow/deny lists from mcp get. */
export function memberTable(hostEnv: NodeJS.ProcessEnv, env: NodeJS.ProcessEnv, member: BundleMember, inventory: Awaited<ReturnType<typeof memberInventory>>): ServerTable {
    const out: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    const command = codexCommand(hostEnv);
    if (!command) return out;
    const only = list(env.MCP_FILES_SERVERS), skip = list(env.MCP_FILES_SKIP);
    const deadline = Date.now() + 5000;
    // Use the full adapter's configuration and managed-policy checks. Only the callback contributes to the copy's table.
    readCodexServers({ ...hostEnv, MCP_TASKS_CONFIG: undefined }, undefined, {
        pluginServers(home, _, personal) {
            const root = realpathSync(home);
            if (dirname(member.root) !== join(root, 'plugins/cache', member.id.slice(member.name.length + 1), member.name)) return {};
            const found = kit.pluginServers(root, hostEnv, personal, member, inventory.rows, undefined, env);
            for (const name of Object.keys(found)) {
                const declaration = member.servers[name];
                if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:@-]{0,63}$/.test(name) || Object.hasOwn(Object.prototype, name) || !object(declaration)) continue;
                const expected = transportFor({ root: member.root, declaration }, env);
                if (!expected || personalCopy(personal, expected, root)) continue;
                if ((only && !only.includes(name)) || skip?.includes(name)) {
                    out.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
                    continue;
                }
                const timeout = deadline - Date.now();
                if (timeout <= 0) break;
                try {
                    if (inventory.named && !inventory.named.has(name)) continue;
                    const row = inventory.named?.get(name) ?? JSON.parse(execFileSync(command[0]!, [...command.slice(1), 'mcp', 'get', name, '--json'], {
                        env: hostEnv, cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024, timeout, killSignal: 'SIGKILL', windowsHide: true
                    }));
                    if (!object(row) || row.name !== name || row.enabled !== true || row.disabled_reason !== null || !object(row.transport)) continue;
                    let effective = row.transport;
                    if (effective.type === 'stdio') {
                        if (typeof effective.cwd !== 'string') continue;
                        effective = { ...effective, cwd: realpathSync(effective.cwd), env: effective.env ?? {} };
                    }
                    if (!isDeepStrictEqual(effective, expected) || ![row.enabled_tools, row.disabled_tools].every(v => v === null || strings(v))) continue;
                    const cfg = parseServer(name, { ...declaration, ...(expected.type === 'stdio' && { cwd: expected.cwd }),
                        enabled_tools: row.enabled_tools, disabled_tools: row.disabled_tools }, env, root, /^(?:MCP_FILES_|CODEX_HOME$)/i);
                    if (cfg && 'skip' in cfg) out.skipped[name] = cfg.skip;
                    else if (cfg) out.servers[name] = cfg;
                } catch { /* No effective tool policy, no connection. */ }
            }
            return {};
        }
    });
    return out;
}

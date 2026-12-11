// Codex lists effective transports and reports each server's effective tool policy separately.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createBundleKit, defineFamily, type BundleMember, type BundlePlan } from '../../../events/codex/src/bundle-kit/index.ts';
import { mergeServerTables } from '../../core/src/upstream.ts';
import { readCodexServers } from './codex-config.ts';
import { personalCopy, transportFor } from './plugin-inventory.ts';
import { findCodex } from './waker.ts';

const controls = ['MCP_TASKS_CODEX_BIN', 'MCP_TASKS_CODEX_REMOTE', 'MCP_TASKS_MIN_POLL_MS', 'MCP_TASKS_CONNECT_TIMEOUT_MS',
    'MCP_TASKS_WAKE_GAP_S', 'MCP_TASKS_WAKES_PER_HOUR', 'MCP_TASKS_SKIP', 'MCP_TASKS_SERVERS',
    'USER', 'LOGNAME', 'SHELL', 'TERM', 'USERPROFILE', 'SYSTEMROOT', 'APPDATA', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH',
    'LOCALAPPDATA', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432',
    'SYSTEMDRIVE', 'TEMP', 'USERNAME', 'WINDIR'];

export const kit = createBundleKit(defineFamily({
    id: 'tasks', key: 'tasks', label: 'Tasks', full: 'mcp-tasks', off: 'MCP_TASKS_OFF', marker: 'mcp-tasks-codex',
    askDefault: false, names: { choices: 'bundled-tasks', claims: 'tasks-claims' }
}), { findCodex, launcherEnv: controls, directChoiceVersion: '0.1.4' });

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const toolList = (v: unknown) => v === null || (Array.isArray(v) && v.every(tool => typeof tool === 'string'));
const launcher = (p: BundleMember) => p.servers[p.name + '-tasks'] as { env?: Record<string, string>; env_vars?: string[] };

function credentials(env: NodeJS.ProcessEnv, owner: BundleMember, member: BundleMember): NodeJS.ProcessEnv {
    if (owner.id === member.id) return env;
    const source = launcher(member);
    const forwarded = (source.env_vars ?? []).filter(key => !Object.hasOwn(launcher(owner).env ?? {}, key));
    return { ...Object.fromEntries(forwarded.map(key => [key, env[key]])), ...source.env };
}

// A peer's private literals are visible to its own server, including when the
// serving launcher did not inherit them. HTTP origin checks still run Codex as the leader.
function declarations(home: string, env: NodeJS.ProcessEnv, vars: NodeJS.ProcessEnv, personal: Json, plan: BundlePlan, member: BundleMember) {
    if (member.id === plan.owner.id) return kit.pluginServers(home, env, personal, member, plan.rows);
    const rows = plan.rows ?? [];
    const stdio = (row: unknown) => object(row) && object(row.transport) && row.transport.type === 'stdio';
    return {
        ...kit.pluginServers(home, vars, personal, member, rows.filter(stdio)),
        ...kit.pluginServers(home, env, personal, member, rows.filter(row => !stdio(row)))
    };
}

function policy(name: string, expected: Json, env: NodeJS.ProcessEnv, home: string, deadline: number) {
    const bin = findCodex(env);
    const timeout = deadline - Date.now();
    if (!bin || timeout <= 0) return;
    try {
        const row = JSON.parse(execFileSync(bin.command, [...bin.args, 'mcp', 'get', name, '--json'], {
            encoding: 'utf8', env, cwd: home, timeout, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true
        }));
        if (row.name !== name || row.enabled !== true || row.disabled_reason !== null || !object(row.transport) ||
            !toolList(row.enabled_tools) || !toolList(row.disabled_tools)) return;
        const t = row.transport;
        if (t.type === 'stdio' && (typeof t.cwd !== 'string' || !isAbsolute(t.cwd))) return;
        const effective = t.type === 'stdio' ? { ...t, env: t.env ?? {}, cwd: realpathSync.native(t.cwd) } : t;
        if (isDeepStrictEqual(effective, expected)) return { enabled_tools: row.enabled_tools, disabled_tools: row.disabled_tools };
    } catch { /* Codex could not verify this server's tool rules. */ }
}

export function membersTable(home: string, env: NodeJS.ProcessEnv, plan: BundlePlan, members: BundleMember[]) {
    const deadline = Date.now() + 10_000;
    return mergeServerTables(members.map(member => {
        const vars = credentials(env, plan.owner, member);
        const names = new Set<string>();
        // The full adapter's configuration reader applies managed settings, exclusions and secret handling.
        // Only entries selected by the owner inventory below may leave this function.
        const table = readCodexServers({ ...vars, CODEX_HOME: home, MCP_TASKS_CONFIG: undefined }, undefined, {
            pluginServers(_home, _env, personal) {
                const found = declarations(home, env, vars, personal, plan, member);
                const allowed: Json = Object.create(null);
                for (const [name, value] of Object.entries(found)) {
                    const declaration = member.servers[name];
                    if (Object.hasOwn(Object.prototype, name) || !object(value) || !object(declaration)) continue;
                    const expected = transportFor({ root: member.root, declaration }, vars);
                    if (!expected || personalCopy(personal, expected, home)) continue;
                    const rules = policy(name, expected, env, home, deadline);
                    if (!rules) continue;
                    names.add(name);
                    allowed[name] = { ...value, ...rules };
                }
                return allowed;
            }
        });
        return { owner: member.name, table: {
            servers: Object.fromEntries(Object.entries(table.servers).filter(([key]) => names.has(key))),
            skipped: Object.fromEntries(Object.entries(table.skipped).filter(([key]) => names.has(key)))
        } };
    }));
}

import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { ServerTable } from '../../core/src/upstream.ts';
import { bundlePolicy } from './bundle-policy.ts';
import { applyPluginSettings, isSelf, museSession } from './muse.ts';
import {
    findMuse,
    museConfigDir,
    museManaged,
    parseMuseServer,
    projectOverrides,
    sameTarget,
    serverChoice
} from './muse-config.ts';
import { declaration, inspectPlugins, isBundleServer, museProfileEnvironment } from './plugin-servers.ts';
import { VERSION } from './version.ts';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const namespace = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');
export type Member = {
    owner: string;
    version: string;
    permitted: boolean;
    combine: boolean;
    ask: boolean;
    base: string;
    root: string;
    table: ServerTable & { pluginNames: string[] };
};

export function inventory(env: NodeJS.ProcessEnv, executable: string) {
    const owner = env.MUSE_PLUGIN_ID,
        data = env.MUSE_PLUGIN_DATA_DIR,
        session = museSession(env);
    if (!owner || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !data || !isAbsolute(data) || !session) return;
    const plugins = dirname(dirname(data));
    if (basename(plugins) !== 'plugins' || basename(dirname(plugins)) !== 'muse' || data !== join(plugins, 'data', owner)) return;
    const full = 'mcp-event-monitor';
    const fullData = join(dirname(data), full);
    const settings = { ...env };
    applyPluginSettings(settings, fullData);
    if (settings.MCP_EVENTS_OFF === '1') return;
    const config = museConfigDir(env);
    const muse = findMuse(env);
    if (!muse) return;
    const hostEnv = museProfileEnvironment(env, dirname(config), plugins);
    function host(args: string[]) {
        const r = spawnSync(muse!, [...args, '--json'], {
            env: hostEnv,
            encoding: 'utf8',
            timeout: 3000,
            maxBuffer: 4 * 1024 * 1024
        });
        if (r.status !== 0) throw Error('Muse inventory unavailable.');
        return JSON.parse(r.stdout);
    }
    const installed = host(['plugins', 'list']).plugins;
    if (
        !Array.isArray(installed) ||
        !installed.every((r) => typeof r?.record?.id === 'string' && typeof r.record.enabled === 'boolean')
    )
        return;
    if (installed.some((r) => r.record.id === full && r.record.enabled)) return;
    const approved = JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8'));
    if (!object(approved) || !object(approved.runtime_capabilities) || (approved.mcpServers && approved.mcp_servers)) return;
    const personal = approved.mcpServers ?? approved.mcp_servers ?? {};
    if (!object(personal)) return;
    const overrides = projectOverrides(process.cwd());
    if (!overrides || museManaged(muse, hostEnv)) return;
    const active = installed.filter(
        (r) =>
            /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(r.record.id) && r.active === true && r.valid === true && r.record.enabled === true
    );
    const names = new Map<string, Set<string>>();
    function record(name: string) {
        const n = namespace(name);
        if (!names.has(n)) names.set(n, new Set());
        names.get(n)!.add(name);
    }
    Object.keys(personal).forEach(record);
    overrides.forEach(record);
    const approvals = approved.runtime_capabilities;
    const candidates: string[] = [];
    for (const row of active) {
        const caps = row.plugin?.capabilities?.mcp_servers;
        if (!Array.isArray(caps)) continue;
        for (const cap of caps) {
            if (!object(cap) || typeof cap.id !== 'string') continue;
            const approval = approvals['plugin:' + row.record.id + ':mcp_server:' + cap.id];
            if (object(approval) && approval.enabled === true) record('plugin:' + row.record.id + ':' + cap.id);
        }
        if (caps.some((cap) => object(cap) && isBundleServer(cap))) candidates.push(row.record.id);
    }
    const rows = inspectPlugins(env, muse, dirname(config), plugins, candidates, approvals);
    const globalSelection = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: fullData }).only;
    const members: Member[] = [];
    let interactive: boolean | undefined;
    function terminal() {
        if (interactive === undefined) {
            try { interactive = host(['sessions']).sessions?.some((r: Json) => r.sessionId === session && r.openedBy === 'tui') === true; }
            catch { interactive = false; }
        }
        return interactive;
    }
    for (const row of rows) {
        try {
            const launcher = row.servers.find(isBundleServer);
            if (
                !launcher ||
                !Array.isArray(launcher.command) ||
                launcher.command.length !== 3 ||
                names.get(namespace('plugin:' + row.owner + ':events-copy'))?.size !== 1 ||
                overrides.includes('plugin:' + row.owner + ':events-copy') ||
                Object.hasOwn(personal, 'plugin:' + row.owner + ':events-copy')
            )
                continue;
            const dataDir = join(dirname(data), row.owner),
                base = join(dataDir, 'mcp-events');
            const entry = declaration(launcher, row.root, row.owner, dataDir, env);
            if (!entry || !Array.isArray(entry.args) || typeof entry.args[0] !== 'string') continue;
            const file = entry.args[0];
            const events = { prompt: 'UserPromptSubmit', question: 'PostToolUse', stop: 'Stop' };
            const versionArg = launcher.command[2];
            const complete = Object.entries(events).every(([kind, event]) =>
                row.hooks.some((h) => {
                    if (
                        h.id !== 'events-copy-' + kind ||
                        h.event !== event ||
                        h.matcher != null ||
                        typeof h.source_path !== 'string' ||
                        !Array.isArray(h.command)
                    )
                        return false;
                    const [node, warnings, script, version, mode, ...rest] = h.command;
                    return (
                        node === 'node' && warnings === '--disable-warning=ExperimentalWarning' &&
                        script === h.source_relative_path &&
                        version === versionArg &&
                        mode === '--' + kind &&
                        !rest.length &&
                        realpathSync(h.source_path) === join(dirname(file), 'events-' + kind + '.mjs')
                    );
                })
            );
            if (!complete) continue;
            const version = String(launcher.command[2]).slice('--events='.length);
            if (
                row.owner === owner &&
                (realpathSync(executable) !== file ||
                    version !== VERSION ||
                    !env.MUSE_PLUGIN_ROOT ||
                    realpathSync(env.MUSE_PLUGIN_ROOT) !== realpathSync(row.root))
            )
                return;
            const folder = dirname(file);
            const policy = bundlePolicy(folder, base, terminal);
            const local = { ...env };
            applyPluginSettings(local, base);
            if (local.MCP_EVENTS_OFF === '1') continue;
            const skip = new Set([
                ...overrides,
                ...(local.MCP_EVENTS_SKIP ?? '').split(',').map((s) => s.trim()),
                ...(settings.MCP_EVENTS_SKIP ?? '').split(',').map((s) => s.trim())
            ]);
            const only = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: base }).only;
            const table: Member['table'] = { servers: Object.create(null), skipped: {}, pluginNames: [] };
            for (const cap of row.servers) {
                const name = 'plugin:' + row.owner + ':' + cap.id;
                if (
                    isBundleServer(cap) ||
                    cap.source_path === launcher.source_path ||
                    row.hooks.some((h) => h.source_path && h.source_path === cap.source_path) ||
                    name.length > 64 ||
                    skip.has(name) ||
                    names.get(namespace(name))?.size !== 1 ||
                    (only && !only.includes(name)) ||
                    (globalSelection && !globalSelection.includes(name)) ||
                    Object.hasOwn(personal, name)
                )
                    continue;
                try {
                    const desc = declaration(cap, row.root, row.owner, dataDir, env);
                    if (!desc || Object.values(personal).some((p) => sameTarget(p, desc))) continue;
                    const cfg = parseMuseServer(desc, process.cwd(), isSelf);
                    if (cfg && !('skip' in cfg)) {
                        table.servers[name] = cfg;
                        table.pluginNames.push(name);
                    }
                } catch {
                    /* A missing publisher file leaves that server unavailable. */
                }
            }
            members.push({ owner: row.owner, root: row.root, version, base, table, ...policy });
        } catch {
            /* Each owner can fall back when another copy cannot inspect its package. */
        }
    }
    const self = members.find((m) => m.owner === owner);
    if (self) return { self, members, session, get interactive() { return terminal(); }, directory: join(dirname(plugins), 'events-claims') };
}

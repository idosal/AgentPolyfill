import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { familyOff } from '../../../core/src/bundle/index.ts';
import { isBundleServer, ownLauncher } from './copy-server.ts';
import { bundlePolicy } from './policy.ts';
import { museSession } from './session.ts';
import type { Copy, Json, Member, MuseHost } from './types.ts';

const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const namespace = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');

function settingsAt(base: string, env: NodeJS.ProcessEnv, { family, options }: Copy) {
    const settings = { ...env };
    try {
        const values: unknown = JSON.parse(readFileSync(join(base, 'settings.json'), 'utf8'));
        if (object(values)) {
            for (const key of [family.off, ...(family.offAliases ?? []), options.skipSetting]) {
                if (key && settings[key] === undefined && typeof values[key] === 'string') settings[key] = values[key];
            }
        }
    } catch { /* Muse ignores unavailable or malformed plugin settings. */ }
    return settings;
}

export function copyHooks(options: Copy['options']): NonNullable<typeof options.hooks> {
    return { ...options.hooks, prompt: { event: 'UserPromptSubmit' } };
}

export function inventory(copy: Copy, hostApi: MuseHost, env: NodeJS.ProcessEnv, executable: string) {
    const { family, options } = copy;
    const { findMuse, museConfigDir, museManaged, projectOverrides, serverChoice, museProfileEnvironment,
        inspectPlugins, declaration, sameTarget, parseMuseServer } = hostApi;
    const owner = env.MUSE_PLUGIN_ID,
        data = env.MUSE_PLUGIN_DATA_DIR,
        session = museSession(env);
    if (!owner || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !data || !isAbsolute(data) || !session) return;
    const plugins = dirname(dirname(data));
    if (basename(plugins) !== 'plugins' || basename(dirname(plugins)) !== 'muse' || data !== join(plugins, 'data', owner)) return;
    const full = family.full;
    const fullData = join(dirname(data), full);
    const settings = settingsAt(fullData, env, copy);
    if (familyOff(family, settings)) return;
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
    const otherCopies = new Set<string>();
    for (const row of active) {
        const caps = row.plugin?.capabilities?.mcp_servers;
        if (!Array.isArray(caps)) continue;
        for (const cap of caps) {
            if (!object(cap) || typeof cap.id !== 'string') continue;
            const approval = approvals['plugin:' + row.record.id + ':mcp_server:' + cap.id];
            if (object(approval) && approval.enabled === true) record('plugin:' + row.record.id + ':' + cap.id);
        }
        if (caps.some(cap => object(cap) && isBundleServer(cap) && cap.id !== family.key + '-copy')) otherCopies.add(row.record.id);
        if (caps.some(cap => object(cap) && ownLauncher(family, cap))) candidates.push(row.record.id);
    }
    const rows = inspectPlugins(env, muse, dirname(config), plugins, candidates, approvals);
    const globalSelection = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: fullData }).only;
    const members: (Member & { dataDir: string; folder: string; otherCopies: boolean })[] = [];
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
            const launcher = row.servers.find(cap => ownLauncher(family, cap));
            const name = 'plugin:' + row.owner + ':' + family.key + '-copy';
            if (
                !launcher ||
                !Array.isArray(launcher.command) ||
                launcher.command.length !== 3 ||
                names.get(namespace(name))?.size !== 1 ||
                overrides.includes(name) ||
                Object.hasOwn(personal, name)
            )
                continue;
            const dataDir = join(dirname(data), row.owner),
                base = join(dataDir, family.names.data);
            const entry = declaration(launcher, row.root, row.owner, dataDir, env);
            if (!entry || !Array.isArray(entry.args) || typeof entry.args[0] !== 'string') continue;
            const file = entry.args[0];
            const versionArg = launcher.command[2];
            const complete = Object.entries(copyHooks(options)).every(([kind, { event }]) =>
                row.hooks.some((h) => {
                    if (
                        h.id !== family.key + '-copy-' + kind ||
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
                        realpathSync(h.source_path) === join(dirname(file), family.key + '-' + kind + '.mjs')
                    );
                })
            );
            if (!complete) continue;
            const version = String(launcher.command[2]).slice(('--' + family.key + '=').length);
            if (
                row.owner === owner &&
                (realpathSync(executable) !== file ||
                    version !== options.version ||
                    !env.MUSE_PLUGIN_ROOT ||
                    realpathSync(env.MUSE_PLUGIN_ROOT) !== realpathSync(row.root))
            )
                return;
            const folder = dirname(file);
            const policy = bundlePolicy(copy, folder, base, terminal);
            const local = settingsAt(base, env, copy);
            if (familyOff(family, local)) continue;
            const skipped = (values: NodeJS.ProcessEnv) =>
                options.skipSetting ? (values[options.skipSetting] ?? '').split(',').map(s => s.trim()) : [];
            const skip = new Set([...overrides, ...skipped(local), ...skipped(settings)]);
            const only = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: base }).only;
            const table: Member['table'] = { servers: Object.create(null), skipped: {}, pluginNames: [] };
            const copyPaths = new Set(row.servers.filter(isBundleServer).map(cap => cap.source_path));
            for (const cap of row.servers) {
                const name = 'plugin:' + row.owner + ':' + cap.id;
                if (
                    isBundleServer(cap) ||
                    (cap.source_path && copyPaths.has(cap.source_path)) ||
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
                    const cfg = parseMuseServer(desc, process.cwd(), options.isSelf);
                    if (cfg && !('skip' in cfg)) {
                        table.servers[name] = cfg;
                        table.pluginNames.push(name);
                    }
                } catch {
                    /* A missing publisher file leaves that server unavailable. */
                }
            }
            members.push({ owner: row.owner, root: row.root, version, base, table, dataDir, folder, otherCopies: otherCopies.has(row.owner), ...policy });
        } catch {
            /* Each owner can fall back when another copy cannot inspect its package. */
        }
    }
    const self = members.find((m) => m.owner === owner);
    if (self) return { self, members, session, get interactive() { return terminal(); }, directory: join(dirname(plugins), family.names.claims) };
}

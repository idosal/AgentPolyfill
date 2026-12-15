import { readList } from '../../../core/src/bundle/settings.ts';
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, writeSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { familyOff } from '../../../core/src/bundle/index.ts';
import { isBundleServer, ownLauncher } from './copy-server.ts';
import { bundlePolicy, savedChoice } from './policy.ts';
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

const warned = new Set<string>();
export function warnOnce(reason: string) {
    if (warned.has(reason)) return;
    warned.add(reason);
    writeSync(2, reason + '\n');
}
const listing = 'This copy cannot read the installed plugins from Muse, so run muse plugins list --json to check the inventory.';
const settingsFile = 'This copy cannot read the approvals and server settings in settings.json, so open the Muse settings.json file to check them.';
const selectionFile = (owner: string, file = 'muse-servers.json') => `This copy cannot read the server selection for ${owner}, so open ${file} in its plugin data to check the selected names.`;
const inspection = (owner: string) => `This copy cannot confirm the installed package for ${owner}, so run muse plugins inspect ${owner} --json to check its capabilities.`;
const declaredServer = (owner: string, name: string) => `This copy cannot confirm the server declaration for ${name}, so run muse plugins inspect ${owner} --json to check its connection.`;

/** The plugin data directory Muse gave this copy, when its path has the shape Muse uses. */
export function ownData(env: NodeJS.ProcessEnv) {
    const owner = env.MUSE_PLUGIN_ID, data = env.MUSE_PLUGIN_DATA_DIR;
    if (!owner || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !data || !isAbsolute(data)) return;
    const plugins = dirname(dirname(data));
    if (basename(plugins) === 'plugins' && basename(dirname(plugins)) === 'muse' && data === join(plugins, 'data', owner)) return data;
}

/** `onRequest` marks a reason the person sees only when they ask, as for a policy their organisation set. */
export function inventory(copy: Copy, hostApi: MuseHost, env: NodeJS.ProcessEnv, executable: string,
    report: (reason: string, onRequest?: boolean) => void = warnOnce) {
    const { family, options } = copy;
    const { findMuse, museConfigDir, museManaged, projectOverrides, serverChoice, museProfileEnvironment,
        inspectPlugins, declaration, sameTarget, parseMuseServer } = hostApi;
    if (familyOff(family, env)) return;
    const owner = env.MUSE_PLUGIN_ID,
        data = env.MUSE_PLUGIN_DATA_DIR,
        session = museSession(env);
    const invalidData = 'This copy cannot identify its plugin data from MUSE_PLUGIN_DATA_DIR, so run muse plugins list --json to check the installation.';
    function off(reason: string, onRequest = false): undefined {
        report(reason, onRequest);
        return undefined;
    }
    if (!owner || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner))
        return off('This copy cannot identify its plugin from MUSE_PLUGIN_ID, so run muse plugins list --json to check the installation.');
    if (!data || !isAbsolute(data)) return off(invalidData);
    const plugins = dirname(dirname(data));
    if (basename(plugins) !== 'plugins' || basename(dirname(plugins)) !== 'muse' || data !== join(plugins, 'data', owner)) return off(invalidData);
    const localData = join(data, family.names.data);
    // A saved refusal still admits the preference hook when the inventory is complete.
    const answer = savedChoice(localData);
    if (answer === 'off') report = () => {};
    const full = family.full;
    const fullData = join(dirname(data), full);
    const settings = settingsAt(fullData, env, copy);
    if (familyOff(family, settings) || familyOff(family, settingsAt(localData, env, copy))) return;
    if (!session) return off('This copy cannot identify the session from MUSE_SESSION_ID, so run muse sessions --json to check the session.');
    let config: string;
    try { config = museConfigDir(env); }
    catch { return off('This copy cannot locate the Muse settings, so open native-config-home.json in the plugin data to check the config directory.'); }
    const muse = findMuse(env);
    if (!muse) return off('This copy cannot find the muse command to check its plugins, so run muse --version to check the installation.');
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
    let installed;
    try { installed = host(['plugins', 'list'])?.plugins; }
    catch { return off(listing); }
    if (
        !Array.isArray(installed) ||
        !installed.every((r) => typeof r?.record?.id === 'string' && typeof r.record.enabled === 'boolean')
    ) return off(listing);
    if (installed.some((r) => r.record.id === full && r.record.enabled)) return;
    const ownRows = installed.filter(r => r.record.id === owner);
    if (ownRows.length && ownRows.every(r => !r.record.enabled)) return;
    if (!ownRows.some(r => r.record.enabled && r.active === true && r.valid === true))
        return off(`This copy cannot confirm ${owner} is active and valid, so run muse plugins list --json to check its status.`);
    let approved;
    try { approved = JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8')); }
    catch { return off(settingsFile); }
    if (!object(approved) || !object(approved.runtime_capabilities))
        return off('This copy cannot read runtime_capabilities in settings.json, so open the Muse settings.json file to check plugin approvals.');
    if (approved.mcpServers && approved.mcp_servers) return off(settingsFile);
    const personal = approved.mcpServers ?? approved.mcp_servers ?? {};
    if (!object(personal)) return off(settingsFile);
    const overrides = projectOverrides(process.cwd());
    if (!overrides) return off('This copy cannot read the workspace server list in .mcp.json, so open that file to check its server settings.');
    if (museManaged(muse, hostEnv)) return off('This copy cannot confirm that Muse policy permits these servers, so run muse config status --json to check the policy.', true);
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
    const projectNames = new Set(overrides.map(namespace));
    function reservedName(name: string) {
        return projectNames.has(namespace(name))
            ? `The workspace reserves the Muse tool name for ${name}, so open .mcp.json to check the project server.`
            : `This copy cannot confirm a unique Muse tool name for ${name}, so run muse mcp list to check the configured servers.`;
    }
    const approvals = approved.runtime_capabilities;
    const candidates: string[] = [];
    const expected = new Map<string, Set<string>>();
    const otherCopies = new Set<string>();
    const missing = new Map<string, string>();
    function unavailable(name: string, reason: string) {
        missing.set(name, reason);
        report(reason);
    }
    for (const row of active) {
        const caps = row.plugin?.capabilities?.mcp_servers;
        if (!Array.isArray(caps)) {
            unavailable(row.record.id, inspection(row.record.id));
            continue;
        }
        const publishers = new Set<string>();
        expected.set(row.record.id, publishers);
        for (const cap of caps) {
            if (!object(cap) || typeof cap.id !== 'string') {
                unavailable(row.record.id, inspection(row.record.id));
                continue;
            }
            const approval = approvals['plugin:' + row.record.id + ':mcp_server:' + cap.id];
            if (object(approval) && approval.enabled === true) {
                record('plugin:' + row.record.id + ':' + cap.id);
                if (!isBundleServer(cap) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(cap.id)) publishers.add(cap.id);
            }
        }
        if (caps.some(cap => object(cap) && isBundleServer(cap) && cap.id !== family.key + '-copy')) otherCopies.add(row.record.id);
        if (caps.some(cap => object(cap) && ownLauncher(family, cap))) candidates.push(row.record.id);
    }
    const rows = inspectPlugins(env, muse, dirname(config), plugins, candidates, approvals);
    let globalSelection;
    try { globalSelection = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: fullData }).only; }
    catch { return off(selectionFile(full)); }
    const unseen = new Set(candidates);
    const members: (Member & { dataDir: string; folder: string; otherCopies: boolean })[] = [];
    let interactive: boolean | undefined;
    function terminal() {
        if (interactive === undefined) {
            try { interactive = host(['sessions']).sessions.some((r: Json) => r.sessionId === session && r.openedBy === 'tui'); }
            catch {
                unavailable('Muse sessions', 'This copy cannot confirm the terminal session, so run muse sessions --json to check the session list.');
                interactive = false;
            }
        }
        return interactive === true;
    }
    for (const row of rows) {
        unseen.delete(row.owner);
        try {
            const launcher = row.servers.find(cap => ownLauncher(family, cap));
            const name = 'plugin:' + row.owner + ':' + family.key + '-copy';
            if (!launcher) {
                const approval = approvals[`plugin:${row.owner}:mcp_server:${family.key}-copy`];
                if (object(approval) && approval.enabled === true) unavailable(row.owner, inspection(row.owner));
                continue;
            }
            if (overrides.includes(name) || Object.hasOwn(personal, name) || names.get(namespace(name))?.size !== 1) {
                unavailable(row.owner, reservedName(name));
                continue;
            }
            if (!Array.isArray(launcher.command) || launcher.command.length !== 3) {
                unavailable(row.owner, inspection(row.owner));
                continue;
            }
            const dataDir = join(dirname(data), row.owner),
                base = join(dataDir, family.names.data);
            const entry = declaration(launcher, row.root, row.owner, dataDir, env);
            if (!entry || !Array.isArray(entry.args) || typeof entry.args[0] !== 'string') {
                unavailable(row.owner, inspection(row.owner));
                continue;
            }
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
            if (!complete) {
                const approvedHooks = Object.keys(copyHooks(options)).every(kind => {
                    const a = approvals[`plugin:${row.owner}:hook:${family.key}-copy-${kind}`];
                    return object(a) && a.enabled === true;
                });
                if (approvedHooks) unavailable(row.owner, inspection(row.owner));
                continue;
            }
            const version = String(launcher.command[2]).slice(('--' + family.key + '=').length);
            if (
                row.owner === owner &&
                (realpathSync(executable) !== file ||
                    version !== options.version ||
                    !env.MUSE_PLUGIN_ROOT ||
                    realpathSync(env.MUSE_PLUGIN_ROOT) !== realpathSync(row.root))
            )
                return off(inspection(owner));
            const folder = dirname(file);
            const policy = bundlePolicy(copy, folder, base, terminal);
            const local = settingsAt(base, env, copy);
            if (familyOff(family, local)) continue;
            const skipped = (values: NodeJS.ProcessEnv) =>
                options.skipSetting ? (values[options.skipSetting] ?? '').split(',').map(s => s.trim()) : [];
            const skip = new Set([...skipped(local), ...skipped(settings)]);
            for (const id of readList(join(folder, 'bundle.json'), 'skipServers', 4096))
                skip.add('plugin:' + row.owner + ':' + id);
            let only;
            try { only = serverChoice({ ...env, MUSE_PLUGIN_DATA_DIR: base }).only; }
            catch {
                unavailable(row.owner, selectionFile(row.owner, join(family.names.data, 'muse-servers.json')));
                continue;
            }
            const table: Member['table'] = { servers: Object.create(null), skipped: Object.create(null), pluginNames: [] };
            for (const id of expected.get(row.owner) ?? []) {
                const name = 'plugin:' + row.owner + ':' + id;
                if (name.length <= 64 && !skip.has(name) && (!only || only.includes(name)) &&
                    (!globalSelection || globalSelection.includes(name)) && !row.servers.some(cap => cap.id === id)) {
                    table.skipped[name] = declaredServer(row.owner, name);
                }
            }
            const copyPaths = new Set(row.servers.filter(isBundleServer).map(cap => cap.source_path));
            for (const cap of row.servers) {
                const name = 'plugin:' + row.owner + ':' + cap.id;
                if (
                    isBundleServer(cap) ||
                    (cap.source_path && copyPaths.has(cap.source_path)) ||
                    row.hooks.some((h) => h.source_path && h.source_path === cap.source_path) ||
                    name.length > 64 ||
                    skip.has(name) ||
                    (only && !only.includes(name)) ||
                    (globalSelection && !globalSelection.includes(name))
                ) continue;
                if (overrides.includes(name) || Object.hasOwn(personal, name) || names.get(namespace(name))?.size !== 1) {
                    table.skipped[name] = reservedName(name);
                    continue;
                }
                try {
                    const desc = declaration(cap, row.root, row.owner, dataDir, env);
                    if (!desc) {
                        table.skipped[name] = declaredServer(row.owner, name);
                        continue;
                    }
                    if (Object.values(personal).some(p => sameTarget(p, desc))) {
                        table.skipped[name] = `Muse settings already define the connection for ${name}, so open settings.json to check the configured server.`;
                        continue;
                    }
                    const cfg = parseMuseServer(desc, process.cwd(), options.isSelf);
                    if (cfg && !('skip' in cfg)) {
                        table.servers[name] = cfg;
                        table.pluginNames.push(name);
                    } else if (cfg) table.skipped[name] = declaredServer(row.owner, name);
                } catch {
                    table.skipped[name] = declaredServer(row.owner, name);
                }
            }
            members.push({ owner: row.owner, root: row.root, version, base, table, dataDir, folder, otherCopies: otherCopies.has(row.owner), ...policy });
        } catch {
            unavailable(row.owner, inspection(row.owner));
        }
    }
    for (const plugin of unseen) unavailable(plugin, inspection(plugin));
    const self = members.find((m) => m.owner === owner);
    if (!self) {
        if (!candidates.includes(owner) && !missing.has(owner)) off(inspection(owner));
        return;
    }
    if (answer === 'unreadable') unavailable(owner, `This copy cannot read the saved choice for ${owner}, so open bundle-choice in its plugin data to check the setting.`);
    Object.assign(self.table.skipped, Object.fromEntries(missing));
    if (self.permitted) {
        for (const member of members) {
            if (member.permitted && (member === self || (self.combine && member.combine)))
                for (const reason of Object.values(member.table.skipped)) report(reason);
        }
    }
    return { self, members, session, get interactive() { return terminal(); }, directory: join(dirname(plugins), family.names.claims) };
}

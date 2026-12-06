import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { antigravityCopy, familyOff, readSettings } from '../../../core/src/bundle/index.ts';
import { choice } from './choice.ts';
import { ownerBase, sharedClaims as claims } from './claims.ts';
import { installedPlugins, manifestAt } from './inventory.ts';
import { savedSettings } from './settings.ts';
import type { Host, Options, OwnerScope } from './types.ts';

export function discovery(options: Options, host: Host) {
    const { family, serverKey } = options;
    const keys = [...(options.settingsKeys ?? [])];
    if (options.pluginsSwitch) keys.push(options.pluginsSwitch);
    const toolNames = [...options.tools.map(tool => tool.name), 'enable'];
    const copySettings = (dir: string) => readSettings(join(dir, 'bundle.json'), { ask: family.askDefault });
    const sharedClaims = (directory: string, session: string, owner: string, hostPid = process.pid) =>
        claims(family.label, directory, session, owner, hostPid);

    function metadata(root: string, declaration: unknown) {
        try {
            const cfg = declaration as { command?: unknown; args?: unknown; env?: unknown } | undefined;
            if (!cfg || cfg.command !== 'node' || cfg.env !== undefined ||
                !Array.isArray(cfg.args) || cfg.args.length !== 2 || cfg.args[1] !== options.flag || typeof cfg.args[0] !== 'string' ||
                !cfg.args[0].startsWith('${PLUGIN_ROOT}/') || !cfg.args[0].endsWith('/server.mjs')) return;
            const path = cfg.args[0].slice('${PLUGIN_ROOT}/'.length);
            if (path.split('/').some(s => !s || s === '.' || s === '..')) return;
            const entry = join(root, path);
            if (realpathSync(entry) !== entry || !statSync(entry).isFile()) return;
            const dir = dirname(entry), stamp = join(dir, family.names.version);
            if (realpathSync(stamp) !== stamp || statSync(stamp).size > 1024) return;
            const v = JSON.parse(readFileSync(stamp, 'utf8'));
            if (v.name !== family.marker || typeof v.version !== 'string') return;
            return { entry, version: v.version, ...copySettings(dir) };
        } catch { return; }
    }
    function registeredEntry(root: string) {
        const config = host.readConfig(join(root, 'mcp_config.json'));
        return 'config' in config ? metadata(root, config.config.mcpServers[serverKey])?.entry : undefined;
    }

    // Settings belong to the registered file, even while runtime service is switched off.
    function choiceLocation(entry: string, env = process.env) {
        const config = dirname(host.configPath(env));
        const installs = join(existsSync(config) ? realpathSync(config) : config, 'plugins');
        for (let root = dirname(entry); root !== dirname(root); root = dirname(root)) {
            if (registeredEntry(root) !== entry) continue;
            const owner = manifestAt(root)?.name;
            if (typeof owner !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === family.full) break;
            const installed = join(installs, owner);
            const target = root === installed ? entry : registeredEntry(installed) ?? join(installed, relative(root, entry));
            return { owner, target, installed: root === installed, base: join(dirname(config), 'agentpolyfill', family.names.bundles) };
        }
    }

    function bundleView(entry: string, allowAsked: boolean, env = process.env, hostPid = process.ppid) {
        if (familyOff(family, env)) return;
        const file = host.configPath(env);
        const state = join(dirname(dirname(file)), 'agentpolyfill');
        const base = join(state, family.names.bundles);
        const settingsFile = join(state, family.names.settings);
        const override = env.AGENTPOLYFILL_STATE_DIR ? join(env.AGENTPOLYFILL_STATE_DIR, family.names.settings) : settingsFile;
        const fullBase = dirname(override);
        const read = (path: string) => savedSettings(path, family, keys, env, options.settingsDefaults?.(dirname(path)));
        if (override !== settingsFile && familyOff(family, read(settingsFile))) return;
        const effective = read(override);
        if (familyOff(family, effective) || (options.pluginsSwitch && effective[options.pluginsSwitch] === 'off')) return;
        const personal = host.readConfig(file);
        if ('error' in personal) return;
        let installs: string;
        try { installs = join(realpathSync(dirname(file)), 'plugins'); } catch { return; }
        const relative = entry.slice(installs.length + 1);
        const owner = relative.split(sep)[0];
        if (!entry.startsWith(installs + sep) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === family.full) return;
        const inventory = installedPlugins(file, personal.config.mcpServers, owner, env, family.full);
        if (!inventory || inventory.full) return;
        const copies = inventory.plugins.flatMap(plugin => {
            if (!Object.hasOwn(plugin.entries, plugin.name + '_' + serverKey) || !plugin.keys.includes(serverKey)) return [];
            const meta = metadata(plugin.root, plugin.declared[serverKey]);
            if (!meta || toolNames.some(name => ('mcp_' + plugin.name + '_' + serverKey + '_' + name).length > 64)) return [];
            // A truncated list cannot authorize serving a peer's whole installation.
            // Its own copy can use its local view after the bounded claim wait.
            if (plugin.name !== owner && Object.keys(plugin.declared).some(key => !plugin.keys.includes(key))) return [];
            const answer = choice(base, plugin.name);
            const entries = Object.fromEntries(Object.entries(plugin.entries).filter(([, server]) => !antigravityCopy(server)));
            return [{ ...meta, plugin: { ...plugin, entries }, owner: plugin.name, permitted: meta.ask ? allowAsked && answer === 'on' : answer !== 'off' }];
        });
        const self = copies.find(c => c.owner === owner && c.entry === entry);
        if (!self) return;
        const listing = self.permitted ? sharedClaims(join(base, 'claims'), 'host-' + hostPid, owner) : undefined;
        return { base, fullBase, owner, self, copies: listing ? copies : [self], file, env: effective, switches: inventory.switches, listing };
    }
    return { bundleView, choiceLocation, copySettings, sharedClaims };
}
export type View = NonNullable<ReturnType<ReturnType<typeof discovery>['bundleView']>>;

export function ownerScope(view: View, copy: View['self']): OwnerScope {
    return {
        name: copy.owner, id: copy.owner, pluginRoot: copy.plugin.root, servers: copy.plugin.entries,
        settings: view.env, configFile: view.file, copyFolder: dirname(copy.entry), stateFolder: ownerBase(view.base, copy.owner)
    };
}

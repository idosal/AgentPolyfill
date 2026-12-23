import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { antigravityCopy, familyOff, readList, readSettings } from '../../../core/src/bundle/index.ts';
import { choice } from './choice.ts';
import { ownerBase, sharedClaims as claims } from './claims.ts';
import { installedPlugins, manifestAt, startupList } from './inventory.ts';
import { savedSettings } from './settings.ts';
import type { Host, Options, OwnerScope } from './types.ts';

export function discovery(options: Options, host: Host) {
    const { family, serverKey } = options;
    const startup = startupList();
    const keys = [...(options.settingsKeys ?? [])];
    if (options.pluginsSwitch) keys.push(options.pluginsSwitch);
    const toolNames = [...options.tools.map(tool => tool.name), 'enable'];
    const copySettings = (dir: string) => readSettings(join(dir, 'bundle.json'), { ask: family.askDefault });
    const sharedClaims = (directory: string, session: string, owner: string, hostPid = process.pid) =>
        claims(family.label, directory, session, owner, hostPid);

    function metadata(root: string, declaration: unknown) {
        let error: 'launcher' | 'version' = 'launcher';
        try {
            const cfg = declaration as { command?: unknown; args?: unknown; env?: unknown } | undefined;
            if (!cfg || cfg.command !== 'node' || cfg.env !== undefined ||
                !Array.isArray(cfg.args) || cfg.args.length !== 2 || cfg.args[1] !== options.flag || typeof cfg.args[0] !== 'string' ||
                !cfg.args[0].startsWith('${PLUGIN_ROOT}/') || !cfg.args[0].endsWith('/server.mjs')) return { error };
            const path = cfg.args[0].slice('${PLUGIN_ROOT}/'.length);
            if (path.split('/').some(s => !s || s === '.' || s === '..')) return { error };
            const entry = join(root, path);
            if (realpathSync(entry) !== entry || !statSync(entry).isFile()) return { error };
            error = 'version';
            const dir = dirname(entry), stamp = join(dir, family.names.version);
            if (realpathSync(stamp) !== stamp || statSync(stamp).size > 1024) return { error };
            const v = JSON.parse(readFileSync(stamp, 'utf8'));
            if (v.name !== family.marker || typeof v.version !== 'string') return { error };
            return { entry, version: v.version, ...copySettings(dir) };
        } catch { return { error }; }
    }
    function registeredEntry(root: string) {
        const config = host.readConfig(join(root, 'mcp_config.json'));
        if ('error' in config) return;
        const meta = metadata(root, config.config.mcpServers[serverKey]);
        if ('entry' in meta) return meta.entry;
    }

    // Settings belong to the registered file, even while runtime service is switched off.
    function choiceLocation(entry: string, env = process.env) {
        const config = dirname(host.configPath(env));
        const installs = join(existsSync(config) ? realpathSync(config) : config, 'plugins');
        for (let root = dirname(entry); root !== dirname(root); root = dirname(root)) {
            if (registeredEntry(root) !== entry) continue;
            let owner: unknown;
            try { owner = manifestAt(root)?.name; } catch { return; }
            if (typeof owner !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === family.full) break;
            const installed = join(installs, owner);
            const target = root === installed ? entry : registeredEntry(installed) ?? join(installed, relative(root, entry));
            return { owner, target, installed: root === installed, base: join(dirname(config), 'agentpolyfill', family.names.bundles) };
        }
    }

    function lookup(entry: string, allowAsked: boolean, env: NodeJS.ProcessEnv, hostPid: number, fail: (why: string) => undefined) {
        if (familyOff(family, env)) return;
        const file = host.configPath(env);
        const state = join(dirname(dirname(file)), 'agentpolyfill');
        const base = join(state, family.names.bundles);
        const settingsFile = join(state, family.names.settings);
        const override = env.AGENTPOLYFILL_STATE_DIR ? join(env.AGENTPOLYFILL_STATE_DIR, family.names.settings) : settingsFile;
        const fullBase = dirname(override);
        let settingsFailure: string | undefined;
        const read = (path: string) => savedSettings(path, family, keys, env, options.settingsDefaults?.(dirname(path)), () => {
            settingsFailure = `cannot read ${family.names.settings}, so open that file and check its settings.`;
        });
        const defaultOff = override !== settingsFile && familyOff(family, read(settingsFile));
        if (defaultOff && !settingsFailure) return;
        const effective = read(override);
        const off = defaultOff || familyOff(family, effective);
        if (off && !settingsFailure || options.pluginsSwitch && effective[options.pluginsSwitch] === 'off') return;
        let installs: string;
        try { installs = join(realpathSync(dirname(file)), 'plugins'); }
        catch { return fail('cannot read the installed plugins directory, so run agy plugin list --json to check the installation.'); }
        const owner = entry.slice(installs.length + 1).split(sep)[0];
        if (!entry.startsWith(installs + sep) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === family.full) return;
        const unreadableChoice = `cannot read the saved choice in ${owner}.json, so run the installed copy with --choice reset.`;
        const explain = (why: string) => {
            if (choice(base, owner, () => fail(unreadableChoice)) !== 'off') return fail(why);
            return undefined;
        };
        const personal = off ? undefined : host.readConfig(file);
        let inventoryFailure: string | undefined;
        const inventory = installedPlugins(file, personal && 'config' in personal ? personal.config.mcpServers : undefined, owner, env, family.full,
            why => { inventoryFailure = why; }, startup);
        if (inventory?.full || inventory?.ownerDisabled) return;
        if (!personal) return explain(settingsFailure!);
        if ('error' in personal) return explain('cannot confirm personal servers from mcp_config.json, so run agy mcp list to check that file.');
        if (inventoryFailure) return explain(inventoryFailure);
        if (!inventory) return;
        let launcherFailure = `cannot confirm the ${serverKey} launcher in ${owner}'s mcp_config.json, so open that file and check the registered server.mjs.`;
        let choiceFailure = false;
        const copies = inventory.plugins.flatMap(plugin => {
            if (!Object.hasOwn(plugin.entries, plugin.name + '_' + serverKey) || !plugin.keys.includes(serverKey)) return [];
            const meta = metadata(plugin.root, plugin.declared[serverKey]);
            if ('error' in meta) {
                if (plugin.name === owner && meta.error === 'version') launcherFailure = `cannot verify ${family.names.version} beside ${owner}'s server.mjs, so open that file and check the copy's name and version.`;
                return [];
            }
            if (toolNames.some(name => ('mcp_' + plugin.name + '_' + serverKey + '_' + name).length > 64)) {
                if (plugin.name === owner) launcherFailure = `cannot register tool names over 64 characters, so check the name in ${owner}'s plugin.json.`;
                return [];
            }
            // A truncated list cannot authorize serving a peer's whole installation.
            // Its own copy can use its local view after the bounded claim wait.
            if (plugin.name !== owner && Object.keys(plugin.declared).some(key => !plugin.keys.includes(key))) return [];
            const answer = choice(base, plugin.name, () => { if (plugin.name === owner) choiceFailure = true; });
            const excluded = new Set(readList(join(dirname(meta.entry), 'bundle.json'), 'skipServers', 4096)
                .map(key => plugin.name + '_' + key));
            const entries = Object.fromEntries(Object.entries(plugin.entries)
                .filter(([key, server]) => !excluded.has(key) && !antigravityCopy(server)));
            const skipped = Object.fromEntries(Object.entries(plugin.skipped).filter(([key]) => !excluded.has(key)));
            return [{ ...meta, plugin: { ...plugin, entries, skipped }, owner: plugin.name, permitted: meta.ask ? allowAsked && answer === 'on' : answer !== 'off' }];
        });
        const self = copies.find(c => c.owner === owner && c.entry === entry);
        if (!self) return inventory.plugins.some(p => p.name === owner) ? explain(launcherFailure) : undefined;
        if (choiceFailure) fail(unreadableChoice);
        const listing = self.permitted ? sharedClaims(join(base, 'claims'), 'host-' + hostPid, owner) : undefined;
        return { base, fullBase, owner, self, copies: listing ? copies : [self], file, env: effective, switches: inventory.switches, listing };
    }
    const said = new Set<string>();
    function warn(reason: string) {
        if (said.has(reason)) return;
        said.add(reason);
        process.stderr.write(reason + '\n');
    }
    function inspect(entry: string, allowAsked: boolean, env = process.env, hostPid = process.ppid) {
        const reasons: string[] = [];
        const view = lookup(entry, allowAsked, env, hostPid, why => {
            reasons.push(family.label + ' ' + why);
            return undefined;
        });
        if (view?.self.permitted && options.pluginServers) reasons.push(...Object.values(view.self.plugin.skipped));
        reasons.forEach(warn);
        return { view, reasons };
    }
    function bundleView(entry: string, allowAsked: boolean, env = process.env, hostPid = process.ppid) {
        return inspect(entry, allowAsked, env, hostPid).view;
    }
    return { inspect, warn, bundleView, choiceLocation, copySettings, sharedClaims, startup };
}
export type View = NonNullable<ReturnType<ReturnType<typeof discovery>['bundleView']>>;

export function ownerScope(view: View, copy: View['self']): OwnerScope {
    return {
        name: copy.owner, id: copy.owner, pluginRoot: copy.plugin.root, servers: copy.plugin.entries, skipped: copy.plugin.skipped,
        settings: view.env, configFile: view.file, copyFolder: dirname(copy.entry), stateFolder: ownerBase(view.base, copy.owner)
    };
}

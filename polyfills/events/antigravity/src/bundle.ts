import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { configPath, readConfig } from '../../../server-cards/antigravity/src/antigravity.ts';
import { createClaimStore, elect, readSettings } from '../../core/src/bundle/index.ts';
import { choice } from './bundle-choice.ts';
import { installedPlugins, manifestAt } from './plugin-servers.ts';
import { settings } from './settings.ts';
import { BUNDLE_FLAG, TOOLS } from './words.ts';

export const copySettings = (dir: string) => readSettings(join(dir, 'bundle.json'));
type Candidate = { owner: string; version: string; permitted: boolean; combine: boolean };
export function sharedClaims(directory: string, session: string, owner: string, hostPid = process.pid) {
    try { return createClaimStore({ directory, session, holder: owner, hostPid }); }
    catch { return undefined; }
}
export async function claimOwners(store: ReturnType<typeof sharedClaims>, owner: string, copies: Candidate[], waitMs = 1000) {
    const self = copies.find(c => c.owner === owner);
    if (!store) return { owners: self?.permitted ? [owner] : [], store };
    let owners: string[] = [];
    if (self?.permitted) {
        const { combined, first } = elect(copies);
        if (first === self) owners = await store.takeMany(combined.map(c => c.owner));
        else if (!self.combine || !await store.wait(owner, waitMs)) owners = await store.takeMany([owner]);
    }
    return { owners, store };
}

export const ownerBase = (base: string, owner: string) => join(base, 'owners', owner);
export function receiverSettings(env: NodeJS.ProcessEnv, owner: string): NodeJS.ProcessEnv {
    const settings = { ...env };
    const prefix = owner.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
    for (const key of ['PUBLIC_URL', 'RECEIVER_PORT']) {
        if (env[prefix + key]) settings['MCP_EVENTS_' + key] = env[prefix + key];
    }
    return settings;
}

function metadata(root: string, declaration: unknown) {
    try {
        const cfg = declaration as { command?: unknown; args?: unknown; env?: unknown } | undefined;
        if (!cfg || cfg.command !== 'node' || cfg.env !== undefined ||
            !Array.isArray(cfg.args) || cfg.args.length !== 2 || cfg.args[1] !== BUNDLE_FLAG || typeof cfg.args[0] !== 'string' ||
            !cfg.args[0].startsWith('${PLUGIN_ROOT}/') || !cfg.args[0].endsWith('/server.mjs')) return;
        const path = cfg.args[0].slice('${PLUGIN_ROOT}/'.length);
        if (path.split('/').some(s => !s || s === '.' || s === '..')) return;
        const entry = join(root, path);
        if (realpathSync(entry) !== entry || !statSync(entry).isFile()) return;
        const dir = dirname(entry), stamp = join(dir, 'version.json');
        if (realpathSync(stamp) !== stamp || statSync(stamp).size > 1024) return;
        const v = JSON.parse(readFileSync(stamp, 'utf8'));
        if (v.name !== 'mcp-events-antigravity' || typeof v.version !== 'string') return;
        return { entry, version: v.version, ...copySettings(dir) };
    } catch { return; }
}
function registeredEntry(root: string) {
    const config = readConfig(join(root, 'mcp_config.json'));
    return 'config' in config ? metadata(root, config.config.mcpServers.ev)?.entry : undefined;
}

// Settings belong to the registered file, even while runtime service is switched off.
export function choiceLocation(entry: string, env = process.env) {
    const config = dirname(configPath(env));
    const installs = join(existsSync(config) ? realpathSync(config) : config, 'plugins');
    for (let root = dirname(entry); root !== dirname(root); root = dirname(root)) {
        if (registeredEntry(root) !== entry) continue;
        const owner = manifestAt(root)?.name;
        if (typeof owner !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === 'mcp-events') break;
        const installed = join(installs, owner);
        const target = root === installed ? entry : registeredEntry(installed) ?? join(installed, relative(root, entry));
        return { owner, target, installed: root === installed, base: join(dirname(config), 'agentpolyfill/mcp-events/bundles') };
    }
}

export function bundleView(entry: string, allowAsked: boolean, env = process.env, hostPid = process.ppid) {
    if (env.MCP_EVENTS_OFF === '1') return;
    const file = configPath(env);
    const hostBase = join(dirname(dirname(file)), 'agentpolyfill', 'mcp-events');
    const fullBase = env.AGENTPOLYFILL_STATE_DIR ? join(env.AGENTPOLYFILL_STATE_DIR, 'mcp-events') : hostBase;
    const base = join(hostBase, 'bundles');
    if (fullBase !== hostBase && settings(hostBase, env).MCP_EVENTS_OFF === '1') return;
    const effective = settings(fullBase, env);
    if (effective.MCP_EVENTS_OFF === '1' || effective.MCP_EVENTS_PLUGINS === 'off') return;
    const personal = readConfig(file);
    if ('error' in personal) return;
    let installs: string;
    try { installs = join(realpathSync(dirname(file)), 'plugins'); } catch { return; }
    const relative = entry.slice(installs.length + 1);
    const owner = relative.split(sep)[0];
    if (!entry.startsWith(installs + sep) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(owner) || owner === 'mcp-events') return;
    const inventory = installedPlugins(file, personal.config.mcpServers, owner, env);
    if (!inventory || inventory.full) return;
    const copies = inventory.plugins.flatMap(plugin => {
        if (!Object.hasOwn(plugin.entries, plugin.name + '_ev') || !plugin.keys.includes('ev')) return [];
        const meta = metadata(plugin.root, plugin.declared.ev);
        if (!meta || TOOLS.some(t => ('mcp_' + plugin.name + '_ev_' + t.name).length > 64)) return [];
        // A truncated list cannot authorize serving a peer's whole installation.
        // Its own copy can use its local view after the bounded claim wait.
        if (plugin.name !== owner && Object.keys(plugin.declared).some(key => !plugin.keys.includes(key))) return [];
        const answer = choice(base, plugin.name);
        return [{ ...meta, plugin, owner: plugin.name, permitted: meta.ask ? allowAsked && answer === 'on' : answer !== 'off' }];
    });
    const self = copies.find(c => c.owner === owner && c.entry === entry);
    if (!self) return;
    const listing = self.permitted ? sharedClaims(join(base, 'claims'), 'host-' + hostPid, owner) : undefined;
    return { base, fullBase, owner, self, copies: listing ? copies : [self], file, env: effective, switches: inventory.switches, listing };
}
export type View = NonNullable<ReturnType<typeof bundleView>>;

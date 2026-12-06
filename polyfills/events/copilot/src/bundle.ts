// Read peer metadata from roots supplied by the foreground session.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { elect, readSettings, type createClaimStore } from '../../core/src/bundle/index.ts';
import { choice, ownerKey } from './choice.ts';
import { toolPrefix } from './words.ts';
import type { InstalledPlugin } from './plugin-servers.ts';

function inside(root: string, path: string) {
    const resolved = realpathSync(path);
    const rel = relative(root, resolved);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('Outside the plugin.');
    return resolved;
}

function metadata(root: string, path: string) {
    const file = inside(root, path);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 65536) throw Error('Invalid plugin metadata.');
    return JSON.parse(readFileSync(file, 'utf8'));
}

function member(p: InstalledPlugin, home: string) {
    if (!p.rootPath || !isAbsolute(p.rootPath) || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(p.name)
        || p.installed === false || (p.source && !['installed', 'live'].includes(p.source))) return;
    const root = realpathSync(p.rootPath);
    const manifest = metadata(root, join(root, existsSync(join(root, '.plugin/plugin.json')) ? '.plugin/plugin.json' : 'plugin.json'));
    if (manifest.name !== p.name || manifest.version !== p.version || manifest.extensions !== 'extensions/') return;
    const entry = join(root, 'extensions', p.name + '-events');
    inside(root, join(entry, 'extension.mjs'));
    inside(root, join(root, 'extensions', p.name + '-events-inventory', 'extension.mjs'));
    const pointer = metadata(root, join(entry, 'events.json'));
    if (typeof pointer.folder !== 'string' || isAbsolute(pointer.folder) || pointer.folder.split(/[/\\]/).includes('..')) return;
    const folder = inside(root, resolve(root, pointer.folder));
    inside(folder, join(folder, 'bundle.mjs'));
    inside(folder, join(folder, 'choice.mjs'));
    const release = metadata(folder, join(folder, 'release.json'));
    if (release.extension !== 'events' || release.host !== 'copilot' || typeof release.version !== 'string') return;
    const origin = p.marketplace ? 'marketplace:' + p.marketplace : p.directSourceId ? 'direct:' + p.directSourceId : 'path:' + root;
    const key = ownerKey(p.name, origin);
    const { ask, combine } = readSettings(join(folder, 'bundle.json'));
    return { owner: p.name, root, folder, key, origin, version: release.version as string,
        plugin: p, ask, combine, permitted: (choice(home, key) ?? (ask ? 'off' : 'on')) === 'on' };
}

export type Member = NonNullable<ReturnType<typeof member>>;

// Settings can be changed for disabled installations and for same-named copies.
export function installedMembers(plugins: InstalledPlugin[], home: string): Member[] {
    const copies: Member[] = [];
    for (const plugin of plugins) {
        try {
            const copy = member(plugin, home);
            if (copy) copies.push(copy);
        } catch { /* Unreadable metadata cannot identify this installation. */ }
    }
    return copies;
}

export function inventory(plugins: InstalledPlugin[], home: string): Member[] {
    if (!Array.isArray(plugins) || plugins.some(p => !p || typeof p.name !== 'string' || typeof p.enabled !== 'boolean')
        || plugins.some(p => p.enabled && p.name === 'mcp-events')) return [];
    const enabled = plugins.filter(p => p.enabled);
    return installedMembers(enabled.filter(p => enabled.filter(other => other.name === p.name).length === 1), home);
}

export async function allocate(self: Member, members: Member[], store: ReturnType<typeof createClaimStore>) {
    if (!self.permitted) return [];
    const { first, combined } = elect(members);
    const own = 'owner:' + self.owner;
    if (self.combine && first?.key !== self.key) await store.wait(own, 1200);
    const targets = first?.key === self.key ? combined : [self];
    const claimed = new Set(await store.takeMany(targets.map(p => 'owner:' + p.owner)));
    if (!claimed.has(own)) {
        // A reservation only becomes final once its holder has checked the serving inventory.
        let holder = await store.read(own);
        while (holder && await store.read('starting:' + holder.pid)) {
            await delay(40);
            holder = await store.read(own);
        }
        if (!await store.read(own) && await store.take(own)) claimed.add(own);
    }
    return targets.filter(p => claimed.has('owner:' + p.owner));
}

export function environmentFor(owner: Member, home: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const prefix = toolPrefix(owner.owner).toUpperCase().replaceAll('-', '_');
    return {
        ...env,
        MCP_EVENTS_CONFIG: undefined,
        MCP_EVENTS_STATE: join(env.MCP_EVENTS_STATE || home, 'bundled-events', owner.key),
        MCP_EVENTS_PUBLIC_URL: env[prefix + 'PUBLIC_URL'] ?? env.MCP_EVENTS_PUBLIC_URL,
        MCP_EVENTS_RECEIVER_PORT: env[prefix + 'RECEIVER_PORT'] ?? env.MCP_EVENTS_RECEIVER_PORT
    };
}

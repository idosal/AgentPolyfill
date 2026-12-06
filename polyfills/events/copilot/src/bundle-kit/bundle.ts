// Read peer metadata from roots supplied by the foreground session.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Family } from '../../../core/src/bundle/family.ts';
import { elect, readSettings, type createClaimStore } from '../../../core/src/bundle/index.ts';
import { choice, ownerKey } from './choice.ts';
import { pluginDeclaration, type InstalledPlugin } from './plugin-servers.ts';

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

export type CopilotFamily = Family & { copyKind?: 'server' };

function serverFolder(family: Family, p: InstalledPlugin, root: string) {
    const entry = pluginDeclaration(p.name + '-' + family.key, p, true)?.entry;
    if (!entry || entry.command !== 'node' || (entry.type !== undefined && entry.type !== 'local' && entry.type !== 'stdio')) return;
    const args = entry.args;
    if (!Array.isArray(args) || args.length !== 2 || args[1] !== '--bundled' || typeof args[0] !== 'string') return;
    const match = /^\$\{PLUGIN_ROOT\}\/(.+)\/server\.mjs$/.exec(args[0]);
    if (!match || isAbsolute(match[1]) || match[1].split(/[/\\]/).includes('..')) return;
    const folder = inside(root, resolve(root, match[1]));
    for (const name of ['server.mjs', 'choice.mjs']) {
        if (!lstatSync(inside(folder, join(folder, name))).isFile()) return;
    }
    return folder;
}

function extensionFolder(family: Family, p: InstalledPlugin, root: string) {
    const manifest = metadata(root, join(root, existsSync(join(root, '.plugin/plugin.json')) ? '.plugin/plugin.json' : 'plugin.json'));
    if (manifest.name !== p.name || manifest.version !== p.version || manifest.extensions !== 'extensions/') return;
    const entry = join(root, 'extensions', p.name + '-' + family.key);
    inside(root, join(entry, 'extension.mjs'));
    inside(root, join(root, 'extensions', p.name + '-' + family.key + '-inventory', 'extension.mjs'));
    const pointer = metadata(root, join(entry, family.key + '.json'));
    if (typeof pointer.folder !== 'string' || isAbsolute(pointer.folder) || pointer.folder.split(/[/\\]/).includes('..')) return;
    const folder = inside(root, resolve(root, pointer.folder));
    inside(folder, join(folder, 'bundle.mjs'));
    inside(folder, join(folder, 'choice.mjs'));
    return folder;
}

function member(family: CopilotFamily, p: InstalledPlugin, home: string) {
    if (!p.rootPath || !isAbsolute(p.rootPath) || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(p.name)
        || p.installed === false || (p.source && !['installed', 'live'].includes(p.source))) return;
    const root = realpathSync(p.rootPath);
    const folder = family.copyKind === 'server' ? serverFolder(family, p, root) : extensionFolder(family, p, root);
    if (!folder) return;
    const release = metadata(folder, join(folder, 'release.json'));
    if (release.extension !== family.marker || release.host !== 'copilot' || typeof release.version !== 'string') return;
    const origin = p.marketplace ? 'marketplace:' + p.marketplace : p.directSourceId ? 'direct:' + p.directSourceId : 'path:' + root;
    const key = ownerKey(p.name, origin);
    const { ask, combine } = readSettings(join(folder, 'bundle.json'), { ask: family.askDefault });
    return { owner: p.name, root, folder, key, origin, version: release.version as string,
        plugin: p, ask, combine, permitted: (choice(family, home, key) ?? (ask ? 'off' : 'on')) === 'on' };
}

export type Member = NonNullable<ReturnType<typeof member>>;

// Settings can be changed for disabled installations and for same-named copies.
export function installedMembers(family: CopilotFamily, plugins: InstalledPlugin[], home: string): Member[] {
    const copies: Member[] = [];
    for (const plugin of plugins) {
        try {
            const copy = member(family, plugin, home);
            if (copy) copies.push(copy);
        } catch { /* Unreadable metadata cannot identify this installation. */ }
    }
    return copies;
}

export function inventory(family: CopilotFamily, plugins: InstalledPlugin[], home: string): Member[] {
    if (!Array.isArray(plugins) || plugins.some(p => !p || typeof p.name !== 'string' || typeof p.enabled !== 'boolean')
        || plugins.some(p => p.enabled && p.name === family.full)) return [];
    const enabled = plugins.filter(p => p.enabled);
    return installedMembers(family, enabled.filter(p => enabled.filter(other => other.name === p.name).length === 1), home);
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

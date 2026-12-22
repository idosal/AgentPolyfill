// Read peer metadata from roots supplied by the foreground session.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Family } from '../../../core/src/bundle/family.ts';
import { elect, readSettings, type createClaimStore } from '../../../core/src/bundle/index.ts';
import { choice, ownerKey } from './choice.ts';
import { pluginDeclaration, validPlugins, type InstalledPlugin } from './plugin-servers.ts';

import { LookupFailure, pluginListFailure } from './diagnostics.ts';

function metadataFailure(file: string) {
    return new LookupFailure(`Copilot could not confirm ${file} for this copy, so open the installed plugin folder to check it.`);
}

function inside(root: string, path: string) {
    const resolved = realpathSync(path);
    const rel = relative(root, resolved);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('Outside the plugin.');
    return resolved;
}

function metadata(root: string, path: string) {
    try {
        const file = inside(root, path);
        const stat = lstatSync(file);
        if (!stat.isFile() || stat.size > 65536) throw Error();
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
        return data;
    } catch { throw metadataFailure(basename(path)); }
}

export type CopilotFamily = Family & { copyKind?: 'server' };

function serverFolder(family: Family, p: InstalledPlugin, root: string) {
    const entry = pluginDeclaration(p.name + '-' + family.key, p, true)?.entry;
    if (!entry || entry.command !== 'node' || (entry.type !== undefined && entry.type !== 'local' && entry.type !== 'stdio')) return;
    const args = entry.args;
    if (!Array.isArray(args) || args.length !== 2 || args[1] !== '--bundled' || typeof args[0] !== 'string') return;
    const match = /^\$\{(?:CLAUDE_|COPILOT_)?PLUGIN_ROOT\}\/(.+)\/server\.mjs$/.exec(args[0]);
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
    if (typeof pointer.folder !== 'string' || isAbsolute(pointer.folder) || pointer.folder.split(/[/\\]/).includes('..')) {
        throw metadataFailure(family.key + '.json');
    }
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
    if (release.extension !== family.marker || release.host !== 'copilot' || typeof release.version !== 'string') throw metadataFailure('release.json');
    const origin = p.marketplace ? 'marketplace:' + p.marketplace : p.directSourceId ? 'direct:' + p.directSourceId : 'path:' + root;
    const key = ownerKey(p.name, origin);
    const { ask, combine } = readSettings(join(folder, 'bundle.json'), { ask: family.askDefault });
    return { owner: p.name, root, folder, key, origin, version: release.version as string,
        plugin: p, ask, combine, permitted: (choice(family, home, key) ?? (ask ? 'off' : 'on')) === 'on' };
}

export type Member = NonNullable<ReturnType<typeof member>>;

function containsCopy(plugin: InstalledPlugin, folder: string) {
    if (typeof plugin.rootPath !== 'string' || !isAbsolute(plugin.rootPath)) return false;
    try { return folder.startsWith(realpathSync(plugin.rootPath) + sep); }
    catch { return folder.startsWith(resolve(plugin.rootPath) + sep); }
}

// Settings can be changed for disabled installations and for same-named copies.
export function installedMembers(family: CopilotFamily, plugins: InstalledPlugin[], home: string, folder?: string): Member[] {
    const copies: Member[] = [];
    let failure: LookupFailure | undefined;
    for (const plugin of plugins) {
        try {
            const copy = member(family, plugin, home);
            if (copy) copies.push(copy);
            else if (folder && containsCopy(plugin, folder)) {
                failure = metadataFailure(family.copyKind === 'server' ? 'the MCP server declaration' : 'the extension entry in plugin.json');
            }
        } catch (e) {
            if (folder && containsCopy(plugin, folder)) failure = e instanceof LookupFailure ? e : metadataFailure('the installed copy entry');
        }
    }
    if (failure && !copies.some(copy => copy.folder === folder)) throw failure;
    return copies;
}

export function inventory(family: CopilotFamily, plugins: InstalledPlugin[], home: string, folder?: string, atLaunch = false): Member[] {
    if (!validPlugins(plugins)) {
        if (folder) throw pluginListFailure();
        return [];
    }
    if (plugins.some(p => p.enabled && p.name === family.full)) return [];
    const enabled = plugins.filter(p => p.enabled);
    const copies = installedMembers(family, enabled.filter(p => enabled.filter(other => other.name === p.name).length === 1), home, folder);
    if (atLaunch && folder && !copies.some(m => m.folder === folder) && !plugins.some(p => !p.enabled && containsCopy(p, folder))) {
        throw new LookupFailure('Copilot could not confirm this copy’s enabled installation in plugins.list, so run copilot plugin list to check its source.');
    }
    return copies;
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

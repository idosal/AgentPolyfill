// Copilot supplies installation roots and server provenance separately.
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { LookupFailure } from './diagnostics.ts';

type Json = Record<string, unknown>;
const table = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const component = (s: unknown): s is string => typeof s === 'string' && /^[\w-][\w.-]*$/.test(s);
const rootKeys = ['CLAUDE_PLUGIN_ROOT', 'COPILOT_PLUGIN_ROOT', 'PLUGIN_ROOT'];
const dataKeys = ['CLAUDE_PLUGIN_DATA', 'COPILOT_PLUGIN_DATA', 'PLUGIN_DATA'];

export type InstalledPlugin = {
    name: string; marketplace: string; rootPath?: string; enabled: boolean; version?: string;
    source?: string; installed?: boolean; id?: string; directSourceId?: string;
};

export function validPlugins(rows: unknown): rows is InstalledPlugin[] {
    return Array.isArray(rows) && rows.every(p => p && typeof p.name === 'string' && typeof p.enabled === 'boolean');
}

function requireInside(root: string, path: string) {
    const rel = relative(root, path);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('Outside plugin');
}

// Check the nearest existing ancestor as well. A missing leaf beneath a symlink can escape.
function checkedPath(root: string, path: string) {
    requireInside(root, path);
    let parent = path;
    while (!lstatSync(parent, { throwIfNoEntry: false })) parent = dirname(parent);
    requireInside(realpathSync(root), realpathSync(parent));
    return path;
}

// JSON.parse keeps the last duplicate. A copy needs an unambiguous declaration.
function uniqueKeys(source: string) {
    const objects: Set<string>[] = [];
    for (const token of source.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?|[{}]/g)) {
        if (token[0] === '{') objects.push(new Set());
        else if (token[0] === '}') objects.pop();
        else if (token[1]) {
            const key: string = JSON.parse(token[0].slice(0, -token[1].length));
            const keys = objects.at(-1)!;
            if (keys.has(key)) throw Error('Duplicate plugin metadata key.');
            keys.add(key);
        }
    }
}

function json(root: string, file: string, unique = false): Json {
    if (file.split(/[/\\]/).includes('..')) throw new Error('Parent path in declaration');
    const path = checkedPath(root, resolve(root, file));
    if (!statSync(path).isFile()) throw new Error('Expected a file');
    const text = readFileSync(path, 'utf8');
    const data: unknown = JSON.parse(unique ? text.replace(/^\uFEFF/, '') : text);
    if (unique) uniqueKeys(text);
    if (!table(data)) throw new Error('Expected an object');
    return data;
}

function present(root: string, file: string) {
    return !!lstatSync(join(root, file), { throwIfNoEntry: false });
}

const schemas = ['1.0.0', '1.1.0'].map(v => 'https://agent-plugins.org/schemas/' + v + '/');
function declaration(root: string, plugin: InstalledPlugin, name: string, unique: boolean) {
    const read = (file: string) => {
        try { return json(root, file, unique); }
        catch {
            const leaf = basename(file);
            const label = /^[.\w-]{1,80}\.json$/.test(leaf) ? leaf : 'the referenced MCP configuration';
            throw new LookupFailure(`Copilot could not confirm the server declaration in ${label}, so open the installed plugin folder to check it.`);
        }
    };
    const rootManifest = present(root, 'plugin.json') ? read('plugin.json') : undefined;
    const schema = schemas.find(s => rootManifest?.$schema === s + 'plugin.schema.json');
    const manifestFile = ['.plugin/plugin.json', 'plugin.json', '.github/plugin/plugin.json', '.claude-plugin/plugin.json'].find(f => present(root, f));
    if (!manifestFile) return;
    const manifest = schema || manifestFile === 'plugin.json' ? rootManifest! : read(manifestFile);
    if (manifest.name !== plugin.name || manifest.version !== plugin.version || (!unique && manifest.userConfig)) return;
    let servers: unknown;
    if (schema) {
        const file = read('mcp.json');
        if (file.$schema !== schema + 'mcp.schema.json') return;
        servers = file.mcpServers;
    } else {
        if (String(rootManifest?.$schema).includes('agent-plugins.org')) return;
        const conventional = ['.mcp.json', '.github/mcp.json'];
        const sources = unique ? conventional.filter(f => present(root, f)) : [conventional.find(f => present(root, f))];
        const seen = new Set<string>();
        let selected = false;
        for (const source of [...sources, manifest.mcpServers]) {
            if (source === undefined) continue;
            let map = source;
            if (typeof source === 'string') {
                if (isAbsolute(source)) return;
                const path = resolve(root, source);
                if (seen.has(path)) continue;
                seen.add(path);
                // A shadowed reference can be absent when a conventional file takes precedence.
                if (selected && !present(root, source)) continue;
                const data = read(source);
                map = data.mcpServers ?? data;
            }
            if (selected && table(map) && Object.hasOwn(map, name)) return;
            if (!selected) servers = map;
            selected = true;
            if (!unique) break;
        }
    }
    if (table(servers) && Object.hasOwn(servers, name) && table(servers[name])) return { entry: servers[name], portable: !!schema };
}

export function pluginDeclaration(name: string, owner: InstalledPlugin, unique = false) {
    const root = owner.rootPath;
    if (!root || !isAbsolute(root) || (!unique && root.includes('$'))) return;
    const found = declaration(root, owner, name, unique);
    if (found) return { root, ...found };
}

export function resolvePluginEntry(found: NonNullable<ReturnType<typeof pluginDeclaration>>, owner: InstalledPlugin,
    home: string, env: NodeJS.ProcessEnv) {
    const { root, entry, portable } = found;
    if (entry.type !== undefined && typeof entry.type !== 'string') return;
    const local = typeof entry.command === 'string';
    const keys = ['type', 'tools', 'description', 'displayName', ...(local ? ['command', 'args', 'env', 'cwd'] : ['url', 'headers'])];
    if (Object.keys(entry).some(k => !keys.includes(k))) return;
    if (entry.tools !== undefined && (!Array.isArray(entry.tools) || !entry.tools.every(k => typeof k === 'string'))) return;
    if (entry.args !== undefined && (!Array.isArray(entry.args) || !entry.args.every(k => typeof k === 'string'))) return;
    const vars = local ? entry.env : entry.headers;
    if (vars !== undefined && (!table(vars) || !Object.values(vars).every(v => typeof v === 'string'))) return;

    const roots = Object.fromEntries(rootKeys.map(k => [k, root]));
    const values = [entry.command, entry.url, entry.cwd, ...(entry.args as string[] ?? []), ...Object.values(vars ?? {})];
    for (const value of values) {
        if (value === undefined) continue;
        if (typeof value !== 'string') return;
        // Only root substitution is shared by the portable stdio and legacy formats.
        // Private settings, data variables and references to another child env entry are ambiguous.
        for (const match of value.matchAll(/\$\{([^}]*)\}|\$([A-Za-z_]\w*)/g)) {
            const expression = match[1] ?? match[2]!;
            if (rootKeys.includes(expression) && local && match[1] === expression) continue;
            if (!portable && expression === 'PLUGIN_ROOT' && match[1] === expression) continue;
            const key = expression.split(':-')[0]!;
            if (portable || !/^[A-Za-z_]\w*$/.test(key) || /^(?:(?:CLAUDE_|COPILOT_)?PLUGIN_|COPILOT_EXTENSION_|SESSION_ID$)/.test(key)
                || env[key] === undefined || (local && vars && Object.hasOwn(vars, key))) return;
        }
    }
    if (!local) {
        return { root, entry: { ...entry, type: entry.type === 'streamable-http' ? 'http' : entry.type }, env: { ...env, ...roots } };
    }
    if (typeof entry.cwd === 'string' && entry.cwd.split(/[/\\]/).includes('..')) return;
    if (entry.cwd !== undefined && (typeof entry.cwd !== 'string' || (!isAbsolute(entry.cwd) && !/^\$\{(?:CLAUDE_|COPILOT_)?PLUGIN_ROOT\}(?:[/\\]|$)/.test(entry.cwd)))) return;
    if (table(vars) && [...dataKeys, ...rootKeys].some(key => Object.hasOwn(vars, key))) return;
    const childEnv = { ...(vars as Record<string, string>), ...roots };
    if (portable) {
        if (entry.cwd !== undefined && entry.cwd !== '${PLUGIN_ROOT}') return;
        const data = component(owner.marketplace) && component(owner.name) ? join(home, 'plugin-data', owner.marketplace, owner.name)
            : owner.marketplace === '' && /^[0-9a-f]{64}$/.test(owner.directSourceId ?? '') ? join(home, 'plugin-data', '_direct', owner.directSourceId!) : undefined;
        if (!data) return;
        for (const key of dataKeys) childEnv[key] = data;
    }
    return { root, entry: { ...entry, env: childEnv, cwd: entry.cwd ?? root }, env: { ...env, ...roots } };
}

export function checkLocalPaths(root: string, cfg: { command: string; args?: string[]; cwd?: string; env?: Record<string, string> }) {
    const cwd = checkedPath(root, cfg.cwd ?? root);
    if (!statSync(cwd).isDirectory()) throw new Error('Invalid working directory');
    const check = (value: string) => {
        if (/^https?:\/\//i.test(value)) return;
        const operand = value.replace(/^--?[\w-]+=/, '');
        if (operand.includes('\0') || /^file:|^~[/\\]/i.test(operand) || operand.split(/[/\\]/).includes('..')) throw new Error('Unresolved path');
        checkedPath(root, resolve(cwd, operand));
    };
    if (/[/\\]/.test(cfg.command)) {
        check(cfg.command);
        cfg.command = resolve(cwd, cfg.command);
    }
    for (const arg of cfg.args ?? []) check(arg);
    for (const [key, value] of Object.entries(cfg.env ?? {})) if (!dataKeys.includes(key) && !rootKeys.includes(key)) check(value);
}

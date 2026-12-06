import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

type Table = Record<string, unknown>;
const object = (v: unknown): v is Table => !!v && typeof v === 'object' && !Array.isArray(v);
const inside = (root: string, path: string) => {
    const rel = relative(root, path);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};

function confined(root: string, path: string): string {
    if (path.split(/[/\\]/).includes('..')) throw Error();
    const target = realpathSync(resolve(root, path));
    if (!inside(root, target)) throw Error();
    return target;
}

function readObject(root: string, file: string, limit = 4 * 1024 * 1024): Table {
    const path = confined(root, file), stat = statSync(path);
    if (!stat.isFile() || stat.size > limit) throw Error();
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!object(value)) throw Error();
    return value;
}

// Antigravity expands PLUGIN_ROOT in arguments, cwd and environment values.
// Accept standalone paths and --option=path. Other interpolations have no portable meaning.
function argument(value: string, root: string, cwd: string): string {
    const option = /^(--?[\w-]+=)(.*)$/.exec(value);
    const prefix = option?.[1] ?? '', raw = option?.[2] ?? value;
    const token = '${PLUGIN_ROOT}';
    if (raw === token || raw.startsWith(token + '/')) {
        return prefix + confined(root, root + raw.slice(token.length));
    }
    if (/[${}~\\]/.test(raw) || raw.split('/').includes('..')) throw Error();
    if (/^https?:\/\/\S+$/.test(raw)) return value;
    if (raw.includes('/') || (raw && lstatSync(join(cwd, raw), { throwIfNoEntry: false }))) {
        confined(root, resolve(cwd, raw));
    }
    return value;
}

function portable(v: unknown, root: string, name: string, self: string, env: NodeJS.ProcessEnv): Table | undefined {
    if (!object(v) || 'oauth' in v || 'authProviderType' in v || v.disabled === true) return;
    if ('variables' in v && (!Array.isArray(v.variables) || v.variables.length)) return;
    // Reject placeholders in fields that the host fills using private configuration.
    const { args = [], cwd = '.', env: vars = {}, ...literal } = v;
    if (JSON.stringify(literal).includes('${')) return;
    if (!('command' in v)) return v;
    if (typeof v.command !== 'string' || !v.command.trim() || v.command.split(/[/\\]/).includes('..')) return;
    if ('url' in v || 'serverUrl' in v || !Array.isArray(args) || !object(vars) || typeof cwd !== 'string') return;
    if ('PLUGIN_ROOT' in vars || 'PLUGIN_DATA' in vars) return;
    const expanded = argument(cwd, root, root);
    const dir = confined(root, expanded);
    if (!statSync(dir).isDirectory()) return;
    let command = v.command;
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.+-]*$/.test(command)) {
        command = confined(root, resolve(dir, command));
        if (!statSync(command).isFile()) return;
    }
    const expand = (value: unknown) => {
        if (typeof value !== 'string') throw Error();
        return argument(value, root, dir);
    };
    const childEnv = Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, expand(value)]));
    childEnv.PLUGIN_ROOT = root;
    if (env.PLUGIN_DATA) {
        if (!isAbsolute(env.PLUGIN_DATA) || basename(env.PLUGIN_DATA) !== self || basename(dirname(env.PLUGIN_DATA)) !== 'plugin_data') return;
        childEnv.PLUGIN_DATA = join(dirname(env.PLUGIN_DATA), name);
    }
    return { ...v, command, cwd: dir, args: args.map(expand), env: childEnv };
}

function transport(v: Table, base: string) {
    if (typeof v.command === 'string') {
        const env = object(v.env) ? { ...v.env } : {};
        delete env.PLUGIN_ROOT;
        delete env.PLUGIN_DATA;
        return [v.command, v.args ?? [], env, typeof v.cwd === 'string' ? resolve(base, v.cwd) : undefined];
    }
    return [v.serverUrl ?? v.url, v.headers ?? {}];
}

export type Installation = { name: string; root: string; entries: Table; declared: Table; keys: unknown[] };
export type Inventory = { full: boolean; switches: Table; plugins: Installation[] };

export function manifestAt(root: string, workspace = false) {
    const file = ['.antigravity-plugin/plugin.json', '.gemini-plugin/plugin.json', 'plugin.json']
        .find(f => lstatSync(join(root, f), { throwIfNoEntry: false }));
    if (!file || (workspace && realpathSync(join(root, file)) !== join(root, file))) return;
    return readObject(root, file, workspace ? 65536 : undefined);
}

function enabled(manifest: Table, choice: unknown) {
    return choice === undefined ? manifest.disabled !== true : object(choice) && choice.enabled === true;
}

export function enabledFullInstallation(root: string, switches: Table, workspace = false) {
    try {
        if (realpathSync(root) !== root) return false;
        const manifest = manifestAt(root, workspace);
        return manifest?.name === 'mcp-events' && enabled(manifest, switches[basename(root)]);
    } catch { return false; }
}

export function installedPlugins(file: string, personal: Table, self: string, env: NodeJS.ProcessEnv): Inventory | undefined {
    const directory = join(dirname(file), 'plugins');
    if (!existsSync(directory)) return;
    try {
        const config = realpathSync(dirname(file));
        const installs = confined(config, 'plugins');
        if (installs !== join(config, 'plugins')) return;
        const policy = existsSync(join(config, 'config.json')) ? readObject(config, 'config.json') : {};
        const switches = policy.plugins === undefined ? {} : policy.plugins;
        if (!object(switches)) return;
        const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
        const dirs = [...(env.PATH ?? '').split(delimiter), join(dirname(dirname(config)), '.local', 'bin')];
        const cli = dirs.filter(dir => isAbsolute(dir) && !inside(installs, dir)).map(dir => join(dir, exe)).find(path => existsSync(path) && !inside(installs, realpathSync(path)));
        if (!cli) return;
        const rows: unknown = JSON.parse(execFileSync(cli, ['plugin', 'list', '--json'], {
            cwd: config, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024
        }));
        if (!Array.isArray(rows) || !rows.every(object)) return;
        const counts = new Map<string, number>();
        for (const row of rows) if (typeof row.name === 'string') counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
        const held = Object.values(personal).filter(object).map(v => transport(v, config));
        const plugins: Installation[] = [];
        let full = !counts.has('mcp-events') && enabledFullInstallation(join(installs, 'mcp-events'), switches);
        for (const row of rows) {
            const { name, path, mcpServers } = row;
            if (row.enabled !== true || typeof name !== 'string' || counts.get(name) !== 1 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue;
            if (typeof path !== 'string' || !isAbsolute(path) || !Array.isArray(mcpServers)) continue;
            try {
                const root = realpathSync(path);
                if (root !== join(installs, name)) continue;
                const manifest = manifestAt(root);
                if (!manifest || !enabled(manifest, switches[name])) continue;
                if (manifest.name === 'mcp-events') full = true;
                if (manifest.name !== name) continue;
                const servers = readObject(root, 'mcp_config.json').mcpServers;
                if (!object(servers)) continue;
                const entries: Table = Object.create(null);
                for (const key of mcpServers) {
                    if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(key)) continue;
                    const label = name + '_' + key;
                    if (Object.hasOwn(personal, label) || !Object.hasOwn(servers, key)) continue;
                    try {
                        const entry = portable(servers[key], root, name, self, env);
                        if (entry && !held.some(t => isDeepStrictEqual(t, transport(entry, root)))) entries[label] = entry;
                    } catch { /* This declaration refers to an unresolved path or value. */ }
                }
                plugins.push({ name, root, entries, declared: servers, keys: mcpServers });
            } catch { /* The installation disappeared or its declaration cannot be read. */ }
        }
        return { full, switches, plugins };
    } catch { /* An unavailable inventory grants access to no plugin servers. */ }
    return;
}

/** Plugin server names include the declaring installation. */
export function pluginServers(file: string, personal: Table, self: string, env: NodeJS.ProcessEnv): Table {
    const found: Table = Object.create(null);
    for (const plugin of installedPlugins(file, personal, self, env)?.plugins ?? []) {
        if (plugin.name !== self) Object.assign(found, plugin.entries);
    }
    return found;
}

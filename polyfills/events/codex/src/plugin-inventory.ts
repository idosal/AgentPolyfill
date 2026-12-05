// Codex 0.172 reports the effective transport without its origin. Match local
// stdio transports to declarations in the enabled plugin's installed copy.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { findCodex } from './waker.ts';

type Table = Record<string, unknown>;
const table = (v: unknown): v is Table => typeof v === 'object' && v !== null && !Array.isArray(v);
const component = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(v);
export type Plugin = { name: string; id: string; root: string; servers: Table };

function inventory(kind: 'plugin' | 'mcp', env: NodeJS.ProcessEnv): unknown {
    const bin = findCodex(env);
    if (!bin) return;
    try {
        return JSON.parse(execFileSync(bin.command, [...bin.args, kind, 'list', '--json'], {
            encoding: 'utf8', env, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true
        }));
    } catch {
        return undefined;
    }
}

function inside(root: string, path: string): boolean {
    const rel = relative(root, path);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

function installedCopy(row: Table, home: string, entry?: string): Plugin | undefined {
    if (!component(row.name) || !component(row.version) || !component(row.marketplaceName)) return;
    let root = join(home, 'plugins', 'cache', row.marketplaceName, row.name, row.version);
    const read = (file: string): Table => {
        const path = realpathSync(resolve(root, file));
        if (!inside(root, path)) throw new Error('File outside plugin');
        const contents: unknown = JSON.parse(readFileSync(path, 'utf8'));
        if (!table(contents)) throw new Error('Expected an object');
        return contents;
    };
    try {
        root = realpathSync(root);
        if (entry && !inside(root, entry)) return;
        const manifest = read('.codex-plugin/plugin.json');
        if (manifest.name !== row.name) return;
        const file = manifest.mcpServers ?? './.mcp.json';
        if (typeof file !== 'string' || isAbsolute(file)) return;
        const servers = read(file).mcpServers;
        if (table(servers)) return { root, name: row.name, id: row.name + '@' + row.marketplaceName, servers };
    } catch {
        // A plugin can have no MCP servers or use a layout this reader cannot verify.
    }
}

function installed(env: NodeJS.ProcessEnv): Table[] | undefined {
    const list = inventory('plugin', env);
    if (!table(list) || !Array.isArray(list.installed)) return;
    if (!list.installed.every(p => table(p) && typeof p.name === 'string' && typeof p.installed === 'boolean' && typeof p.enabled === 'boolean')) return;
    return list.installed.filter(p => p.installed && p.enabled);
}

export function bundleOwner(entry: string, home: string, env: NodeJS.ProcessEnv): Plugin | undefined {
    if (env.MCP_EVENTS_OFF === '1') return;
    const enabled = installed(env);
    if (!enabled || enabled.some(p => p.name === 'mcp-events')) return;
    const path = realpathSync(entry);
    for (const row of enabled) {
        const plugin = installedCopy(row, home, path);
        if (!plugin || plugin.name === 'mcp' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(plugin.name)) continue;
        const launcher = plugin.servers[plugin.name + '-events'];
        const file = launcherFile(launcher);
        if (file && resolve(plugin.root, file) === path) return plugin;
    }
}

export function launcherFile(server: unknown): string | undefined {
    if (!table(server) || server.command !== 'node' || server.cwd !== '.') return;
    const args = server.args;
    if (Array.isArray(args) && args.length === 2 && args[1] === '--bundled' && typeof args[0] === 'string' && basename(args[0]) === 'helper.js') return args[0];
}

function matches(declared: Table, transport: Table, root: string, env: NodeJS.ProcessEnv): boolean {
    if (declared.enabled === false || declared.auth || declared.oauth || (declared.environment_id && declared.environment_id !== 'local')) return false;
    if (typeof declared.command !== 'string' || declared.command !== transport.command || transport.type !== 'stdio') return false;
    if (typeof declared.cwd !== 'string' || typeof transport.cwd !== 'string' || !isAbsolute(transport.cwd)) return false;
    try {
        const cwd = realpathSync(resolve(root, declared.cwd));
        if (!inside(root, cwd) || cwd !== realpathSync(transport.cwd)) return false;
    } catch {
        return false;
    }
    const forwarded = declared.env_vars ?? [];
    if (!Array.isArray(forwarded) || !forwarded.every(key => typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
        && env[key] !== undefined && (!table(declared.env) || !Object.hasOwn(declared.env, key)))) return false;
    return isDeepStrictEqual(declared.args ?? [], transport.args) && isDeepStrictEqual(declared.env ?? {}, transport.env ?? {})
        && isDeepStrictEqual(declared.env_vars ?? [], transport.env_vars ?? []);
}

export function pluginServers(home: string, env: NodeJS.ProcessEnv, owner?: Plugin): Table {
    if (!owner && !existsSync(join(home, 'plugins', 'cache'))) return {};
    const plugins = owner ? [owner] : (installed(env) ?? []).filter(p => p.name !== 'mcp-events').flatMap(p => installedCopy(p, home) ?? []);
    if (!plugins.length) return {};
    const rows = inventory('mcp', env);
    if (!Array.isArray(rows)) return {};
    const found = new Map<string, Table>();
    for (const row of rows) {
        if (!table(row) || row.enabled !== true || row.disabled_reason || row.auth_status !== 'unsupported' || typeof row.name !== 'string' || !table(row.transport)) continue;
        for (const plugin of plugins) {
            const declared = plugin.servers[row.name];
            if (!table(declared) || launcherFile(declared) || !matches(declared, row.transport, plugin.root, env)) continue;
            found.set(row.name, row.transport);
        }
    }
    return Object.fromEntries(found);
}

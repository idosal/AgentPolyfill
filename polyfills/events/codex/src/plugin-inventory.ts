// Codex 0.172 reports the effective transport without its origin. Match local
// stdio transports to declarations in the enabled plugin's installed copy.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { bundleSettings, choice, choiceFile } from './bundle-choice.ts';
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
        const stat = statSync(path);
        if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Unreadable plugin metadata');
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

type BundlePlan = { owner: Plugin; members: Plugin[]; pending?: boolean; follower?: boolean; wait?: boolean; rows?: unknown[] };

function bundleEntry(plugin: Plugin): string | undefined {
    if (plugin.name === 'mcp' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(plugin.name)) return;
    const file = launcherFile(plugin.servers[plugin.name + '-events']);
    if (!file || isAbsolute(file)) return;
    const path = resolve(plugin.root, file);
    try {
        if (inside(plugin.root, path) && realpathSync(path) === path && statSync(path).isFile()) return path;
    } catch { /* This launcher cannot participate. */ }
}

// SemVer precedence ignores build metadata and compares numeric identifiers by value.
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
function versionAt(entry: string): string[] {
    const path = join(dirname(entry), 'package.json');
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 16_384) throw Error('Unreadable bundle version');
    const pkg = JSON.parse(readFileSync(path, 'utf8'));
    const match = typeof pkg.version === 'string' && versionPattern.exec(pkg.version);
    if (pkg.name !== 'mcp-events-codex' || !match) throw Error('Unknown bundle version');
    const pre = match[4]?.split('.') ?? [];
    if (pre.some((part: string) => /^0\d+$/.test(part))) throw Error('Unknown prerelease');
    return [...match.slice(1, 4), ...pre];
}

function newest(a: string[], b: string[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i], y = b[i];
        if (x === y) continue;
        // A release outranks any prerelease. Among prereleases a longer equal prefix wins.
        if (x === undefined) return i === 3 ? -1 : 1;
        if (y === undefined) return i === 3 ? 1 : -1;
        const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
        if (nx !== ny) return nx ? 1 : -1;
        if (nx && x.length !== y.length) return y.length - x.length;
        return x < y ? 1 : -1;
    }
    return 0;
}

export function bundlePlan(entry: string, home: string, env: NodeJS.ProcessEnv): BundlePlan | undefined {
    if (env.MCP_EVENTS_OFF === '1') return;
    const enabled = installed(env);
    if (!enabled || enabled.some(p => p.name === 'mcp-events')) return;
    const path = realpathSync(entry);
    let owner: Plugin | undefined;
    for (const row of enabled) {
        const plugin = installedCopy(row, home, path);
        if (plugin && bundleEntry(plugin) === path) { owner = plugin; break; }
    }
    if (!owner) return;
    const solo = { owner, members: [owner] };
    const settings = bundleSettings(path);
    if (settings.ask) {
        const answer = choice(choiceFile(home, owner.id));
        if (answer === 'off') return { owner, members: [] };
        if (answer === 'pending') return { ...solo, pending: true };
    }
    if (!settings.combine) return solo;
    const backup = { ...solo, wait: true };
    if (enabled.length > 128) return backup;
    const rows = inventory('mcp', env);
    if (!Array.isArray(rows)) return { ...backup, rows: [] };
    const fallback = { ...backup, rows };
    try {
        const controls = (plugin: Plugin) => {
            const launcher = plugin.servers[plugin.name + '-events'];
            const env = table(launcher) && table(launcher.env) ? launcher.env : {};
            return ['CODEX_HOME', 'HOME', 'PATH', 'MCP_EVENTS_CODEX_BIN', 'MCP_EVENTS_CODEX_REMOTE'].map(key => env[key]);
        };
        const ownControls = controls(owner);
        const candidates: { plugin: Plugin; version: string[] }[] = [];
        for (const row of enabled) {
            const key = row.name + '-events';
            const effective = rows.find(r => table(r) && r.name === key && r.enabled === true && !r.disabled_reason);
            if (!effective) continue;
            const plugin = row.name === owner.name && row.name + '@' + row.marketplaceName === owner.id ? owner : installedCopy(row, home);
            if (!plugin) return fallback;
            const declared = plugin.servers[key];
            if (!launcherFile(declared)) continue;
            const file = bundleEntry(plugin);
            if (!file || !table(declared) || !table(effective.transport) ||
                !matches(declared, effective.transport, plugin.root, env, true)) return fallback;
            if (table(declared.env) && declared.env.MCP_EVENTS_OFF === '1') continue;
            const options = bundleSettings(file);
            if (!options.combine || (options.ask && choice(choiceFile(home, plugin.id)) !== 'on')) continue;
            if (!isDeepStrictEqual(controls(plugin), ownControls)) return fallback;
            candidates.push({ plugin, version: versionAt(file) });
        }
        if (!candidates.some(c => c.plugin.id === owner.id) || new Set(candidates.map(c => c.plugin.name)).size !== candidates.length) return fallback;
        candidates.sort((a, b) => newest(a.version, b.version) || (a.plugin.name < b.plugin.name ? -1 : 1));
        return { owner, members: candidates.map(c => c.plugin), rows, wait: candidates.length === 1, follower: candidates[0]!.plugin.id !== owner.id };
    } catch { return fallback; }
}

export function launcherFile(server: unknown): string | undefined {
    if (!table(server) || server.command !== 'node' || server.cwd !== '.') return;
    const args = server.args;
    if (Array.isArray(args) && args.length === 2 && args[1] === '--bundled' && typeof args[0] === 'string' && basename(args[0]) === 'helper.js') return args[0];
}

function matches(declared: Table, transport: Table, root: string, env: NodeJS.ProcessEnv, launcher = false): boolean {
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
        && (launcher || env[key] !== undefined) && (!table(declared.env) || !Object.hasOwn(declared.env, key)))) return false;
    return isDeepStrictEqual(declared.args ?? [], transport.args) && isDeepStrictEqual(declared.env ?? {}, transport.env ?? {})
        && isDeepStrictEqual(declared.env_vars ?? [], transport.env_vars ?? []);
}

export function pluginServers(home: string, env: NodeJS.ProcessEnv, owner?: Plugin, inventoryRows?: unknown[]): Table {
    if (!owner && !existsSync(join(home, 'plugins', 'cache'))) return {};
    const plugins = owner ? [owner] : (installed(env) ?? []).filter(p => p.name !== 'mcp-events').flatMap(p => installedCopy(p, home) ?? []);
    if (!plugins.length) return {};
    const rows = inventoryRows ?? inventory('mcp', env);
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

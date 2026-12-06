// Codex 0.172 reports the effective transport without its origin. Match local
// transports to declarations in the enabled plugin's installed copy.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { codexCopy } from '../../../core/src/bundle/copyServer.ts';
import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import type { createChoices } from './choice.ts';

export type CodexOptions = {
    findCodex: (env: NodeJS.ProcessEnv) => { command: string; args: string[] } | undefined;
    /** Additional launcher env keys whose literal values must agree before copies combine. */
    launcherEnv: readonly string[];
    /** First semantic version whose installed helper accepts --choice on|off|reset. */
    directChoiceVersion: string;
};

type Table = Record<string, unknown>;
const table = (v: unknown): v is Table => typeof v === 'object' && v !== null && !Array.isArray(v);
const component = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(v);
export type Plugin = { name: string; id: string; root: string; servers: Table };

export type BundleMember = Plugin & { defaultEntry?: string };
export type BundlePlan = { owner: BundleMember; members: BundleMember[]; pending?: boolean; follower?: boolean; wait?: boolean; rows?: unknown[] };

function inside(root: string, path: string): boolean {
    const rel = relative(root, path);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

function readPluginFile(root: string, file: string): Table {
    const path = realpathSync(resolve(root, file));
    if (!inside(root, path)) throw new Error('File outside plugin');
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Unreadable plugin metadata');
    const contents: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!table(contents)) throw new Error('Expected an object');
    return contents;
}

function installedCopy(row: Table, home: string, entry?: string): Plugin | undefined {
    if (!component(row.name) || !component(row.version) || !component(row.marketplaceName)) return;
    let root = join(home, 'plugins', 'cache', row.marketplaceName, row.name, row.version);
    try {
        root = realpathSync(root);
        if (entry && !inside(root, entry)) return;
        const manifest = readPluginFile(root, '.codex-plugin/plugin.json');
        if (manifest.name !== row.name) return;
        const file = manifest.mcpServers ?? './.mcp.json';
        if (typeof file !== 'string' || isAbsolute(file)) return;
        const servers = readPluginFile(root, file).mcpServers;
        if (table(servers)) return { root, name: row.name, id: row.name + '@' + row.marketplaceName, servers };
    } catch {
        // A plugin can have no MCP servers or use a layout this reader cannot verify.
    }
}

// SemVer precedence ignores build metadata and compares numeric identifiers by value.
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
function versionParts(version: unknown): string[] {
    const match = typeof version === 'string' && versionPattern.exec(version);
    if (!match) throw Error('Unknown bundle version');
    const pre = match[4]?.split('.') ?? [];
    if (pre.some(part => /^0\d+$/.test(part))) throw Error('Unknown prerelease');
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

export function launcherFile(server: unknown, allowFlagless = false): string | undefined {
    if (!table(server) || !Array.isArray(server.args)) return;
    const candidate = allowFlagless && server.args.length === 1
        ? { command: server.command, cwd: server.cwd, args: [server.args[0], '--bundled'] }
        : server;
    if (codexCopy(candidate)) return server.args[0];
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

// Codex 0.172.0 reports absent HTTP transport fields as null.
function httpTransport(d: Table): Table | undefined {
    if (typeof d.url !== 'string' || !/^https?:\/\//i.test(d.url) || d.command !== undefined ||
        (d.type !== undefined && d.type !== 'http' && d.type !== 'streamable_http') ||
        d.headers !== undefined || d.http_headers_helper != null || d.auth || d.oauth ||
        d.enabled === false || (d.environment_id && d.environment_id !== 'local')) return;
    const variable = (value: unknown) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value)
        && !Object.hasOwn(Object.prototype, value);
    if (d.bearer_token_env_var != null && !variable(d.bearer_token_env_var)) return;
    for (const [headers, valid] of [[d.http_headers, (v: unknown) => typeof v === 'string'], [d.env_http_headers, variable]] as const) {
        if (headers != null && (!table(headers) || !Object.entries(headers).every(([key, value]) =>
            !Object.hasOwn(Object.prototype, key) && valid(value)))) return;
    }
    const t = { type: 'streamable_http', url: d.url, bearer_token_env_var: d.bearer_token_env_var ?? null,
        http_headers: d.http_headers ?? null, env_http_headers: d.env_http_headers ?? null, http_headers_helper: null };
    if (!JSON.stringify(t).includes('${')) return t;
}

export function createInventory(family: Family, options: CodexOptions, choices: ReturnType<typeof createChoices>) {
    const { bundleSettings, choice, choiceFile } = choices;
    const { findCodex } = options;
    const suffix = '-' + family.key;
    const controlKeys = ['CODEX_HOME', 'HOME', 'PATH', ...options.launcherEnv];
    const directChoiceVersion = versionParts(options.directChoiceVersion);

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

    // The entry path identifies an installed copy even when its launcher changes CODEX_HOME.
    function requiresBundle(path: string): boolean {
        for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
            const cache = dirname(dirname(dirname(dir)));
            const cached = basename(cache) === 'cache' && basename(dirname(cache)) === 'plugins';
            if (!cached && !existsSync(join(dir, '.codex-plugin'))) continue;
            if (path !== join(dir, 'dist', 'helper.js') || (cached && basename(dirname(dir)) !== family.full)) return true;
            try {
                if (readPluginFile(realpathSync(dir), '.codex-plugin/plugin.json').name !== family.full) return true;
            } catch { return true; }
        }
        return false;
    }

    function installed(env: NodeJS.ProcessEnv): Table[] | undefined {
        const list = inventory('plugin', env);
        if (!table(list) || !Array.isArray(list.installed)) return;
        if (!list.installed.every(p => table(p) && typeof p.name === 'string' && typeof p.installed === 'boolean' && typeof p.enabled === 'boolean')) return;
        return list.installed.filter(p => p.installed && p.enabled);
    }

    function permission(home: string, plugin: Plugin, ask: boolean) {
        const answer = choice(choiceFile(home, plugin.id));
        return answer === 'pending' && !ask ? 'on' : answer;
    }

    function bundleEntry(plugin: Plugin, key = family.key): string | undefined {
        if (plugin.name === 'mcp' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(plugin.name)) return;
        const launcher = plugin.servers[plugin.name + '-' + key];
        const file = launcherFile(launcher, true);
        if (!file || isAbsolute(file)) return;
        const path = resolve(plugin.root, file);
        try {
            if (!inside(plugin.root, path) || realpathSync(path) !== path || !statSync(path).isFile()) return;
            if (!codexCopy(launcher)) {
                // A flagless helper is a copy only when its installed package identifies the family.
                versionAt(path, key === family.key ? family.marker : 'mcp-' + key + '-codex');
            }
            return path;
        } catch { /* This launcher cannot participate. */ }
    }

    function versionAt(entry: string, marker = family.marker): string[] {
        const path = join(dirname(entry), 'package.json');
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > 16_384) throw Error('Unreadable bundle version');
        const pkg = JSON.parse(readFileSync(path, 'utf8'));
        if (pkg.name !== marker) throw Error('Unknown bundle version');
        return versionParts(pkg.version);
    }

    function bundlePlan(entry: string, home: string, env: NodeJS.ProcessEnv): BundlePlan | undefined {
        if (familyOff(family, env)) return;
        const enabled = installed(env);
        if (!enabled || enabled.some(p => p.name === family.full)) return;
        const path = realpathSync(entry);
        let owner: BundleMember | undefined;
        for (const row of enabled) {
            const plugin = installedCopy(row, home, path);
            if (plugin && bundleEntry(plugin) === path) { owner = plugin; break; }
        }
        if (!owner) return;
        const settings = bundleSettings(path);
        const answer = permission(home, owner, settings.ask);
        if (answer === 'off') return { owner, members: [] };
        if (!settings.ask) owner.defaultEntry = path;
        const solo = { owner, members: [owner] };
        if (answer === 'pending') return { ...solo, pending: true };
        if (!settings.combine) return solo;
        const backup = { ...solo, wait: true };
        if (enabled.length > 128) return backup;
        const rows = inventory('mcp', env);
        if (!Array.isArray(rows)) return { ...backup, rows: [] };
        const fallback = { ...backup, rows };
        try {
            const controls = (plugin: Plugin) => {
                const launcher = plugin.servers[plugin.name + suffix];
                const env = table(launcher) && table(launcher.env) ? launcher.env : {};
                return controlKeys.map(key => env[key]);
            };
            const ownControls = controls(owner);
            const candidates: { plugin: BundleMember; version: string[] }[] = [];
            for (const row of enabled) {
                const key = row.name + suffix;
                const effective = rows.find(r => table(r) && r.name === key && r.enabled === true && !r.disabled_reason);
                if (!effective) continue;
                const plugin = row.name === owner.name && row.name + '@' + row.marketplaceName === owner.id ? owner : installedCopy(row, home);
                if (!plugin) return fallback;
                const declared = plugin.servers[key];
                const file = bundleEntry(plugin);
                if (!file && !launcherFile(declared)) continue;
                if (!file || !table(declared) || !table(effective.transport) ||
                    !matches(declared, effective.transport, plugin.root, env, true)) return fallback;
                if (table(declared.env) && familyOff(family, declared.env)) continue;
                const settings = bundleSettings(file);
                if (!settings.combine || permission(home, plugin, settings.ask) !== 'on') continue;
                if (!isDeepStrictEqual(controls(plugin), ownControls)) return fallback;
                const version = versionAt(file);
                // Advertise a settings command only for a copy that implements it.
                const defaultEntry = !settings.ask && newest(version, directChoiceVersion) <= 0 ? file : undefined;
                candidates.push({ plugin: { ...plugin, defaultEntry }, version });
            }
            if (!candidates.some(c => c.plugin.id === owner.id) || new Set(candidates.map(c => c.plugin.name)).size !== candidates.length) return fallback;
            candidates.sort((a, b) => newest(a.version, b.version) || (a.plugin.name < b.plugin.name ? -1 : 1));
            return { owner, members: candidates.map(c => c.plugin), rows, wait: candidates.length === 1, follower: candidates[0]!.plugin.id !== owner.id };
        } catch { return fallback; }
    }

    function isCopyServer(plugin: Plugin, name: string, declared: Table): boolean {
        if (codexCopy(declared)) return true;
        const prefix = plugin.name + '-';
        if (!name.startsWith(prefix) || !launcherFile(declared, true)) return false;
        const key = name.slice(prefix.length);
        return /^[a-z][a-z0-9-]{0,31}$/.test(key) && !!bundleEntry(plugin, key);
    }

    function pluginServers(home: string, env: NodeJS.ProcessEnv, personal: Table, owner?: Plugin, inventoryRows?: unknown[]): Table {
        if (!existsSync(join(home, 'plugins', 'cache'))) return {};
        const copies = () => (installed(env) ?? []).flatMap(p => installedCopy(p, home) ?? []);
        const plugins = owner ? [owner] : copies();
        if (!plugins.length) return {};
        const rows = inventoryRows ?? inventory('mcp', env);
        if (!Array.isArray(rows)) return {};
        const found = new Map<string, Table>();
        let all = owner ? undefined : plugins;
        for (const row of rows) {
            if (!table(row) || row.enabled !== true || row.disabled_reason || typeof row.name !== 'string' || !table(row.transport)) continue;
            const name = row.name;
            if (Object.hasOwn(personal, name) || !plugins.some(p => p.name !== family.full && Object.hasOwn(p.servers, name))) continue;
            if (row.transport.type === 'streamable_http') {
                if (!['unknown', 'unsupported', 'bearer_token'].includes(String(row.auth_status))) continue;
                const owners = (all ??= copies()).filter(p => Object.hasOwn(p.servers, name));
                if (owners.length !== 1 || owners[0]!.name === family.full || (owner && owners[0]!.id !== owner.id)) continue;
                const declared = owners[0]!.servers[name];
                if (!table(declared) || !isDeepStrictEqual(httpTransport(declared), row.transport)) continue;
                if (Object.values(personal).some(s => table(s) && s.url === declared.url)) continue;
                found.set(name, { url: declared.url, http_headers: declared.http_headers,
                    env_http_headers: declared.env_http_headers, bearer_token_env_var: declared.bearer_token_env_var });
            } else if (row.auth_status === 'unsupported') {
                for (const plugin of plugins) {
                    const declared = plugin.servers[name];
                    if (plugin.name === family.full || !table(declared) || isCopyServer(plugin, name, declared) ||
                        !matches(declared, row.transport, plugin.root, env)) continue;
                    found.set(name, row.transport);
                }
            }
        }
        return Object.fromEntries(found);
    }

    return { requiresBundle, bundlePlan, pluginServers };
}

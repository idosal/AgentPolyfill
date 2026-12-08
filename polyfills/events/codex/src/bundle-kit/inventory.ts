// Codex 0.172 reports the effective transport without its origin. Match local
// transports to declarations in the enabled plugin's installed copy.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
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

export type BundleMember = Plugin & { copyFolder: string; defaultEntry?: string };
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

export type Listing = { value?: unknown; refused?: boolean };

/** Whether a failed run of Codex is its own refusal: it ran to the end and exited with a failure status. */
export function refusal(error: unknown): boolean {
    const e = error as { status?: unknown; signal?: unknown; code?: unknown };
    return typeof e.status === 'number' && e.status !== 0 && e.signal == null && e.code === undefined;
}

export type PluginRows = {
    /** Absent when Codex refused the whole listing and the listings by name could not stand in for it. */
    installed?: unknown[];
    /** Codex refused the whole listing. */
    refused: boolean;
    /** Cache folders of marketplaces whose listing by name Codex refused. */
    broken: string[];
    /** Cache folders for which the listing by name held no plugin. */
    empty: string[];
};

/**
 * The installed rows of `codex plugin list --json`. Codex 0.172 refuses its whole plugin listing when it
 * cannot load one configured marketplace, for example a local one whose folder was deleted. It still
 * lists each of the others by name, so the rows then come from one listing for each folder of the plugin
 * cache. A listing by name that gives no answer leaves nothing to stand in: only a refusal is the same
 * for every copy that asks. `list` runs the listing with extra arguments.
 */
export function pluginRows(list: (extra: string[]) => Listing, home: string): PluginRows | undefined {
    const rows = (v: unknown) => table(v) && Array.isArray(v.installed) ? v.installed as unknown[] : undefined;
    const all = list([]);
    if (!all.refused) {
        const installed = rows(all.value);
        return installed && { installed, refused: false, broken: [], empty: [] };
    }
    const none: PluginRows = { refused: true, broken: [], empty: [] };
    let names: string[];
    try {
        names = readdirSync(join(home, 'plugins', 'cache'), { withFileTypes: true })
            .filter(d => d.isDirectory() || d.isSymbolicLink()).map(d => d.name).sort();
    } catch { return none; }
    if (names.length > 64) return none;
    const installed: unknown[] = [], broken: string[] = [], empty: string[] = [];
    for (const name of names) {
        const answer = list(['--marketplace', name]);
        const part = rows(answer.value)?.filter(p => table(p) && p.marketplaceName === name);
        if (!part && !answer.refused) return none;
        if (!part) broken.push(name);
        else if (part.length) installed.push(...part);
        else empty.push(name);
    }
    return { installed, refused: true, broken, empty };
}

/**
 * The MCP server names that the installed copies under these cache folders declare. Undefined when one
 * of them cannot be read, so that every name then counts as declared. Codex 0.172 loads a plugin by its
 * own manifest or a Claude one, and reads the default `.mcp.json` whatever the manifest names.
 */
export function cachedServerNames(home: string, marketplaces: string[]): Set<string> | undefined {
    const names = new Set<string>();
    const folders = (dir: string) => readdirSync(dir, { withFileTypes: true })
        .filter(d => d.isDirectory() || d.isSymbolicLink()).map(d => join(dir, d.name));
    const add = (servers: Table) => {
        for (const key of Object.keys(servers)) names.add(key);
    };
    const read = (root: string, file: string) => {
        if (!existsSync(resolve(root, file))) return;
        const { mcpServers, ...rest } = readPluginFile(root, file);
        add(table(mcpServers) ? { ...mcpServers, ...rest } : mcpServers === undefined ? rest : { mcpServers, ...rest });
    };
    try {
        let seen = 0;
        for (const marketplace of marketplaces) {
            for (const plugin of folders(join(home, 'plugins', 'cache', marketplace))) {
                for (const version of folders(plugin)) {
                    if (++seen > 256) return;
                    const root = realpathSync(version);
                    read(root, '.mcp.json');
                    for (const manifest of ['.codex-plugin/plugin.json', '.claude-plugin/plugin.json']) {
                        if (!existsSync(join(root, manifest))) continue;
                        const file = readPluginFile(root, manifest).mcpServers;
                        if (table(file)) add(file);
                        else if (typeof file === 'string' && !isAbsolute(file)) read(root, file);
                        else if (file !== undefined && typeof file !== 'string') return;
                    }
                }
            }
        }
        return names;
    } catch { return; }
}

// Whether a path lies in a marketplace's cache folder, as spelled or once links and letter case are resolved.
function within(home: string, marketplace: string, paths: string[]): boolean {
    const actual = (path: string) => {
        try { return realpathSync.native(path); } catch { return path; }
    };
    const folder = join(home, 'plugins', 'cache', marketplace), real = actual(folder);
    return paths.some(path => inside(folder, path) || inside(real, actual(path)));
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
function httpTransport(d: Table, publisherLogin: boolean): Table | undefined {
    if (typeof d.url !== 'string' || !/^https?:\/\//i.test(d.url) || d.command !== undefined ||
        (d.type !== undefined && d.type !== 'http' && d.type !== 'streamable_http') ||
        d.headers !== undefined || d.http_headers_helper != null || d.auth || (d.oauth != null && (!publisherLogin || !table(d.oauth))) ||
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

    function listing(args: string[], env: NodeJS.ProcessEnv, timeout = 5000): Listing {
        const bin = findCodex(env);
        if (!bin || timeout <= 0) return {};
        try {
            return { value: JSON.parse(execFileSync(bin.command, [...bin.args, ...args], {
                encoding: 'utf8', env, timeout, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
                stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true
            })) };
        } catch (e) {
            return { refused: refusal(e) };
        }
    }

    const inventory = (kind: 'plugin' | 'mcp', env: NodeJS.ProcessEnv): unknown => listing([kind, 'list', '--json'], env).value;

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

    // `rows` are the installed and enabled plugins. They are absent when Codex refused its listing and nothing stood in.
    type Scan = Omit<PluginRows, 'installed'> & { rows?: Table[]; elsewhere?: { names?: Set<string> } };
    // After a refusal, the scan a plan was made from also answers for the MCP rows read with it.
    const scans = new WeakMap<Table, Scan>();

    function installed(home: string, env: NodeJS.ProcessEnv): Scan | undefined {
        // The listings by name share one more allowance of the same length.
        let deadline: number | undefined;
        const list = pluginRows(extra => {
            const timeout = extra.length ? (deadline ??= Date.now() + 5000) - Date.now() : 5000;
            return listing(['plugin', 'list', '--json', ...extra], env, timeout);
        }, home);
        if (!list) return;
        const { installed: all, ...scan } = list;
        if (!all) return scan;
        const valid = (p: unknown): p is Table => table(p) && typeof p.name === 'string' && typeof p.installed === 'boolean' && typeof p.enabled === 'boolean';
        if (!all.every(valid)) return;
        return { ...scan, rows: all.filter(p => p.installed && p.enabled) };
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

    // Whether a cache folder holds files of the full plugin, in any version.
    function holdsFull(home: string, marketplace: string): boolean {
        const absent = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes(String((e as NodeJS.ErrnoException).code));
        const dir = join(home, 'plugins', 'cache', marketplace, family.full);
        try {
            return readdirSync(dir).some(version => {
                try { return readdirSync(join(dir, version)).length > 0; } catch (e) { return !absent(e); }
            });
        } catch (e) {
            return !absent(e);
        }
    }

    // After a refusal, `blockedBy` names the cache folders Codex gave no plugins for that decide for this
    // copy: one that holds it, and any that holds the full plugin, which may still be on. `refused` says
    // that nothing stood in for the listing, or that what did does not list this copy's plugin.
    function verify(entry: string, home: string, env: NodeJS.ProcessEnv): { plan?: BundlePlan; blockedBy: string[]; refused?: boolean } {
        if (familyOff(family, env)) return { blockedBy: [] };
        const scan = installed(home, env);
        if (!scan) return { blockedBy: [] };
        if (!scan.rows) return { blockedBy: [], refused: true };
        if (scan.rows.some(p => p.name === family.full)) return { blockedBy: [] };
        let path: string;
        try { path = realpathSync(entry); } catch { return { blockedBy: [] }; }
        const spellings = [path, resolve(process.argv[1] ?? path)];
        const blockedBy = [...scan.broken, ...scan.empty].sort()
            .filter(name => within(home, name, spellings) || holdsFull(home, name));
        if (blockedBy.length) return { blockedBy };
        const plan = planFor(path, home, env, scan);
        return { plan, blockedBy, refused: scan.refused && !plan };
    }

    /** Why Codex's own listing leaves this copy unverified, for a message. */
    function unlisted(blockedBy: string[], refused?: boolean): string | undefined {
        if (blockedBy.length) return `cannot list its plugins and lists none for ${blockedBy.join(', ')}`;
        if (refused) return 'cannot list its plugins';
    }

    const said = new Set<string>();
    function bundlePlan(entry: string, home: string, env: NodeJS.ProcessEnv): BundlePlan | undefined {
        const { plan, blockedBy, refused } = verify(entry, home, env);
        const why = unlisted(blockedBy, refused);
        if (why && !said.has(why)) {
            said.add(why);
            process.stderr.write(`${family.label}: Codex ${why}, so this copy stays off. Run codex plugin list to see why.\n`);
        }
        return plan;
    }

    function planFor(path: string, home: string, env: NodeJS.ProcessEnv, scan: Scan): BundlePlan | undefined {
        const enabled = scan.rows ?? [];
        const hidden = [...scan.broken, ...scan.empty];
        let owner: BundleMember | undefined;
        for (const row of enabled) {
            const plugin = installedCopy(row, home, path);
            if (plugin && bundleEntry(plugin) === path) { owner = { ...plugin, copyFolder: dirname(path) }; break; }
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
        if (scan.refused) for (const row of rows) if (table(row)) scans.set(row, scan);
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
                const plugin: Plugin | undefined = row.name === owner.name && row.name + '@' + row.marketplaceName === owner.id ? owner : installedCopy(row, home);
                if (!plugin) return fallback;
                // A peer whose files lie in a folder Codex gave no plugins for stays off by itself.
                const { root } = plugin;
                if (plugin !== owner && hidden.some(name => within(home, name, [root]))) continue;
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
                candidates.push({ plugin: { ...plugin, copyFolder: dirname(file), defaultEntry }, version });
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
        let scan = inventoryRows?.flatMap(row => table(row) ? scans.get(row) ?? [] : [])[0], scanned = !!scan;
        const current = () => {
            if (!scanned) scan = installed(home, env);
            scanned = true;
            return scan;
        };
        const copies = () => (current()?.rows ?? []).flatMap(p => installedCopy(p, home) ?? []);
        // A copy in a marketplace Codex refused to list may declare the same server.
        const shadowed = (name: string) => {
            const scan = current();
            if (!scan?.broken.length) return false;
            scan.elsewhere ??= { names: cachedServerNames(home, scan.broken) };
            return !scan.elsewhere.names || scan.elsewhere.names.has(name);
        };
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
                const publisherLogin = family.id === 'skills' || family.id === 'events';
                const independent = publisherLogin && ['not_logged_in', 'o_auth'].includes(String(row.auth_status)) && !row.transport.bearer_token_env_var && !row.transport.http_headers && !row.transport.env_http_headers;
                if (!independent && !['unknown', 'unsupported', 'bearer_token'].includes(String(row.auth_status))) continue;
                const owners = (all ??= copies()).filter(p => Object.hasOwn(p.servers, name));
                if (owners.length !== 1 || owners[0]!.name === family.full || (owner && owners[0]!.id !== owner.id)) continue;
                if (shadowed(name)) continue;
                const declared = owners[0]!.servers[name];
                if (!table(declared) || !isDeepStrictEqual(httpTransport(declared, publisherLogin), row.transport)) continue;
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

    return { requiresBundle, bundlePlan, verify, unlisted, pluginServers };
}

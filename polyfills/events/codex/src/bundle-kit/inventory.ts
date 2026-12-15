// Codex 0.172 reports the effective transport without its origin. Match local
// transports to declarations in the enabled plugin's installed copy.
import { startupInventory, startupLauncher } from './startup-inventory.ts';
import { localStreams, startupStreams } from './startup.ts';
import { type StartupAccount, accountMarketplace, accountRows, checkAccount, hasAccountCache, readMcpRows, readStdioRows, supportsListChanged } from './account.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readList } from '../../../core/src/bundle/settings.ts';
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
export type BundlePlan = { owner: BundleMember; members: BundleMember[]; omitted?: boolean; pending?: boolean; follower?: boolean; wait?: boolean; rows?: unknown[]; loadRows?: () => Promise<unknown[]>;
    // Fresh effective policy for one session. Only a named stdio lookup carries tool rules.
    sessionRows?: (thread?: string, startup?: StartupAccount) => Promise<{ rows: unknown[]; named?: ReadonlyMap<string, unknown>; verify?: (name: string) => Promise<boolean> }>;
};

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

// The early entry can only decline to serve. Unrecognized layouts, changed
// declarations and shared launchers go through the normal inventory election.
export function excludedLauncher(entry: string, home: string, key: string): string | undefined {
    const [marketplaceName, name, version] = relative(join(home, 'plugins', 'cache'), entry).split(sep);
    const owner = installedCopy({ marketplaceName, name, version }, home, entry);
    if (!owner || entry !== join(owner.root, 'lib', key, 'helper.js')) return;
    const launcher = owner.servers[owner.name + '-' + key];
    if (!table(launcher) || !codexCopy(launcher) || launcher.env || !Array.isArray(launcher.args) || launcher.args[0] !== './lib/' + key + '/helper.js') return;
    const skipped = new Set(readList(join(dirname(entry), 'bundle.json'), 'skipServers', 4096));
    if (!skipped.size) return;
    const publishers = Object.entries(owner.servers).filter(([, config]) => !codexCopy(config));
    if (publishers.length && publishers.every(([label]) => skipped.has(label))) return owner.name + '-' + key;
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

type ListPlugins = (extra: string[]) => Listing;
const installedRows = (v: unknown) => table(v) && Array.isArray(v.installed) ? v.installed as unknown[] : undefined;

function cacheMarkets(home: string): string[] {
    return readdirSync(join(home, 'plugins', 'cache'), { withFileTypes: true })
        .filter(d => d.isDirectory() || d.isSymbolicLink()).map(d => d.name);
}

function namedRows(list: ListPlugins, names: string[], refused: boolean): PluginRows {
    const none: PluginRows = { refused: true, broken: [], empty: [] };
    const installed: unknown[] = [], broken: string[] = [], empty: string[] = [];
    if (refused && names.length > 64) return none;
    for (const name of names.sort()) {
        const answer = list(['--marketplace', name]);
        const rows = installedRows(answer.value);
        if (rows?.some(p => !table(p) || typeof p.marketplaceName !== 'string' || typeof p.name !== 'string' ||
            typeof p.installed !== 'boolean' || typeof p.enabled !== 'boolean')) return refused ? none : { refused: false, broken: [], empty: [] };
        const part = rows?.filter(p => table(p) && p.marketplaceName === name);
        if (!part && !answer.refused) return refused ? none : { refused: false, broken: [], empty: [] };
        if (!part) broken.push(name);
        else if (part.length) installed.push(...part);
        else empty.push(name);
    }
    refused ||= broken.length > 0;
    return { installed, refused, broken, empty: refused ? empty : [] };
}

/** Codex's configured marketplaces and its named local listings never request the account catalog. */
export function localPluginRows(markets: Listing, list: ListPlugins, home: string, localOnly = false): PluginRows | undefined {
    const value = markets.value;
    if (!markets.refused && !(table(value) && Array.isArray(value.marketplaces) &&
        value.marketplaces.every(m => table(m) && typeof m.name === 'string'))) return;
    let cached: string[];
    try { cached = cacheMarkets(home); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || markets.refused) return { refused: true, broken: [], empty: [] };
        cached = [];
    }
    const configured: string[] = table(value) && Array.isArray(value.marketplaces) ? value.marketplaces.map(m => m.name) : [];
    const names = [...new Set([...cached, ...configured])].filter(name => name !== accountMarketplace);
    const valid = names.filter(component);
    const scan = namedRows(list, valid, !!markets.refused);
    for (const name of names) if (!component(name)) {
        scan.broken.push(name);
        scan.refused = true;
    }
    if (!scan.installed && !scan.refused) return;
    if (localOnly) return scan;
    const account = accountRows(home);
    if (account) scan.installed?.push(...account);
    else if (cached.includes(accountMarketplace)) scan.broken.push(accountMarketplace);
    return scan;
}

/** Legacy callback used by separately built adapters that still request a whole plugin listing. */
export function pluginRows(list: ListPlugins, home: string): PluginRows | undefined {
    const all = list([]);
    if (!all.refused) {
        const installed = installedRows(all.value);
        return installed && { installed, refused: false, broken: [], empty: [] };
    }
    try { return namedRows(list, cacheMarkets(home), true); }
    catch { return { refused: true, broken: [], empty: [] }; }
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

    const mcpRows = (env: NodeJS.ProcessEnv): unknown => listing(['mcp', 'list', '--json'], env).value;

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

    function installed(home: string, env: NodeJS.ProcessEnv, startup = false): Scan | undefined {
        const read = () => {
            const markets = listing(['plugin', 'marketplace', 'list', '--json'], env);
            const deadline = Date.now() + 5000;
            return localPluginRows(markets,
                extra => listing(['plugin', 'list', '--json', ...extra], env, deadline - Date.now()), home, startup);
        };
        const list = startup ? startupInventory(home, env, findCodex(env), read) : read();
        if (!list) return;
        if (startup && list.installed) {
            const account = accountRows(home, findCodex(env));
            if (account) list.installed.push(...account);
            else if (hasAccountCache(home)) list.broken.push(accountMarketplace);
        }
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

    // One launcher can front two families only inside one installed plugin.
    // Recheck the publisher on every start, even after a manual manifest change.
    function paired(plugin: Plugin) {
        const primary = plugin.servers[plugin.name + '-tasks'];
        return table(primary) && table(primary.env) && primary.env.AGENTPOLYFILL_PAIR === 'tasks-files';
    }

    function eligiblePair(plugin: Plugin, env: NodeJS.ProcessEnv, setting: boolean) {
        const launcher = plugin.servers[plugin.name + '-tasks'];
        const allowed = /^(?:CODEX_HOME|MCP_TASKS_(?:OFF|SERVERS|SKIP|CODEX_BIN|CODEX_REMOTE|CONNECT_TIMEOUT_MS|MIN_POLL_MS|WAKE_GAP_S|WAKES_PER_HOUR)|MCP_FILES_(?:OFF|SERVERS|SKIP|CONNECT_TIMEOUT_MS|MAX_MB|ORIGINS))$/;
        if (!table(launcher) || launcherFile(launcher) !== './lib/tasks/helper.js' ||
            !table(launcher.env) || Object.keys(launcher.env).length !== 2 ||
            typeof launcher.env.AGENTPOLYFILL_FILES_SHA256 !== 'string' ||
            (!setting && launcher.env.AGENTPOLYFILL_FILES_SHA256 !== env.AGENTPOLYFILL_FILES_SHA256) ||
            !Array.isArray(launcher.env_vars) || launcher.env_vars.some(v => typeof v !== 'string' || !allowed.test(v)) ||
            Object.hasOwn(plugin.servers, plugin.name + '-files')) return false;
        const upstream = Object.values(plugin.servers).filter(server => !codexCopy(server));
        const server = upstream[0];
        return upstream.length === 1 && table(server) && typeof server.command === 'string' &&
            (!server.type || server.type === 'stdio') && server.enabled !== false &&
            Object.keys(server).every(k => ['command', 'args', 'cwd', 'type', 'enabled', 'enabled_tools', 'disabled_tools'].includes(k));
    }

    function bundleEntry(plugin: Plugin, key = family.key): string | undefined {
        if (plugin.name === 'mcp' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(plugin.name)) return;
        const launcher = plugin.servers[plugin.name + '-' + key];
        const secondary = key === 'files' && paired(plugin);
        const file = secondary ? './lib/files/helper.js' : launcherFile(launcher, true);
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

    // A pending, separate or disabled copy cannot compete in a shared election. Cached
    // metadata may rule out a competitor, but only a Codex row can admit one.
    function accountCanDecide(entry: string, home: string, env: NodeJS.ProcessEnv) {
        if (familyOff(family, env) || !hasAccountCache(home)) return false;
        if (within(home, accountMarketplace, [entry, resolve(process.argv[1] ?? entry)]) ||
            holdsFull(home, accountMarketplace)) return true;
        const local = bundleSettings(entry);
        if (!local.combine) return false;
        const cache = join(home, 'plugins', 'cache');
        const [market, owner] = relative(cache, entry).split(sep);
        if (component(market) && component(owner)) {
            const localAnswer = choice(choiceFile(home, owner + '@' + market));
            if (localAnswer === 'off' || (localAnswer === 'pending' && local.ask)) return false;
        }
        const names = cachedServerNames(home, [accountMarketplace]);
        if (!names) return true;
        for (const name of names) {
            if (!name.endsWith(suffix)) continue;
            const publisher = name.slice(0, -suffix.length);
            if (!component(publisher)) continue;
            try {
                const versions = readdirSync(join(cache, accountMarketplace, publisher));
                for (const version of versions) {
                    const plugin = installedCopy({ name: publisher, version, marketplaceName: accountMarketplace }, home);
                    if (!plugin) return true;
                    const file = bundleEntry(plugin);
                    if (!file) continue;
                    const peer = bundleSettings(file);
                    if (peer.combine && permission(home, plugin, peer.ask) === 'on') return true;
                }
            } catch { return true; }
        }
        return false;
    }

    function accountElection(entry: string, home: string, env: NodeJS.ProcessEnv, startup?: StartupAccount) {
        if (!familyOff(family, env)) return checkAccount(home, env, findCodex(env), true, startup);
    }

    // A local declaration can only suppress this exact launch. Never use a
    // cache folder as evidence to elect a provider or authorize a server.
    let dormant: { entry: string; home: string; plan: BundlePlan } | undefined;
    function excludedAtLaunch(entry: string, home: string): BundlePlan | undefined {
        if (!['events', 'tasks', 'skills', 'files'].includes(family.key) ||
            process.argv[2] !== '--bundled' || !existsSync(join(dirname(entry), 'bundle.json'))) return;
        const [marketplaceName, name, version] = relative(join(home, 'plugins', 'cache'), entry).split(sep);
        const owner = installedCopy({ marketplaceName, name, version }, home, entry);
        if (owner && bundleEntry(owner) === entry && excluded(owner, entry))
            return { owner: { ...owner, copyFolder: dirname(entry) }, members: [], omitted: true };
    }

    function bundleStreams(entry: string, home: string, env: NodeJS.ProcessEnv, version: string) {
        const plan = excludedAtLaunch(entry, home);
        if (plan) {
            dormant = { entry, home, plan };
            return { input: process.stdin, output: process.stdout };
        }
        const bin = findCodex(env);
        if (!accountCanDecide(entry, home, env)) {
            if (!bin || familyOff(family, env)) return { input: process.stdin, output: process.stdout };
            return localStreams(async () => {
                await checkAccount(home, env, bin, true);
                return !!accountRows(home, bin)?.some(p => table(p) && p.name === family.full && p.installed === true && p.enabled === true);
            }, () => supportsListChanged(env, bin));
        }
        return startupStreams(family.key, version,
            async () => { await checkAccount(home, env, bin); }, () => supportsListChanged(env, bin));
    }

    // After a refusal, `blockedBy` names the cache folders Codex gave no plugins for that decide for this
    // copy: one that holds it, and any that holds the full plugin, which may still be on. `refused` says
    // that nothing stood in for the listing, or that what did does not list this copy's plugin.
    function verify(entry: string, home: string, env: NodeJS.ProcessEnv): { plan?: BundlePlan; blockedBy: string[]; refused?: boolean } {
        if (familyOff(family, env)) return { blockedBy: [] };
        if (dormant?.entry === entry && dormant.home === home) return { plan: dormant.plan, blockedBy: [] };
        const scan = installed(home, env, true);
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
        if (plan?.members.length) {
            let rows: unknown[] | undefined;
            let loading: Promise<unknown[]> | undefined;
            const remember = (value: unknown) => {
                rows = Array.isArray(value) ? value : [];
                for (const row of rows) if (table(row)) scans.set(row, scan);
                return rows;
            };
            // Keep the original declarations for transport and shadowing checks.
            // A capability hint can remove a candidate, never add one.
            for (const member of new Set([plan.owner, ...plan.members])) {
                const skipped = new Set(readList(join(member.copyFolder, 'bundle.json'), 'skipServers', 4096));
                if (skipped.size) member.servers = Object.fromEntries(Object.entries(member.servers)
                    .filter(([name, server]) => !skipped.has(name) || (table(server) && isCopyServer(member, name, server))));
            }
            const stdio = new Set<string>();
            let needsList = false;
            for (const member of plan.members) for (const [name, server] of Object.entries(member.servers)) {
                if (!table(server) || isCopyServer(member, name, server)) continue;
                if (typeof server.url === 'string' || stdio.has(name)) needsList = true;
                if (typeof server.command === 'string') stdio.add(name);
            }
            const bin = findCodex(env);
            // A named lookup cannot represent different effective rows with the same
            // publisher name. Preserve the full inventory for scoped peer matching.
            const lookup = () => (needsList ? readMcpRows(env, bin) : readStdioRows(stdio, env, bin)).then(remember);
            plan.loadRows = () => loading ??= lookup();
            // Only the verified, single-server pair can overlap. Share one
            // outstanding CLI read, never retained rows or a policy decision.
            async function sessionLookup(thread?: string, startup?: StartupAccount) {
                if (!thread || !startup || startup.env !== env || !bin || needsList || stdio.size !== 1 ||
                    !plan || plan.members.length !== 1 || !paired(plan.owner)) return lookup();
                const name = [...stdio][0]!;
                const key = JSON.stringify([home, bin.command, bin.args, thread, plan.owner.id, plan.owner.root, name, plan.owner.servers[name]]);
                const pending = startup.lookups ??= new Map<string, Promise<unknown[]>>();
                let read = pending.get(key);
                if (!read) {
                    read = readStdioRows(stdio, env, bin).finally(() => pending.delete(key));
                    pending.set(key, read);
                }
                return remember(structuredClone(await read));
            }
            plan.sessionRows = async (thread, startup) => {
                const rows = await sessionLookup(thread, startup);
                if (needsList) return { rows };
                const named = new Map<string, unknown>();
                for (const row of rows) if (table(row) && typeof row.name === 'string') named.set(row.name, row);
                // A form can stay open while the host changes its policy.
                // Read just the selected server again, after the answer.
                const verify = async (name: string) => {
                    if (!named.has(name)) return false;
                    const [current] = await readStdioRows(new Set([name]), env, bin);
                    return !!current && isDeepStrictEqual(named.get(name), current);
                };
                return { rows, named, verify };
            };
            // Separately shipped consumers can still read rows synchronously on use.
            Object.defineProperty(plan, 'rows', { get: () => rows ?? remember(mcpRows(env)) });
        }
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

    // When a publisher explicitly excludes every upstream for this family,
    // there is no tool surface to elect. Unknown declarations still participate.
    function excluded(plugin: Plugin, file: string) {
        if (!['events', 'tasks', 'skills', 'files'].includes(family.key)) return false;
        const skipped = new Set(readList(join(dirname(file), 'bundle.json'), 'skipServers', 4096));
        if (!skipped.size) return false;
        const names = Object.entries(plugin.servers).filter(([name, server]) =>
            !table(server) || !isCopyServer(plugin, name, server));
        return names.length > 0 && names.every(([name]) => skipped.has(name));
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
        const isPair = (family.key === 'tasks' || family.key === 'files') && paired(owner);
        const setting = process.argv[2] === '--choice' || process.argv[2] === '--reset-choice';
        if (isPair && ((!setting && env.AGENTPOLYFILL_PAIR !== 'tasks-files') || !eligiblePair(owner, env, setting))) return;
        if (!isPair && (family.key === 'tasks' || family.key === 'files') && env.AGENTPOLYFILL_PAIR === 'tasks-files') return;
        const settings = bundleSettings(path);
        const answer = permission(home, owner, settings.ask);
        if (answer === 'off') return { owner, members: [] };
        if (excluded(owner, path)) return { owner, members: [], omitted: true };
        if (!settings.ask) owner.defaultEntry = path;
        const solo = { owner, members: [owner] };
        if (answer === 'pending') return { ...solo, pending: true };
        if (isPair || !settings.combine) return solo;
        const backup = { ...solo, wait: true };
        // With only the verified owner, both a successful comparison and its conservative
        // fallback serve that owner alone and yield to an existing thread claim.
        if (enabled.length === 1) {
            try {
                const version = versionAt(path);
                const defaultEntry = !settings.ask && newest(version, directChoiceVersion) <= 0 ? path : undefined;
                return { owner, members: [{ ...owner, defaultEntry }], wait: !!scan.refused || hidden.length > 0, follower: false };
            } catch { return backup; }
        }
        if (enabled.length > 128) return backup;
        const deadline = Date.now() + 5000;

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
                const plugin: Plugin | undefined = row.name === owner.name && row.name + '@' + row.marketplaceName === owner.id ? owner : installedCopy(row, home);
                if (plugin && (family.key === 'tasks' || family.key === 'files') && paired(plugin)) continue;
                if (plugin && !Object.hasOwn(plugin.servers, key)) continue;
                const file = plugin && bundleEntry(plugin);
                if (file && plugin && excluded(plugin, file)) continue;
                const declared = plugin?.servers[key];
                const check = (): 'matched' | 'disabled' | 'unknown' => {
                    const effective = listing(['mcp', 'get', key, '--json'], env, deadline - Date.now()).value;
                    if (!table(effective) || effective.name !== key || typeof effective.enabled !== 'boolean') return 'unknown';
                    if (!effective.enabled || effective.disabled_reason) return 'disabled';
                    return plugin && table(declared) && table(effective.transport) &&
                        matches(declared, effective.transport, plugin.root, env, true) ? 'matched' : 'unknown';
                };
                const status = plugin && codexCopy(declared) ? startupLauncher(home, env, findCodex(env),
                    { root: plugin.root, name: key, declared }, check) : check();
                if (status === 'disabled') continue;
                if (!plugin) return backup;
                // A peer whose files lie in a folder Codex gave no plugins for stays off by itself.
                const { root } = plugin;
                if (plugin !== owner && hidden.some(name => within(home, name, [root]))) continue;
                if (!file && !launcherFile(declared)) continue;
                if (!file || !table(declared) || status !== 'matched') return backup;
                if (table(declared.env) && familyOff(family, declared.env)) continue;
                const settings = bundleSettings(file);
                if (!settings.combine || permission(home, plugin, settings.ask) !== 'on') continue;
                if (!isDeepStrictEqual(controls(plugin), ownControls)) return backup;
                const version = versionAt(file);
                // Advertise a settings command only for a copy that implements it.
                const defaultEntry = !settings.ask && newest(version, directChoiceVersion) <= 0 ? file : undefined;
                candidates.push({ plugin: { ...plugin, copyFolder: dirname(file), defaultEntry }, version });
            }
            if (!candidates.some(c => c.plugin.id === owner.id) || new Set(candidates.map(c => c.plugin.name)).size !== candidates.length) return backup;
            candidates.sort((a, b) => newest(a.version, b.version) || (a.plugin.name < b.plugin.name ? -1 : 1));
            return { owner, members: candidates.map(c => c.plugin), wait: candidates.length === 1, follower: candidates[0]!.plugin.id !== owner.id };
        } catch { return backup; }
    }

    function isCopyServer(plugin: Plugin, name: string, declared: Table): boolean {
        if (codexCopy(declared)) return true;
        const prefix = plugin.name + '-';
        if (!name.startsWith(prefix) || !launcherFile(declared, true)) return false;
        const key = name.slice(prefix.length);
        return /^[a-z][a-z0-9-]{0,31}$/.test(key) && !!bundleEntry(plugin, key);
    }

    // Codex launches each helper with its own literals. Forwarded names are
    // shared only by explicit agreement. Never pass a peer's values to Codex.
    function memberEnvironment(env: NodeJS.ProcessEnv, owner: Plugin, member: Plugin): NodeJS.ProcessEnv {
        if (owner.id === member.id) return env;
        const launcher = (plugin: Plugin) => {
            const server = plugin.servers[plugin.name + suffix];
            const literals = table(server) && table(server.env) ? server.env : {};
            const vars = table(server) && Array.isArray(server.env_vars) ? server.env_vars : [];
            return { literals, vars: new Set(vars.filter((key): key is string => typeof key === 'string')) };
        };
        const serving = launcher(owner), peer = launcher(member);
        const scoped: NodeJS.ProcessEnv = Object.create(null);
        for (const key of peer.vars) {
            if (serving.vars.has(key) && !Object.hasOwn(serving.literals, key) && Object.hasOwn(env, key)) scoped[key] = env[key];
        }
        for (const [key, value] of Object.entries(peer.literals)) if (typeof value === 'string') scoped[key] = value;
        return scoped;
    }

    function pluginServers(home: string, env: NodeJS.ProcessEnv, personal: Table, owner?: Plugin, inventoryRows?: unknown[] | 'stdio',
        origins?: Map<string, string>, upstreamEnv = env): Table {
        if (!existsSync(join(home, 'plugins', 'cache'))) return {};
        let scan = (Array.isArray(inventoryRows) ? inventoryRows : undefined)?.flatMap(row => table(row) ? scans.get(row) ?? [] : [])[0], scanned = !!scan;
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
        let rows: unknown;
        if (inventoryRows === 'stdio') {
            const wanted = new Set(plugins.flatMap(p => Object.entries(p.servers)
                .filter(([name, d]) => !Object.hasOwn(personal, name) && table(d) && typeof d.command === 'string' && !isCopyServer(p, name, d))
                .map(([name]) => name)));
            const deadline = Date.now() + 5000;
            rows = [...wanted].flatMap(name => {
                const r = listing(['mcp', 'get', name, '--json'], env, deadline - Date.now()).value;
                return table(r) && r.name === name && table(r.transport) && r.transport.type === 'stdio' ? [{ ...r, auth_status: 'unsupported' }] : [];
            });
        } else rows = inventoryRows ?? mcpRows(env);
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
                origins?.set(name, owners[0]!.id);
                found.set(name, { url: declared.url, http_headers: declared.http_headers,
                    env_http_headers: declared.env_http_headers, bearer_token_env_var: declared.bearer_token_env_var });
            } else if (row.auth_status === 'unsupported') {
                for (const plugin of plugins) {
                    const declared = plugin.servers[name];
                    if (plugin.name === family.full || !table(declared) || isCopyServer(plugin, name, declared) ||
                        !matches(declared, row.transport, plugin.root, upstreamEnv)) continue;
                    origins?.set(name, plugin.id);
                    found.set(name, row.transport);
                }
            }
        }
        return Object.fromEntries(found);
    }

    return { requiresBundle, bundlePlan, verify, unlisted, memberEnvironment, pluginServers, accountElection, bundleStreams,
        supportsListChanged: (env: NodeJS.ProcessEnv) => supportsListChanged(env, findCodex(env)) };
}

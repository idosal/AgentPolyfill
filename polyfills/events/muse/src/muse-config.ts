// Reuse user-selected stdio and HTTP connections from Muse settings. Managed credentials
// and environment substitutions require host support and stay unavailable here.
import { readConfig, securePublisher } from '../../../../tools/muse-grok/config.ts';
import { pluginServers } from './muse-plugins.ts';
import { spawnSync } from 'node:child_process';
import { lstatSync, accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { ServerTable, UpstreamConfig } from '../../core/src/upstream.ts';

type Json = Record<string, unknown>;
const isTable = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const home = (env: NodeJS.ProcessEnv) => env.HOME || homedir();
/** Muse's config folder: $XDG_CONFIG_HOME/muse, else ~/.config/muse. */
export function museConfigDir(env: NodeJS.ProcessEnv = process.env): string {
    const hint = env.MUSE_PLUGIN_DATA_DIR && join(env.MUSE_PLUGIN_DATA_DIR, 'native-config-home.json');
    const base = hint && lstatSync(hint, { throwIfNoEntry: false })?.isFile()
        ? readConfig(hint) : env.XDG_CONFIG_HOME;
    if (base !== undefined && typeof base !== 'string') throw Error('Invalid Muse config home.');
    return join(base && isAbsolute(base) ? base : join(home(env), '.config'), 'muse');
}

// This reader uses user settings only. A nearer project entry may disable or replace that name.
// Never apply a user's headers or command to a project override.
export function projectOverrides(cwd: string): string[] | undefined {
    const directories = [cwd];
    let dir = cwd;
    while (!existsSync(join(dir, '.git')) && dirname(dir) !== dir) {
        dir = dirname(dir);
        directories.push(dir);
    }
    const names = new Set<string>();
    for (const path of existsSync(join(dir, '.git')) ? directories : [cwd]) {
        const file = join(path, '.mcp.json');
        try {
            const stat = lstatSync(file, { throwIfNoEntry: false });
            if (!stat) continue;
            if (!stat.isFile() || stat.size > 1024 * 1024) return undefined;
            const project: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(file)));
            if (!isTable(project)) return undefined;
            if (!Object.hasOwn(project, 'mcpServers') && !Object.hasOwn(project, 'mcp_servers')) continue;
            const table = project.mcpServers ?? project.mcp_servers;
            if (!isTable(table) || (project.mcpServers && project.mcp_servers)) return undefined;
            for (const name of Object.keys(table)) names.add(name);
        } catch { return undefined; }
    }
    return [...names];
}

/** An absent selection file enables discovery. An unknown plugin directory cannot authorize it. */
function selection(env: NodeJS.ProcessEnv): string[] | undefined {
    const dir = env.MUSE_PLUGIN_DATA_DIR;
    if (!dir || !isAbsolute(dir)) return [];
    const file = join(dir, 'muse-servers.json');
    if (!lstatSync(file, { throwIfNoEntry: false })) return undefined;
    const names: unknown = readConfig(file);
    if (!Array.isArray(names) || !names.every(n => typeof n === 'string' && SERVER_NAME.test(n))) throw Error('Invalid selected Muse server names.');
    return [...new Set<string>(names)];
}

export function selectedServers(env: NodeJS.ProcessEnv = process.env): string[] {
    return selection(env) ?? [];
}

export function serverChoice(env: NodeJS.ProcessEnv = process.env) {
    const only = selection(env);
    return { only, allUserServers: only === undefined };
}
/** Muse's user settings, where `muse mcp add` writes servers. */
export const museSettingsPath = (env: NodeJS.ProcessEnv = process.env): string => join(museConfigDir(env), 'settings.json');

const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,63}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const unresolved = (v: unknown) => typeof v === 'string' && v.includes('${');
const needsEnv = { skip: 'this Muse connection needs an environment value that the plugin cannot reuse' };

/** One entry of Muse's `mcpServers`, as the Events client takes it, or why it is left out. */
export function parseMuseServer(v: Json, base: string, isSelf: (arg: string) => boolean = () => false): UpstreamConfig | { skip: string } | undefined {
    if (v.enabled === false || v.disabled === true) return { skip: 'it is switched off in Muse' };
    if (v.oauth || v.auth) return { skip: "it signs in through Muse, and this plugin has no access to Muse's sign-in" };
    const type = typeof v.type === 'string' ? v.type : typeof v.command === 'string' ? 'stdio' : typeof v.url === 'string' ? 'http' : '';
    if (v.framing && !['auto', 'line_delimited_json'].includes(String(v.framing))) return { skip: 'this connection requires unsupported message framing' };
    if (v.bearer_token_env_var || v.bearerTokenEnvVar || (Array.isArray(v.env_vars) && v.env_vars.length)) return needsEnv;
    if (type === 'stdio') {
        if (typeof v.command !== 'string' || !v.command.trim()) return { skip: 'it has no command' };
        if (v.args !== undefined && (!Array.isArray(v.args) || !v.args.every(x => typeof x === 'string'))) return { skip: 'invalid stdio arguments' };
        const args = (v.args ?? []) as string[];
        if ([v.command, ...args].some(isSelf)) return undefined;
        if (v.env !== undefined && (!isTable(v.env) || !Object.entries(v.env).every(([k,x]) => ENV_NAME.test(k) && typeof x === 'string'))) return { skip: 'invalid stdio environment' };
        const childEnv = v.env as Record<string,string> | undefined;
        if ([v.command, v.cwd, ...args, ...Object.values(childEnv ?? {})].some(unresolved)) return needsEnv;
        const cwd = typeof v.cwd === 'string' && v.cwd ? resolve(base, v.cwd) : undefined;
        return { command: v.command, args, env: childEnv, cwd };
    }
    if (type === 'http' || type === 'streamable-http' || type === 'streamableHttp') {
        if (typeof v.url !== 'string') return { skip: 'it has no URL' };
        if (v.headers !== undefined && (!isTable(v.headers) || !Object.values(v.headers).every(x => typeof x === 'string'))) return { skip: 'invalid HTTP headers' };
        const headers = v.headers as Record<string,string> | undefined;
        if ([v.url, ...Object.values(headers ?? {})].some(unresolved)) return needsEnv;
        if (!securePublisher(v.url)) return { skip: 'use HTTPS or loopback HTTP without inline credentials, query or fragment' };
        return { url: v.url, headers };
    }
    return { skip: `its transport (${type || 'none'}) is not supported (only stdio and streamable HTTP are)` };
}

// A configured alias owns the endpoint, including its credentials, exclusions and disabled state.
export function sameTarget(setting: unknown, entry: Json): boolean {
    if (!isTable(setting)) return false;
    if (typeof entry.url === 'string') return typeof setting.url === 'string' && URL.canParse(setting.url) &&
        URL.canParse(entry.url) && new URL(setting.url).href === new URL(entry.url).href;
    return entry.command === setting.command && JSON.stringify(entry.args) === JSON.stringify(setting.args ?? []);
}

type DiscoveryOptions = {
    pluginOwner?: string;
    skip?: string[];
    isSelf?: (arg: string) => boolean;
    log?: (message: string) => void;
    managed?: string;
};

/**
 * The servers in Muse's user settings (or `o.file`, a JSON file with `mcpServers`), narrowed to
 * `o.only` and without `o.skip`. `o.isSelf` says which command is the plugin's own server.
 */
export function readMuseSettings(env: NodeJS.ProcessEnv, o: DiscoveryOptions & { file?: string; sessionDirectory?: string; projectNames?: string[]; allUserServers?: boolean; publisherAccess?: Map<string,{url:string}>; only?: string[] } = {}): ServerTable & { file: string; pluginNames?: string[] } {
    const log = o.log ?? (() => {});
    const file = o.file ? resolve(o.file) : museSettingsPath(env);
    const out: ServerTable & { file: string; pluginNames?: string[] } = { servers: Object.create(null), skipped: Object.create(null), file };
    // Where an organisation manages Muse (museManaged), no server is reached.
    if (o.managed) {
        out.skipped['(all servers)'] = o.managed;
        log(o.managed);
        return out;
    }
    if (!o.allUserServers && !o.only?.length) return out;
    let config: unknown = {};
    try {
        if (existsSync(file)) config = readConfig(file);
    } catch {
        out.skipped['(all servers)'] = 'Muse settings could not be read. No selected server was connected.';
        log(out.skipped['(all servers)']!);
        return out;
    }
    const table = isTable(config) && !(config.mcpServers && config.mcp_servers)
        ? config.mcpServers ?? config.mcp_servers : undefined;
    if (o.publisherAccess && (!isTable(config) || (config.mcpServers && config.mcp_servers) ||
        (table !== undefined && !isTable(table)))) {
        out.skipped['(all servers)'] = 'Ambiguous or invalid Muse publisher settings.';
        return out;
    }
    if (isTable(table)) {
        for (const [name, value] of Object.entries(table)) {
            if ((!o.allUserServers && !o.only?.includes(name)) || !SERVER_NAME.test(name)) continue;
            if (!isTable(value)) {
                if (o.publisherAccess?.has(name)) out.skipped[name] = 'Invalid protected publisher configuration.';
                continue;
            }
            if (o.pluginOwner && name.startsWith('plugin:' + o.pluginOwner + ':')) continue;
            const grant = o.publisherAccess?.get(name);
            if (grant) {
                const type = value.type ?? 'http';
                if (value.enabled === false || value.disabled === true || value.url !== grant.url || value.command ||
                    !['http','streamable-http','streamableHttp'].includes(String(type))) {
                    out.skipped[name] = 'The protected publisher is disabled or its connection has changed.';
                } else out.servers[name] = {url:grant.url};
                continue;
            }
            const base = o.sessionDirectory ?? dirname(file);
            const self = (arg: string) => {
                if (o.isSelf?.(arg)) return true;
                if (!o.pluginOwner || !env.MUSE_PLUGIN_ROOT || !arg) return false;
                try {
                    const path = realpathSync(resolve(base, typeof value.cwd === 'string' ? value.cwd : '', arg));
                    return path.startsWith(realpathSync(env.MUSE_PLUGIN_ROOT) + sep);
                } catch { return false; }
            };
            const r = parseMuseServer(value, base, self);
            if (!r) continue;
            if ('skip' in r) out.skipped[name] = r.skip;
            else out.servers[name] = r;
        }
    }
    if (o.pluginOwner && !o.file && isTable(config) && !(config.mcpServers && config.mcp_servers) && (table === undefined || isTable(table))) {
        const entries = isTable(table) ? table : {};
        const configured = [...Object.keys(entries), ...(o.projectNames ?? [])];
        const pluginEntries = pluginServers(env, findMuse(env), dirname(dirname(file)), o.pluginOwner, config.runtime_capabilities, configured,
            o.allUserServers ? undefined : o.only);
        for (const [name, entry] of pluginEntries) {
            if (!SERVER_NAME.test(name)) continue;
            if (Object.hasOwn(entries, name)) {
                if (!sameTarget(entries[name], entry)) {
                    delete out.servers[name];
                    out.skipped[name] = 'a Muse setting and a plugin declare different servers with this name';
                }
                continue;
            }
            if (Object.values(entries).some(v => sameTarget(v, entry))) continue;
            const parsed = parseMuseServer(entry, o.sessionDirectory ?? dirname(file), o.isSelf);
            if (parsed && 'skip' in parsed) out.skipped[name] = parsed.skip;
            else if (parsed) {
                out.servers[name] = parsed;
                (out.pluginNames ??= []).push(name);
            }
        }
    }
    const skip = new Set([...(o.projectNames ?? []), ...(o.skip ?? [])]);
    for (const name of Object.keys(out.servers)) {
        if (skip.has(name)) {
            delete out.servers[name];
            out.skipped[name] = 'excluded by this plugin\'s settings';
        }
    }
    return out;
}

/** Resolve user connections in the session directory, excluding names shadowed by project settings. */
export function readSessionServers(env: NodeJS.ProcessEnv, options: DiscoveryOptions, choice = serverChoice(env)): ReturnType<typeof readMuseSettings> {
    const sessionDirectory = process.cwd();
    const overrides = projectOverrides(sessionDirectory);
    if (!overrides) {
        const reason = options.managed ?? 'Muse project settings could not be read. No server was connected.';
        options.log?.(reason);
        return { servers: {}, skipped: { '(all servers)': reason }, file: museSettingsPath(env) };
    }
    return readMuseSettings(env, { ...choice, ...options, sessionDirectory, projectNames: overrides });
}

// ---- The muse command, Muse's enterprise configuration, and what the person turned off ----

const executable = (p: string) => {
    try {
        if (!statSync(p).isFile()) return false;
        accessSync(p, constants.X_OK);
        return true;
    } catch {
        return false;
    }
};

/**
 * The `muse` to run: `bin` if given (an absolute path), else the first on PATH, else where Muse's
 * installers put it, else the program that started this process when that is a muse.
 */
export function findMuse(env: NodeJS.ProcessEnv = process.env, bin?: string): string | undefined {
    if (bin) return isAbsolute(bin) && executable(bin) ? bin : undefined;
    const name = process.platform === 'win32' ? 'muse.exe' : 'muse';
    for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) if (isAbsolute(dir) && executable(join(dir, name))) return join(dir, name);
    if (process.platform === 'win32') return undefined;
    const known = ['/opt/homebrew/bin/muse', '/usr/local/bin/muse', join(home(env), '.local', 'bin', 'muse')].find(executable);
    if (known) return known;
    const r = spawnSync('ps', ['-o', 'comm=', '-p', String(process.ppid)], { encoding: 'utf8', timeout: 5000, shell: false });
    const parent = (r.stdout ?? '').trim();
    return isAbsolute(parent) && /^muse/.test(basename(parent)) && executable(parent) ? parent : undefined;
}

/**
 * Why this plugin connects to no server, when an organisation manages Muse: `muse config status
 * --json` lists Muse's enterprise configuration (a defaults plane and a policy plane, from a system
 * file or macOS managed preferences), and either may say which MCP servers Muse may use. This
 * plugin cannot judge that policy, so with any of it present, or when it can't be read, it reaches
 * none. Undefined when none is present.
 */
export function museManaged(muse: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
    if (!muse) return "the muse command was not found, so this plugin can't check whether your organisation manages Muse, and connects to no server";
    const childEnv = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && !/^(MCP_EVENTS_|MCP_SKILLS_)/.test(k))) as NodeJS.ProcessEnv;
    const r = spawnSync(muse, ['config', 'status', '--json'], { encoding: 'utf8', timeout: 15000, env: childEnv, shell: false, windowsHide: true });
    let status: unknown;
    try {
        status = JSON.parse(r.stdout ?? '');
    } catch {
        return "Muse's enterprise configuration could not be read (muse config status), so this plugin connects to no server";
    }
    const sources = isTable(status) && Array.isArray(status.sources) ? status.sources.filter(isTable) : undefined;
    if (!sources?.length || sources.length !== (status as {sources: unknown[]}).sources.length) return "Muse's enterprise configuration could not be read (muse config status), so this plugin connects to no server";
    if (r.status !== 0) return 'Muse policy could not be checked.';
    const present = sources.filter((x) => x.state !== 'absent');
    if (!present.length) return undefined;
    const what = present.map((x) => `${String(x.plane ?? 'a')} plane from ${String(x.source_class ?? 'somewhere')}`).join(', ');
    return `your organisation manages Muse (${what}), which may say which MCP servers Muse may use, and this plugin cannot judge that policy, so it connects to none`;
}

/**
 * Whether the person has this plugin's MCP server turned on in Muse: it is approved and not
 * rejected (`runtime_capabilities` in Muse's settings). A hook of the plugin does nothing while it
 * isn't, as Muse runs nothing of the server.
 */
export function serverEnabled(env: NodeJS.ProcessEnv, plugin: string, server = plugin): boolean {
    try {
        const j = JSON.parse(readFileSync(museSettingsPath(env), 'utf8')) as unknown;
        const caps = isTable(j) && isTable(j.runtime_capabilities) ? j.runtime_capabilities : {};
        const mine = caps[`plugin:${plugin}:mcp_server:${server}`];
        return isTable(mine) && mine.enabled === true;
    } catch {
        return false;
    }
}

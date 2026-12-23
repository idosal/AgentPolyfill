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

export type Installation = { name: string; root: string; entries: Table; skipped: Record<string, string>; declared: Table; keys: unknown[] };
export type Inventory = { full: boolean; ownerDisabled: boolean; switches: Table; plugins: Installation[] };

export function manifestAt(root: string, workspace = false) {
    const file = ['.antigravity-plugin/plugin.json', '.gemini-plugin/plugin.json', 'plugin.json']
        .find(f => lstatSync(join(root, f), { throwIfNoEntry: false }));
    if (!file || (workspace && realpathSync(join(root, file)) !== join(root, file))) return;
    return readObject(root, file, workspace ? 65536 : undefined);
}

function enabled(manifest: Table, choice: unknown) {
    return choice === undefined ? manifest.disabled !== true : object(choice) && choice.enabled === true;
}

export function enabledFullInstallation(root: string, switches: Table, fullName: string, workspace = false) {
    try {
        if (realpathSync(root) !== root) return false;
        const manifest = manifestAt(root, workspace);
        return manifest?.name === fullName && enabled(manifest, switches[basename(root)]);
    } catch { return false; }
}

// A starting server looks up its plugin several times before its first tools/list is answered, and each
// `agy plugin list` takes longer than starting Node. Those lookups share one list, for two seconds at most.
// Files are read each time. Hooks, later lists and every call run the command again.
export function startupList(maxAge = 2000) {
    let starting = false, held: { rows: unknown; at: number } | undefined;
    return {
        begin() { starting = true; },
        end() { starting = false; held = undefined; },
        read(list: () => unknown) {
            const at = performance.now();
            if (held && at - held.at < maxAge) return held.rows;
            const rows = list();
            held = starting ? { rows, at } : undefined;
            return rows;
        }
    };
}

export function installedPlugins(file: string, personal: Table | undefined, self: string, env: NodeJS.ProcessEnv, fullName: string,
    onFailure?: (why: string) => void, startup?: ReturnType<typeof startupList>): Inventory | undefined {
    const location = 'cannot read the installed plugins directory, so run agy plugin list --json to check the installation.';
    const policyFile = 'cannot read the plugin switches in config.json, so open that file and check its plugins object.';
    const listing = 'cannot read the plugin inventory, so run agy plugin list --json to check its output.';
    const ownerRow = `cannot confirm the ${self} installation, so run agy plugin list --json to check its entry.`;
    const fail = (why: string) => { onFailure?.(why); return undefined; };
    let source = location;
    try {
        const config = realpathSync(dirname(file));
        const installs = confined(config, 'plugins');
        if (installs !== join(config, 'plugins')) return fail(location);
        source = policyFile;
        const policy = existsSync(join(config, 'config.json')) ? readObject(config, 'config.json') : {};
        const switches = policy.plugins === undefined ? {} : policy.plugins;
        if (!object(switches)) return fail(policyFile);
        source = listing;
        const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
        const dirs = [...(env.PATH ?? '').split(delimiter), join(dirname(dirname(config)), '.local', 'bin')];
        const cli = dirs.filter(dir => isAbsolute(dir) && !inside(installs, dir)).map(dir => join(dir, exe)).find(path => existsSync(path) && !inside(installs, realpathSync(path)));
        if (!cli) return fail(listing);
        const list = (): unknown => JSON.parse(execFileSync(cli, ['plugin', 'list', '--json'], {
            cwd: config, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024
        }));
        const rows = startup ? startup.read(list) : list();
        if (!Array.isArray(rows) || !rows.every(object)) return fail(listing);
        const counts = new Map<string, number>();
        for (const row of rows) if (typeof row.name === 'string') counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
        const held = Object.values(personal ?? {}).filter(object).map(v => transport(v, config));
        const plugins: Installation[] = [];
        let full = !counts.has(fullName) && enabledFullInstallation(join(installs, fullName), switches, fullName);
        let ownerDisabled = false;
        let ownerFailure: string | undefined = ownerRow;
        for (const row of rows) {
            const { name, path, mcpServers } = row;
            if (name === self && counts.get(name) === 1 && row.enabled === false) ownerDisabled = true;
            if (row.enabled !== true || typeof name !== 'string' || counts.get(name) !== 1 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue;
            if (typeof path !== 'string' || !isAbsolute(path) || !Array.isArray(mcpServers)) continue;
            try {
                const root = realpathSync(path);
                if (root !== join(installs, name)) continue;
                if (name === self) ownerFailure = `cannot confirm ${name} in its plugin.json, so run agy plugin validate --strict on the installed plugin directory.`;
                const manifest = manifestAt(root);
                if (!manifest) continue;
                if (!enabled(manifest, switches[name])) {
                    const setting = switches[name];
                    if (name === self) {
                        ownerDisabled = setting === undefined || (object(setting) && setting.enabled === false);
                        ownerFailure = policyFile;
                    }
                    continue;
                }
                if (manifest.name === fullName) full = true;
                if (manifest.name !== name) continue;
                // The plugin manifests still identify an enabled full installation when the personal file is unreadable.
                if (!personal) continue;
                if (name === self) ownerFailure = `cannot read the mcpServers object in ${name}'s mcp_config.json, so open that file to check its declarations.`;
                const servers = readObject(root, 'mcp_config.json').mcpServers;
                if (!object(servers)) continue;
                const entries: Table = Object.create(null), skipped: Record<string, string> = Object.create(null);
                const listed = new Set(mcpServers);
                for (const key of new Set([...mcpServers, ...Object.keys(servers)])) {
                    if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(key)) {
                        skipped[name + '_(invalid server name)'] = `Antigravity's copy cannot read a server name for ${name}, so compare agy plugin list --json with ${name}'s mcp_config.json.`;
                        continue;
                    }
                    const label = name + '_' + key;
                    if (!listed.has(key) || !Object.hasOwn(servers, key)) {
                        skipped[label] = `Antigravity did not confirm ${label} in both inventories, so compare agy plugin list --json with ${name}'s mcp_config.json.`;
                        continue;
                    }
                    if (Object.hasOwn(personal, label)) continue;
                    const declaration = servers[key];
                    try {
                        const entry = portable(declaration, root, name, self, env);
                        if (entry) {
                            if (!held.some(t => isDeepStrictEqual(t, transport(entry, root)))) entries[label] = entry;
                            continue;
                        }
                        if (object(declaration) && (declaration.disabled === true || 'oauth' in declaration || 'authProviderType' in declaration)) continue;
                    } catch { /* A path or value in the declaration could not be resolved. */ }
                    skipped[label] = `Antigravity's copy cannot resolve the declaration for ${label}, so check its entry in ${name}'s mcp_config.json.`;
                }
                plugins.push({ name, root, entries, skipped, declared: servers, keys: mcpServers });
                if (name === self) ownerFailure = undefined;
            } catch { /* The current file identifies which part of the owner's lookup failed. */ }
        }
        if (!full && !ownerDisabled && ownerFailure) onFailure?.(ownerFailure);
        return { full, ownerDisabled, switches, plugins };
    } catch { return fail(source); }
}

// Codex does not report which plugin supplied an effective MCP server.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

type Table = Record<string, unknown>;
const table = (v: unknown): v is Table => typeof v === 'object' && v !== null && !Array.isArray(v);
const component = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const inside = (root: string, path: string) => {
    const rel = relative(root, path);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};

function codexCommand(env: NodeJS.ProcessEnv): string[] | undefined {
    for (const dir of (env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
        const bin = join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex');
        if (existsSync(bin)) return [bin];
        if (process.platform === 'win32') {
            const script = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
            if (existsSync(script)) return [process.execPath, script];
        }
    }
}

function fromDirectory(dir: string, path: string): string {
    return isAbsolute(path) ? path : dir + sep + path;
}

function readObject(root: string, file: string): Table | undefined {
    const path = realpathSync.native(fromDirectory(root, file));
    if (!inside(root, path)) return;
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return;
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return table(data) ? data : undefined;
}

type Candidate = { root: string; declaration: Table };

function installedCopy(home: string, row: Table): { root: string; servers: Table } | undefined {
    if (!component(row.name) || !component(row.marketplaceName) || !component(row.version)) return;
    const root = join(home, 'plugins', 'cache', row.marketplaceName, row.name, row.version);
    try {
        if (realpathSync(root) !== root) return;
        const manifest = readObject(root, '.codex-plugin/plugin.json');
        if (manifest?.name !== row.name) return;
        const file = manifest.mcpServers ?? '.mcp.json';
        if (typeof file !== 'string' || isAbsolute(file)) return;
        const servers = readObject(root, file)?.mcpServers;
        if (table(servers)) return { root, servers };
    } catch {
        // A plugin may have no local declaration.
    }
}

// Check explicit launch paths and existing files named by arguments. Other arguments are opaque.
function localPath(arg: string, root: string, cwd: string): boolean {
    const value = arg.startsWith('-') && arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
    const path = fromDirectory(cwd, value);
    const explicit = isAbsolute(value) || /^\.{1,2}[\\/]/.test(value) || /(?:^|[\\/])\.\.(?:$|[\\/])/.test(value);
    if (!explicit && !lstatSync(path, { throwIfNoEntry: false })) return true;
    return inside(root, realpathSync.native(path));
}

function transportFor(candidate: Candidate, env: NodeJS.ProcessEnv): Table | undefined {
    const { root, declaration: d } = candidate;
    if (d.enabled === false || d.auth || d.oauth || (d.environment_id && d.environment_id !== 'local')) return;
    if (typeof d.command !== 'string' || !d.command || typeof d.cwd !== 'string' || !d.cwd) return;
    const args = d.args ?? [];
    const forwarded = d.env_vars ?? [];
    const vars = d.env ?? {};
    if (!strings(args) || !strings(forwarded) || !table(vars) || !Object.values(vars).every(v => typeof v === 'string')) return;
    if (JSON.stringify([d.command, args, d.cwd, vars]).includes('${')) return;
    if (!forwarded.every(k => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof env[k] === 'string' && !Object.hasOwn(vars, k))) return;
    try {
        const cwd = realpathSync.native(fromDirectory(root, d.cwd));
        if (!inside(root, cwd) || !statSync(cwd).isDirectory() || ![d.command, ...args].every(arg => localPath(arg, root, cwd))) return;
        return { type: 'stdio', command: d.command, args, env: vars, env_vars: forwarded, cwd };
    } catch {
        return;
    }
}

// A personal copy keeps its name and policy, including an explicit disable.
function personalCopy(personal: Table, expected: Table, home: string): boolean {
    return Object.values(personal).some(server => {
        if (!table(server) || server.command !== expected.command || typeof server.cwd !== 'string' || !server.cwd) return false;
        if (!isDeepStrictEqual(server.args ?? [], expected.args) || !isDeepStrictEqual(table(server.env) ? { ...server.env } : server.env ?? {}, expected.env)
            || !isDeepStrictEqual(server.env_vars ?? [], expected.env_vars)) return false;
        try {
            return realpathSync.native(fromDirectory(home, server.cwd)) === expected.cwd;
        } catch {
            return false;
        }
    });
}

export function pluginServers(home: string, env: NodeJS.ProcessEnv, personal: Table): Table {
    if (!existsSync(join(home, 'plugins', 'cache'))) return {};
    const bin = codexCommand(env);
    if (!bin) return {};
    const root = realpathSync(home);
    const [command, ...prefix] = bin;
    const deadline = Date.now() + 5000;
    function inventory(args: string[]): unknown {
        const timeout = deadline - Date.now();
        if (timeout <= 0) return;
        try {
            return JSON.parse(execFileSync(command!, [...prefix, ...args, '--json'], {
                cwd: root, env: { ...env, CODEX_HOME: root }, timeout, killSignal: 'SIGKILL',
                encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true
            }));
        } catch {
            return;
        }
    }
    const list = inventory(['plugin', 'list']);
    if (!table(list) || !Array.isArray(list.installed)) return {};
    const candidates = new Map<string, Candidate | null>();
    for (const row of list.installed) {
        if (!table(row) || typeof row.enabled !== 'boolean' || typeof row.installed !== 'boolean') return {};
        if (!row.enabled || !row.installed) continue;
        const plugin = installedCopy(root, row);
        if (!plugin) continue;
        for (const [name, declaration] of Object.entries(plugin.servers)) {
            if (!component(name) || Object.hasOwn(Object.prototype, name) || Object.hasOwn(personal, name)) continue;
            const unique = row.name !== 'mcp-skills' && !candidates.has(name) && table(declaration);
            candidates.set(name, unique ? { declaration, root: plugin.root } : null);
        }
    }
    const found = new Map<string, Table>();
    for (const [name, candidate] of candidates) {
        if (!candidate) continue;
        const expected = transportFor(candidate, env);
        if (!expected || personalCopy(personal, expected, root)) continue;
        const row = inventory(['mcp', 'get', name]);
        if (!table(row) || row.name !== name || row.enabled !== true || row.disabled_reason !== null || !table(row.transport)) continue;
        const t = row.transport;
        if (typeof t.cwd !== 'string' || !isAbsolute(t.cwd)) continue;
        let cwd: string;
        try {
            cwd = realpathSync.native(t.cwd);
        } catch {
            continue;
        }
        if (!isDeepStrictEqual({ ...t, cwd, env: t.env ?? {} }, expected)) continue;
        if (![row.enabled_tools, row.disabled_tools].every(v => v === null || strings(v))) continue;
        found.set(name, { ...expected, enabled_tools: row.enabled_tools, disabled_tools: row.disabled_tools });
    }
    return Object.fromEntries(found);
}

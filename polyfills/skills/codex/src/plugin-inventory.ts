// Codex does not report which plugin supplied an effective MCP server.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { refreshRows } from '../../../events/codex/src/bundle-kit/account.ts';
import { cachedServerNames, localPluginRows, refusal, type Listing } from '../../../events/codex/src/bundle-kit/inventory.ts';

type Table = Record<string, unknown>;
const table = (v: unknown): v is Table => typeof v === 'object' && v !== null && !Array.isArray(v);
const component = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const inside = (root: string, path: string) => {
    const rel = relative(root, path);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};

export function codexCommand(env: NodeJS.ProcessEnv): string[] | undefined {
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
        if (realpathSync.native(root) !== root) return;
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

// Codex 0.172.0 reports absent HTTP transport fields as null.
function httpTransport(d: Table): Table | undefined {
    if (typeof d.url !== 'string' || !/^https?:\/\//i.test(d.url) || d.command !== undefined ||
        (d.type !== undefined && d.type !== 'http' && d.type !== 'streamable_http') ||
        d.headers !== undefined || d.http_headers_helper != null || d.auth || (d.oauth != null && !table(d.oauth)) ||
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

export function transportFor(candidate: Candidate, env: NodeJS.ProcessEnv): Table | undefined {
    const { root, declaration: d } = candidate;
    if (d.enabled === false || d.auth || (d.oauth && !d.url) || (d.environment_id && d.environment_id !== 'local')) return;
    if (d.url !== undefined) return httpTransport(d);
    if (typeof d.command !== 'string' || !d.command || typeof d.cwd !== 'string' || !d.cwd) return;
    const args = d.args ?? [];
    const forwarded = d.env_vars ?? [];
    const vars = d.env ?? {};
    if (!strings(args) || !strings(forwarded) || !table(vars) || !Object.values(vars).every(v => typeof v === 'string')) return;
    if (d.command === 'node' && d.cwd === '.' && args.length === 2 &&
        args[0]?.endsWith('/helper.js') && args[1] === '--bundled') return;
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
export function personalCopy(personal: Table, expected: Table, home: string): boolean {
    if (expected.type === 'streamable_http') return Object.values(personal).some(server => table(server) && server.url === expected.url);
    // The Codex startup relay must not turn an existing personal declaration
    // (including a disabled one) into a second, independently eligible server.
    const args = expected.args;
    const wrapped = expected.command === 'node' && strings(args) && args.length >= 2 &&
        typeof expected.cwd === 'string' && resolve(expected.cwd, args[0]!).endsWith(sep + join('lib', 'skills', 'stdio.mjs'));
    return Object.values(personal).some(server => {
        if (!table(server) || typeof server.cwd !== 'string' || !server.cwd) return false;
        const matches = server.command === expected.command && isDeepStrictEqual(server.args ?? [], args);
        if (!matches && !(wrapped && server.command === args[1] && isDeepStrictEqual(server.args ?? [], args.slice(2)))) return false;
        if (!isDeepStrictEqual(table(server.env) ? { ...server.env } : server.env ?? {}, expected.env)
            || !isDeepStrictEqual(server.env_vars ?? [], expected.env_vars)) return false;
        try {
            return realpathSync.native(fromDirectory(home, server.cwd)) === expected.cwd;
        } catch {
            return false;
        }
    });
}

// Resolve catalog and HTTP authorization in the background. Each read of the table still
// checks the current local marketplace, effective transport and per-server tool policy.
export async function refreshPluginServers(home: string, env: NodeJS.ProcessEnv, refresh: (rows: unknown[]) => void | Promise<void>) {
    const command = codexCommand(env);
    await refreshRows(home, env, command && { command: command[0]!, args: command.slice(1) }, refresh);
}

export function pluginServers(home: string, env: NodeJS.ProcessEnv, personal: Table, knownHttpRows?: unknown[]): Table {
    if (!existsSync(join(home, 'plugins', 'cache'))) return {};
    const bin = codexCommand(env);
    if (!bin) return {};
    // The native form expands Windows short names, as the checks below do.
    const root = realpathSync.native(home);
    const [command, ...prefix] = bin;
    let deadline = Date.now() + 5000;
    function run(args: string[], until = deadline): Listing {
        const timeout = until - Date.now();
        if (timeout <= 0) return {};
        try {
            return { value: JSON.parse(execFileSync(command!, [...prefix, ...args, '--json'], {
                cwd: root, env: { ...env, CODEX_HOME: root }, timeout, killSignal: 'SIGKILL',
                encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true
            })) };
        } catch (e) {
            return { refused: refusal(e) };
        }
    }
    const inventory = (args: string[]): unknown => run(args).value;
    // Plugins from a marketplace Codex cannot list are left out. The others are served. The listings by
    // name have five seconds of their own, which leaves the window for the servers as long as it was.
    const markets = run(['plugin', 'marketplace', 'list']);
    const named = Date.now();
    const list = localPluginRows(markets, extra => run(['plugin', 'list', ...extra], named + 5000), root);
    if (!list?.installed) return {};
    deadline += Date.now() - named;
    // A copy in a marketplace Codex refused to list may declare the same HTTP server.
    let elsewhere: { names?: Set<string> } | undefined;
    const shadowed = (name: string) => {
        if (!list.broken.length) return false;
        elsewhere ??= { names: cachedServerNames(root, list.broken) };
        return !elsewhere.names || elsewhere.names.has(name);
    };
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
    let httpRows: unknown = knownHttpRows;
    const found = new Map<string, Table>();
    for (const [name, candidate] of candidates) {
        if (!candidate) continue;
        const expected = transportFor(candidate, env);
        if (!expected || personalCopy(personal, expected, root)) continue;
        if ((expected.type === 'streamable_http' || list.broken.includes('openai-curated-remote')) && shadowed(name)) continue;
        const row = inventory(['mcp', 'get', name]);
        if (!table(row) || row.name !== name || row.enabled !== true || row.disabled_reason !== null || !table(row.transport)) continue;
        const t = row.transport;
        if (expected.type === 'streamable_http') {
            if (!isDeepStrictEqual(t, expected)) continue;
            // get reports tool permissions. list reports whether Codex holds the sign-in.
            httpRows ??= inventory(['mcp', 'list']) ?? [];
            if (!Array.isArray(httpRows)) continue;
            const matches = httpRows.filter(r => table(r) && r.name === name);
            const [listed] = matches;
            if (matches.length !== 1 || listed.enabled !== true || listed.disabled_reason !== null ||
                (!['unknown', 'unsupported', 'bearer_token'].includes(listed.auth_status) && !(['not_logged_in', 'o_auth'].includes(listed.auth_status) && !expected.bearer_token_env_var && !expected.http_headers && !expected.env_http_headers)) ||
                !isDeepStrictEqual(listed.transport, expected)) continue;
        } else {
            if (typeof t.cwd !== 'string' || !isAbsolute(t.cwd)) continue;
            try {
                if (!isDeepStrictEqual({ ...t, cwd: realpathSync.native(t.cwd), env: t.env ?? {} }, expected)) continue;
            } catch {
                continue;
            }
        }
        if (![row.enabled_tools, row.disabled_tools].every(v => v === null || strings(v))) continue;
        const config = expected.type === 'streamable_http' ? {
            url: expected.url, http_headers: expected.http_headers, env_http_headers: expected.env_http_headers,
            bearer_token_env_var: expected.bearer_token_env_var
        } : expected;
        found.set(name, { ...config, enabled_tools: row.enabled_tools, disabled_tools: row.disabled_tools });
    }
    return Object.fromEntries(found);
}

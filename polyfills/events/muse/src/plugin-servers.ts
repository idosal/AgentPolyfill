import { spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const id = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const toolNamespace = (name: string) => name.replace(/[^A-Za-z0-9_]/g, '_');
const digest = /^sha256:[0-9a-f]{64}$/;
const passThrough = ['HOME', 'PATH', 'USER', 'LOGNAME', 'TMPDIR', 'TEMP', 'TMP', 'SHELL', 'LANG', 'LC_ALL', 'TERM',
    'PROVENANCE_PROVIDER_SCOPE', ...(process.platform === 'win32' ? ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT'] : [])];

function hostEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
    return Object.fromEntries(passThrough.flatMap(k => env[k] === undefined ? [] : [[k, env[k]]]));
}

function inside(root: string, file: string) {
    const rel = relative(root, file);
    return !!rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

function declaration(cap: Json, root: string, owner: string, data: string, env: NodeJS.ProcessEnv): Json | undefined {
    if (cap.cwd != null) return;
    if (cap.transport === 'http' && typeof cap.url === 'string') return { type: 'http', url: cap.url };
    const argv = cap.command;
    const path = cap.source_relative_path;
    if (cap.transport !== 'stdio' || !Array.isArray(argv) || !argv.length ||
        !argv.every(a => typeof a === 'string' && a && !a.includes('${'))) return;
    let command: string[] = argv;
    if (path == null && cap.source_path == null) {
        // Without a resolved file, only a bare executable has no workspace path to infer.
        if (argv.length !== 1 || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(argv[0])) return;
    } else {
        if (typeof path !== 'string' || isAbsolute(path) || path.split(/[\\/]/).includes('..') ||
            typeof cap.source_path !== 'string' || !isAbsolute(cap.source_path) || argv.filter(a => a === path).length !== 1) return;
        if (argv.some(a => a !== path && (/[\\/]/.test(a) || a === '..' || a === '.'))) return;
        // The host may report one of the two paths through a link (a linked home or temporary folder), so compare what they resolve to.
        const file = realpathSync(cap.source_path);
        if (file !== realpathSync(resolve(root, path)) || !inside(realpathSync(root), file) || !statSync(file).isFile()) return;
        command = argv.map(a => a === path ? file : a);
    }
    const child = hostEnvironment(env);
    Object.assign(child, { MUSE_PLUGIN_ID: owner, MUSE_PLUGIN_ROOT: root, PLUGIN_ROOT: root, CLAUDE_PLUGIN_ROOT: root,
        MUSE_PLUGIN_DATA_DIR: data, PLUGIN_DATA: data, CLAUDE_PLUGIN_DATA: data });
    if (env.MUSE_SESSION_ID) child.MUSE_SESSION_ID = env.MUSE_SESSION_ID;
    return { type: 'stdio', command: command[0], args: command.slice(1), env: child };
}

/** Inspect the installed package and the host's decision on its current definition. */
export function pluginServers(env: NodeJS.ProcessEnv, muse: string | undefined, config: string, owner: string,
    approvals: unknown, configured: string[], only?: string[]): Map<string, Json> {
    const servers = new Map<string, Json>();
    const own = env.MUSE_PLUGIN_DATA_DIR;
    if (!muse || !object(approvals) || !own || !isAbsolute(own) || basename(own) !== owner ||
        (env.MUSE_PLUGIN_ID && env.MUSE_PLUGIN_ID !== owner)) return servers;
    const plugins = dirname(dirname(own));
    if (basename(dirname(own)) !== 'data' || basename(plugins) !== 'plugins' || basename(dirname(plugins)) !== 'muse') return servers;
    const requested = only && new Set(only.map(toolNamespace));
    const namespaces = new Map<string, Set<string>>();
    function recordName(name: string) {
        const prefix = toolNamespace(name);
        const names = namespaces.get(prefix) ?? new Set<string>();
        names.add(name);
        namespaces.set(prefix, names);
    }
    configured.forEach(recordName);
    const owners = new Set<string>();
    for (const [key, approval] of Object.entries(approvals)) {
        const parts = key.split(':');
        const [prefix, plugin, kind, server] = parts;
        if (parts.length === 4 && prefix === 'plugin' && plugin && id.test(plugin) && kind === 'mcp_server' &&
            server && id.test(server) && object(approval) && approval.enabled === true &&
            (!requested || requested.has(toolNamespace('plugin:' + plugin + ':' + server)))) owners.add(plugin);
    }
    const hostEnv = { ...hostEnvironment(env), XDG_CONFIG_HOME: config, XDG_DATA_HOME: dirname(dirname(plugins)) };
    for (const plugin of owners) {
        try {
            const run = spawnSync(muse, ['plugins', 'inspect', plugin, '--json'], { env: hostEnv, encoding: 'utf8',
                timeout: 5000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
            if (run.status !== 0) continue;
            const row = JSON.parse(run.stdout);
            const record = row.record;
            if (row.active !== true || row.valid !== true || record?.enabled !== true || record.id !== plugin ||
                row.plugin?.id !== plugin || record.manifest_family !== 'native' || !digest.test(record.package_sha256) ||
                !Array.isArray(row.runtime_capabilities) || !Array.isArray(row.plugin.capabilities?.mcp_servers)) continue;
            const root = record.cache_path;
            const cache = join(plugins, 'cache');
            if (!isAbsolute(root) || !inside(cache, root) || realpathSync(root) !== join(realpathSync(cache), relative(cache, root))) continue;
            const caps: Json[] = row.plugin.capabilities.mcp_servers.filter(object);
            for (const cap of caps) {
                if (typeof cap.id !== 'string' || !id.test(cap.id) || caps.filter(c => c.id === cap.id).length !== 1) continue;
                const key = 'plugin:' + plugin + ':mcp_server:' + cap.id;
                const approval = approvals[key];
                const reviews = row.runtime_capabilities.filter((r: Json) => object(r?.candidate) && r.candidate.stable_id === key);
                if (!object(approval) || approval.enabled !== true || reviews.length !== 1) continue;
                const { candidate, status } = reviews[0];
                if (status !== 'trusted_enabled' || candidate.kind !== 'mcp_server' || candidate.plugin_id !== plugin ||
                    candidate.capability_id !== cap.id || candidate.source_digest !== record.package_sha256 ||
                    candidate.definition_hash !== approval.trusted_definition_hash || !digest.test(candidate.definition_hash)) continue;
                const name = 'plugin:' + plugin + ':' + cap.id;
                recordName(name);
                if (plugin === owner || (only && !only.includes(name))) continue;
                try {
                    const server = declaration(cap, root, plugin, join(dirname(own), plugin), env);
                    if (server) servers.set(name, server);
                } catch { /* One missing file does not hide a sibling server. */ }
            }
        } catch { /* Unreadable inventory or package. */ }
    }
    for (const name of servers.keys()) {
        if (namespaces.get(toolNamespace(name))!.size > 1) servers.delete(name);
    }
    return servers;
}

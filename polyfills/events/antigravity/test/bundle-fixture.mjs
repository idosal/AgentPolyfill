// Apply a bundle manifest to a local plugin and exchange MCP messages over stdio.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

export const adapter = fileURLToPath(new URL(import.meta.url.includes('/.build/') ? '../..' : '..', import.meta.url));
export const json = file => JSON.parse(readFileSync(file, 'utf8'));
export function write(file, value) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify(value));
}
export function install(root, owner, folder = 'nested/drop in', bundle = true) {
    write(join(root, 'plugin.json'), { name: owner, version: '1.0.0', description: 'Local event feed.' });
    copyFileSync(join(adapter, '../claude-code/test/fixture-events-server.ts'), join(root, 'feed.ts'));
    writeFileSync(join(root, 'updates'), '');
    write(join(root, 'mcp_config.json'), {
        mcpServers: {
            feed: {
                command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/feed.ts'],
                env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/updates', FIXTURE_TICKET_DELIVERY: 'push' }
            }
        }
    });
    if (bundle) {
        const manifest = json(join(adapter, 'bundle-manifest.json'));
        for (const { from, to } of manifest.files) {
            const target = join(root, folder, to);
            mkdirSync(dirname(target), { recursive: true });
            copyFileSync(resolve(adapter, from), target);
        }
        const substitute = text => text.replaceAll('{owner}', owner).replaceAll('{folder}', folder);
        for (const [path, additions] of Object.entries(manifest.entry)) {
            const file = join(root, substitute(path));
            const data = existsSync(file) ? json(file) : {};
            const merge = (target, extra) => {
                for (const [key, value] of Object.entries(extra)) {
                    if (!Object.hasOwn(target, key)) target[key] = value;
                    else if (value && typeof value === 'object' && !Array.isArray(value)) merge(target[key], value);
                    else throw Error('Occupied manifest entry ' + key);
                }
            };
            function expand(value) {
                if (typeof value === 'string') return substitute(value);
                if (Array.isArray(value)) return value.map(expand);
                if (!value || typeof value !== 'object') return value;
                if (Array.isArray(value.$shell)) return value.$shell.map(word => "'" + substitute(word).replaceAll("'", "'\\''") + "'").join(' ');
                return Object.fromEntries(Object.entries(value).map(([k, v]) => [substitute(k), expand(v)]));
            }
            merge(data, expand(additions));
            write(file, data);
        }
    }
    return { name: owner, enabled: true, path: root, mcpServers: Object.keys(json(join(root, 'mcp_config.json')).mcpServers) };
}
export function hook(root, env, event, input) {
    const groups = Object.values(json(join(root, 'hooks.json')));
    const entries = groups.flatMap(g => g[event] ?? []);
    const entry = entries.find(e => !e.matcher || new RegExp('^(?:' + e.matcher + ')$').test(input.toolCall?.name));
    assert.ok(entry, event);
    const command = entry.hooks?.[0]?.command ?? entry.command;
    // exec keeps the hook a direct child of this process, as the servers are, whichever shell /bin/sh is.
    const r = spawnSync('exec ' + command, { shell: true, cwd: root, env, timeout: 15000, input: JSON.stringify({ ...input, hookEventName: event }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
}
export async function client(row, env, key = 'ev', surface = 'app') {
    const data = join(env.HOME, '.gemini', surface === 'cli' ? 'antigravity-cli' : 'antigravity');
    const launchEnv = { ...env, PLUGIN_ROOT: row.path, PLUGIN_DATA: join(data, 'plugin_data', row.name) };
    const { command, args } = json(join(row.path, 'mcp_config.json')).mcpServers[key];
    const child = spawn(command, args.map(a => a.replaceAll('${PLUGIN_ROOT}', row.path)), { cwd: row.path, env: launchEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    const exited = once(child, 'close');
    const lines = createInterface({ input: child.stdout });
    const pending = new Map();
    let next = 0;
    lines.on('line', line => {
        const message = JSON.parse(line);
        pending.get(message.id)?.(message.result);
    });
    const request = (method, params = {}) => new Promise((done, reject) => {
        const id = ++next;
        const timer = setTimeout(() => { pending.delete(id); reject(Error(method + ' timed out')); }, 12000);
        pending.set(id, result => { clearTimeout(timer); pending.delete(id); done(result); });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
    const close = async () => {
        child.stdin.end();
        const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
        try { await exited; } finally { clearTimeout(timer); }
    };
    try {
        await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'antigravity', version: '1.5.25' } });
        child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    } catch (error) { await close(); throw error; }
    return {
        request, close, tools: async () => (await request('tools/list')).tools.map(t => t.name),
        async call(name, args, conversationId) {
            const gate = hook(row.path, env, 'PreToolUse', {
                toolCall: { name: 'mcp_' + row.name + '_' + key + '_' + name, args }, conversationId,
                cwd: row.path, workspacePaths: [row.path],
                transcriptPath: join(data, 'brain', conversationId, '.system_generated/logs/transcript.jsonl')
            });
            assert.equal(gate.decision, name === 'watch_event' ? 'force_ask' : 'allow', JSON.stringify(gate));
            const reply = await request('tools/call', { name, arguments: { ...args, ...gate.overwrite } });
            assert.equal(reply.isError, false, reply.content[0].text);
            return reply.content[0].text;
        }
    };
}

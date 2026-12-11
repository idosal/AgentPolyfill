// Run Codex with a local marketplace and a signed-out, throwaway home. The
// app-server's MCP inventory and tool-call RPCs need no model turn.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'codex-tasks-real-'));
const home = join(dir, 'codex');
const market = join(dir, 'market');
const owner = 'garden';
const plugin = join(market, owner);
const binary = process.env.CODEX_BIN || 'codex';
const proxy = 'http://127.0.0.1:1';
const env = { HOME: dir, CODEX_HOME: home, PATH: process.env.PATH, TMPDIR: join(dir, 'tmp'),
    XDG_CACHE_HOME: join(dir, 'cache'), XDG_CONFIG_HOME: join(dir, 'config'), XDG_DATA_HOME: join(dir, 'data'),
    GIT_ALLOW_PROTOCOL: 'file', DISABLE_AUTOUPDATER: '1', OTEL_SDK_DISABLED: 'true',
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: '127.0.0.1,localhost' };
const exec = (command, args) => execFileSync(command, args, { cwd: dir, env, timeout: 30_000, encoding: 'utf8' });
const json = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };

async function check() {
    const child = spawn(binary, ['app-server'], { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const exited = once(child, 'close');
    let stderr = '', next = 0;
    const pending = new Map();
    const questions = [];
    child.stderr.on('data', bytes => { stderr = (stderr + bytes).slice(-4096); });
    createInterface({ input: child.stdout }).on('line', line => {
        const message = JSON.parse(line);
        if (message.method === 'mcpServer/elicitation/request') {
            questions.push(message.params);
            child.stdin.write(JSON.stringify({ id: message.id, result: { action: 'accept', content: { decision: 'no' }, _meta: null } }) + '\n');
        } else if (!message.method) pending.get(message.id)?.(message);
    });
    function rpc(method, params) {
        const id = ++next;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { pending.delete(id); reject(Error(method + ' timed out. ' + stderr)); }, 30_000);
            pending.set(id, message => {
                clearTimeout(timer);
                pending.delete(id);
                if (message.error) reject(Error(method + ' ' + JSON.stringify(message.error)));
                else resolve(message.result);
            });
            child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
        });
    }
    try {
        await rpc('initialize', { clientInfo: { name: 'tasks-check', version: '1' }, capabilities: { experimentalApi: true } });
        child.stdin.write('{"method":"initialized"}\n');
        const { thread } = await rpc('thread/start', { cwd: dir, ephemeral: true, approvalPolicy: 'on-request', sandbox: 'read-only' });
        const { data } = await rpc('mcpServerStatus/list', { threadId: thread.id });
        const tools = name => Object.keys(data.find(row => row.name === name)?.tools ?? {}).sort();
        assert.deepEqual(tools('garden-tasks'), ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task']);
        assert.equal(tools('garden-events').length, 6);
        const answer = await rpc('mcpServer/tool/call', { threadId: thread.id, server: 'garden-tasks', tool: 'list_task_servers', arguments: {} });
        assert.match(answer.content[0].text, /^- jobs: offers Tasks; tools: .*slow/m);
        assert.doesNotMatch(answer.content[0].text, /garden-events|garden-tasks|personal/);
        const events = await rpc('mcpServer/tool/call', { threadId: thread.id, server: 'garden-events', tool: 'list_event_types', arguments: {} });
        const text = events.content[0].text;
        assert.deepEqual(JSON.parse(text.slice(text.indexOf('\n') + 1)).servers.map(s => s.server), ['alerts']);
        assert.doesNotMatch(text, /garden-tasks|personal/);
        const start = await rpc('mcpServer/tool/call', { threadId: thread.id, server: 'garden-tasks', tool: 'start_task',
            arguments: { server: 'jobs', tool: 'slow', arguments: { text: 'garden task' } } });
        assert.equal(questions.length, 1, JSON.stringify(start));
        assert.equal(questions[0].serverName, 'garden-tasks');
        assert.match(questions[0].message, /jobs[\s\S]*slow[\s\S]*garden task/);
        assert.match(start.content[0].text, /chose not to start/);
        assert.doesNotMatch(readFileSync(join(dir, 'jobs.log'), 'utf8'), /"method":"tools\/call"/);
        console.log('Codex listed 7 Tasks tools and 6 Events tools, returned jobs and alerts, and honored the declined task start.');
    } finally {
        child.stdin.end();
        const stop = setTimeout(() => child.kill('SIGTERM'), 1000);
        const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
        try { await exited; } finally { clearTimeout(stop); clearTimeout(kill); }
    }
}

try {
    mkdirSync(env.TMPDIR);
    mkdirSync(home);
    writeFileSync(join(home, 'config.toml'), [
        'check_for_update_on_startup = false', 'model = "local"', 'model_provider = "fixture"',
        '[model_providers.fixture]', 'name = "Local fixture"', 'base_url = "http://127.0.0.1:1/v1"',
        'wire_api = "responses"', 'requires_openai_auth = false', '[analytics]', 'enabled = false',
        '[feedback]', 'enabled = false', '[mcp_servers.personal]', 'command = "node"', 'args = ["-e", "process.exit(0)"]'
    ].join('\n'));
    json(join(market, '.agents/plugins/marketplace.json'), { name: 'local-tasks', plugins: [
        { name: owner, source: { source: 'local', path: './' + owner }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' } }
    ] });
    json(join(plugin, '.codex-plugin/plugin.json'), { name: owner, version: '1.0.0', description: 'Garden jobs', mcpServers: './.mcp.json' });
    copyFileSync(join(repo, 'polyfills/tasks/codex/test/fixture-tasks-server.mjs'), join(plugin, 'jobs.mjs'));
    copyFileSync(join(repo, 'polyfills/events/claude-code/test/fixture-events-server.ts'), join(plugin, 'alerts.mts'));
    json(join(plugin, '.mcp.json'), { mcpServers: {
        jobs: { command: 'node', args: ['./jobs.mjs'], cwd: '.', env: { FIXTURE_LOG: join(dir, 'jobs.log') } },
        alerts: { command: 'node', args: ['./alerts.mts'], cwd: '.', env: { FIXTURE_UPSTREAM: join(dir, 'alerts.jsonl') } }
    } });
    for (const family of ['events', 'tasks']) {
        exec(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', 'codex', family]);
    }
    console.log(exec(binary, ['--version']).trim());
    exec(binary, ['plugin', 'marketplace', 'add', market]);
    exec(binary, ['plugin', 'add', owner + '@local-tasks']);
    await check();
} finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}

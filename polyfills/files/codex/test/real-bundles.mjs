// Signed-out Codex app-server, a local marketplace, and one fixture server. No model turn is started.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const adapter = fileURLToPath(new URL('..', import.meta.url));
const fixture = mkdtempSync(join(tmpdir(), 'codex-files-bundle-'));
const home = join(fixture, 'codex'), market = join(fixture, 'market'), plugin = join(market, 'acme');
const codex = process.env.CODEX_BIN || 'codex';
const env = { HOME: fixture, USERPROFILE: fixture, CODEX_HOME: home, PATH: process.env.PATH, TMPDIR: join(fixture, 'tmp'),
    XDG_CACHE_HOME: fixture, XDG_CONFIG_HOME: fixture, XDG_DATA_HOME: fixture, GIT_ALLOW_PROTOCOL: 'file',
    OTEL_SDK_DISABLED: 'true', DISABLE_AUTOUPDATER: '1', HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1', ALL_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' };
const write = (path, object) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(object)); };
const run = (...args) => execFileSync(codex, args, { cwd: fixture, env, timeout: 30000, encoding: 'utf8' });
let proc, exited;
try {
    mkdirSync(env.TMPDIR);
    mkdirSync(home);
    writeFileSync(join(home, 'config.toml'), 'check_for_update_on_startup = false\n[analytics]\nenabled = false\n');
    write(join(market, '.agents/plugins/marketplace.json'), { name: 'local-files', plugins: [{
        name: 'acme', source: { source: 'local', path: './acme' }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' }
    }] });
    write(join(plugin, '.codex-plugin/plugin.json'), { name: 'acme', version: '1.0.0', description: 'Local file exports', mcpServers: './.mcp.json' });
    const decl = { orders: { command: 'node', args: ['./orders.mjs'], cwd: '.' } };
    copyFileSync(join(adapter, 'test/fixture-files-server.mjs'), join(plugin, 'orders.mjs'));
    for (const dir of [resolve(adapter, '../../events/codex'), adapter]) {
        const m = JSON.parse(readFileSync(join(dir, 'bundle-manifest.json'), 'utf8'));
        mkdirSync(join(plugin, m.folder), { recursive: true });
        for (const { from, to } of m.files) copyFileSync(join(dir, from), join(plugin, m.folder, to));
        Object.assign(decl, JSON.parse(JSON.stringify(m.entry.codexServers).replaceAll('{owner}', 'acme').replaceAll('{ownerEnv}', 'ACME').replaceAll('{folder}', m.folder)));
    }
    write(join(plugin, '.mcp.json'), { mcpServers: decl });
    console.log(run('--version').trim());
    run('plugin', 'marketplace', 'add', market);
    run('plugin', 'add', 'acme@local-files');
    proc = spawn(codex, ['app-server', '-c', 'model_provider="fixture"', '-c',
        'model_providers.fixture={name="Local",base_url="http://127.0.0.1:1/v1",wire_api="responses",requires_openai_auth=false}'],
        { cwd: fixture, env, stdio: ['pipe', 'pipe', 'pipe'] });
    exited = once(proc, 'close');
    let stderr = '';
    proc.stderr.on('data', part => { stderr = (stderr + part).slice(-4096); });
    const replies = new Map();
    createInterface({ input: proc.stdout }).on('line', line => {
        const m = JSON.parse(line);
        if (!m.method) replies.get(m.id)?.(m);
    });
    let seq = 0;
    const request = (method, params) => new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => reject(Error(method + ' timed out. ' + stderr)), 30000);
        replies.set(id, m => {
            clearTimeout(timer);
            replies.delete(id);
            if (m.error) reject(Error(method + ' ' + JSON.stringify(m.error))); else resolve(m.result);
        });
        proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
    await request('initialize', { clientInfo: { name: 'files-check', version: '1' }, capabilities: { experimentalApi: true } });
    proc.stdin.write('{"method":"initialized"}\n');
    const { thread } = await request('thread/start', { cwd: fixture, ephemeral: true, approvalPolicy: 'on-request', sandbox: 'read-only' });
    const { data } = await request('mcpServerStatus/list', { threadId: thread.id });
    const tools = name => Object.keys(data.find(row => row.name === name)?.tools ?? {}).sort();
    assert.ok(tools('orders').includes('export_orders'));
    assert.deepEqual(tools('acme-files'), ['call_file_tool', 'describe_file_tool', 'list_file_servers']);
    assert.equal(tools('acme-events').length, 6);
    const listed = await request('mcpServer/tool/call', { threadId: thread.id, server: 'acme-files', tool: 'list_file_servers', arguments: {} });
    assert.match(listed.content[0].text, /- orders: tools:.*export_orders/);
    assert.doesNotMatch(listed.content[0].text, /acme-(files|events)/);
    console.log('Codex listed three Files tools and six Events tools. Files listed only orders.');
} finally {
    if (proc) {
        proc.stdin.end();
        const kill = setTimeout(() => proc.kill('SIGKILL'), 3000);
        try { await exited; } finally { clearTimeout(kill); }
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
}

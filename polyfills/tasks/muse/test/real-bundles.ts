// Read the real Muse session inventory before any turn starts.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts';

const adapter = fileURLToPath(new URL('../', import.meta.url));
const repo = resolve(adapter, '../../..');
const owner = 'acme-deploys';
const p = pluginProfile(owner, true);
const expected = ['cancel_task', 'check_task', 'list_task_tools', 'reply_to_task_choice', 'reply_to_task_text', 'run_task'];

async function inspect(full: boolean) {
    const child = spawn('muse', ['serve', '--provider', 'echo', '--trust-workspace', '--disable-shell'], {
        cwd: p.home, env: p.env, stdio: ['pipe', 'pipe', 'pipe']
    });
    const exited = once(child, 'close');
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    const lines = createInterface({ input: child.stdout });
    const reader = lines[Symbol.asyncIterator]();
    let sequence = 0, stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    async function request(method: string, params: object) {
        const id = ++sequence;
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        for (;;) {
            const line = await reader.next();
            assert.ok(!line.done, method + ': ' + stderr);
            const reply = JSON.parse(line.value);
            if (reply.id !== id) continue;
            assert.ok(!reply.error, JSON.stringify(reply.error));
            return reply.result;
        }
    }
    try {
        await request('initialize', { clientInfo: { name: 'tasks_test', version: '1' }, capabilities: { experimentalApi: true } });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
        const { session } = await request('session/start', { commandId: '01936a6d-52e4-7000-8000-000000000001', workspaceRoot: p.home });
        const deadline = Date.now() + 35000;
        let servers;
        do {
            ({ servers } = await request('mcpServer/readInventory', { sessionId: session.sessionId, includeTools: true }));
            const tools = (name: string): string[] => servers.find(s => s.name === name)?.tools ?? [];
            const copy = tools('plugin:' + owner + ':tasks-copy');
            const events = tools('plugin:' + owner + ':events-copy');
            const active = full ? tools('plugin:mcp-task-monitor:tasks') : copy;
            if (active.includes('run_task') && events.includes('list_event_types')) {
                assert.deepEqual([...active].sort(), full ? expected.filter(n => n !== 'reply_to_task_choice') : expected);
                assert.ok(!events.some(tool => expected.includes(tool)));
                if (full) assert.deepEqual(copy, []);
                console.log(`${full ? 'Full Tasks' : 'Bundled Tasks'}: ${active.join(', ')}. Events: ${events.length} tools.` +
                    (full ? ' Bundled Tasks: 0 tools.' : ''));
                return;
            }
            await delay(200);
        } while (Date.now() < deadline);
        assert.fail('Muse inventory did not settle: ' + JSON.stringify(servers));
    } finally {
        child.stdin.end();
        await exited;
        clearTimeout(timer);
        lines.close();
    }
}

try {
    assert.ok(p.available, 'Muse Code must be on PATH');
    console.log(p.command('--version').trim());
    const root = join(p.home, owner);
    mkdirSync(join(root, '.muse-plugin'), { recursive: true });
    mkdirSync(join(root, 'mcp'));
    copyFileSync(join(adapter, '../codex/test/fixture-tasks-server.mjs'), join(root, 'mcp/jobs.mjs'));
    writeFileSync(join(root, '.muse-plugin/plugin.json'), JSON.stringify({
        schemaVersion: 1, name: owner, version: '1.0.0', description: 'Local jobs',
        compat: { source: 'native', manifestDir: '.muse-plugin' },
        capabilities: { mcpServers: [{ id: 'jobs', transport: 'stdio', command: ['node', 'mcp/jobs.mjs'] }] }
    }));
    for (const family of ['events', 'tasks']) execFileSync(process.execPath, [
        join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', root, '--host', 'muse', family
    ], { cwd: p.home, env: p.env });
    p.command('plugins', 'install', root);
    p.command('plugins', 'approve', owner);
    await inspect(false);
    const { installed } = p.command('plugins', 'install', join(adapter, 'plugin'));
    const market = JSON.parse(readFileSync(join(repo, 'muse-marketplace.json'), 'utf8'));
    p.command('plugins', 'approve', 'mcp-task-monitor');
    await inspect(true);
    assert.equal(installed.package_sha256, market.plugins.find(x => x.name === 'mcp-task-monitor').integrity.digest);
    console.log('PASS: both native inventories, full package digest, 0 model turns.');
} finally { p.close(); }

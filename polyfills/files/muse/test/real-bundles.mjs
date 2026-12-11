// Read Muse's native MCP inventory in a fresh session before sending a prompt.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const owner = 'acme-deploys';
const p = pluginProfile(owner, true);
const filesTools = ['call_file_tool', 'describe_file_tool', 'list_file_servers'];

async function inventory(full) {
    const host = spawn('muse', ['serve', '--provider', 'echo', '--trust-workspace', '--disable-shell'], {
        cwd: p.home, env: p.env, stdio: ['pipe', 'pipe', 'pipe']
    });
    const closed = once(host, 'close');
    const timeout = setTimeout(() => host.kill('SIGKILL'), 60000);
    let stderr = '', next = 0;
    host.stderr.on('data', data => { stderr += data; });
    const lines = createInterface({ input: host.stdout });
    const reader = lines[Symbol.asyncIterator]();
    async function request(method, params) {
        const id = ++next;
        host.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        for (;;) {
            const line = await reader.next();
            assert.ok(!line.done, 'Muse closed during ' + method + ': ' + stderr);
            const reply = JSON.parse(line.value);
            if (reply.id === id) {
                assert.ok(!reply.error, JSON.stringify(reply.error));
                return reply.result;
            }
        }
    }
    try {
        const init = await request('initialize', {
            clientInfo: { name: 'files_test', version: '1' }, capabilities: { experimentalApi: true }
        });
        assert.equal(init.experimentalApi, true);
        host.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
        const { session } = await request('session/start', {
            // Muse answers a repeated command id with the session it started before.
            commandId: '01936a6d-52e4-7000-8000-00000000000' + (full ? '2' : '1'), workspaceRoot: p.home
        });
        const end = Date.now() + 25000;
        let servers;
        do {
            ({ servers } = await request('mcpServer/readInventory', { sessionId: session.sessionId, includeTools: true }));
            const tools = name => servers.find(s => s.name === name)?.tools ?? [];
            const copy = tools('plugin:' + owner + ':files-copy');
            const events = tools('plugin:' + owner + ':events-copy');
            const files = full ? tools('plugin:mcp-files:files') : copy;
            if (files.length && events.length) {
                assert.deepEqual([...files].sort(), filesTools);
                assert.ok(events.includes('list_event_types'));
                assert.ok(events.every(name => !filesTools.includes(name)));
                if (full) assert.deepEqual(copy, []);
                console.log((full ? 'Full Files plugin' : 'Bundled Files') + ' listed ' + files.join(', ') +
                    ' alongside ' + events.length + ' Events tools before the first turn.');
                return;
            }
            await delay(200);
        } while (Date.now() < end);
        assert.fail('Muse inventory did not settle: ' + JSON.stringify(servers));
    } finally {
        host.stdin.end();
        await closed;
        clearTimeout(timeout);
        lines.close();
    }
}

try {
    assert.ok(p.available, 'Muse Code must be on PATH');
    console.log(p.command('--version').trim());
    const plugin = join(p.home, owner);
    mkdirSync(join(plugin, '.muse-plugin'), { recursive: true });
    copyFileSync(join(root, 'polyfills/files/codex/test/fixture-files-server.mjs'), join(plugin, 'exports.mjs'));
    writeFileSync(join(plugin, '.muse-plugin/plugin.json'), JSON.stringify({
        schemaVersion: 1, name: owner, version: '1.0.0', description: 'Local file publisher',
        compat: { source: 'native', manifestDir: '.muse-plugin' },
        capabilities: { mcpServers: [{ id: 'shop', transport: 'stdio', command: ['node', 'exports.mjs'] }] }
    }));
    for (const family of ['events', 'files']) {
        execFileSync(process.execPath, [join(root, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', root, '--plugin', plugin, '--host', 'muse', family], { cwd: p.home, env: p.env });
    }
    p.command('plugins', 'install', plugin);
    p.command('plugins', 'approve', owner);
    await inventory(false);
    const { installed } = p.command('plugins', 'install', join(root, 'polyfills/files/muse/plugin'));
    const marketplace = JSON.parse(readFileSync(join(root, 'muse-marketplace.json'), 'utf8'));
    assert.equal(installed.package_sha256, marketplace.plugins.find(plugin => plugin.name === 'mcp-files').integrity.digest);
    p.command('plugins', 'approve', 'mcp-files');
    await inventory(true);
} finally {
    p.close();
}

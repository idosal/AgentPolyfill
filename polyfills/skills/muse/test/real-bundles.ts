// Read Muse's own tool inventory and skill catalog before the first model turn.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts';
import { adapter, publisher, toolNames } from './copy-fixture.ts';

const owner = 'acme-deploys';
const p = pluginProfile(owner, true);
const repo = resolve(adapter, '../../..');
async function inspect(full: boolean) {
    const muse = spawn('muse', ['serve', '--provider', 'echo', '--trust-workspace', '--disable-shell'], {
        cwd: p.home, env: p.env, stdio: ['pipe','pipe','pipe']
    });
    const exited = once(muse, 'close');
    const timeout = setTimeout(() => muse.kill('SIGKILL'), 60000);
    const lines = createInterface({ input: muse.stdout });
    const reader = lines[Symbol.asyncIterator]();
    let sequence = 0, stderr = '';
    muse.stderr.on('data', chunk => { stderr += chunk; });
    async function request(method: string, params: object) {
        const id = ++sequence;
        muse.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        for (;;) {
            const line = await reader.next();
            assert.ok(!line.done, 'Muse closed during ' + method + ': ' + stderr);
            const reply = JSON.parse(line.value);
            if (reply.id !== id) continue;
            assert.ok(!reply.error, method + ': ' + JSON.stringify(reply.error));
            return reply.result;
        }
    }
    try {
        await request('initialize', { clientInfo: { name: 'skills_test', version: '1' }, capabilities: { experimentalApi: true } });
        muse.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
        const { session } = await request('session/start', { commandId: '01936a6d-52e4-7000-8000-000000000001', workspaceRoot: p.home });
        let servers, skills;
        const end = Date.now() + 35000;
        do {
            ({ servers } = await request('mcpServer/readInventory', { sessionId: session.sessionId, includeTools: true }));
            const tools = id => servers.find(s => s.name === id)?.tools ?? [];
            const copy = tools('plugin:' + owner + ':skills-copy');
            const events = tools('plugin:' + owner + ':events-copy');
            skills = JSON.parse(p.command('skills', 'list', '--json')).skills.map(s => s.name);
            const haveStub = skills.some(name => name.startsWith('skills-copy:plugin:acme-deploys:feed:'));
            if (events.includes('list_event_types') && (full ? tools('plugin:mcp-skill-reference:skills').includes('read_publisher_files') && !copy.length && !haveStub : copy.length && haveStub)) {
                assert.deepEqual([...copy].sort(), full ? [] : [...toolNames].sort());
                assert.ok(!events.some(t => toolNames.includes(t)));
                assert.ok(!skills.some(name => name.startsWith('skills-copy:') && !name.includes(':acme-deploys:feed:')));
                console.log(full ? 'Full reader listed read_publisher_files; copy listed 0 tools.' :
                    'Muse listed ' + copy.join(', ') + ' and the native planting skill.');
                console.log(events.length + ' Events tools; 0 model turns.');
                return;
            }
            await delay(200);
        } while (Date.now() < end);
        assert.fail('Muse inventory did not settle: ' + JSON.stringify({ servers, skills }));
    } finally {
        muse.stdin.end();
        await exited;
        clearTimeout(timeout);
        lines.close();
    }
}
try {
    assert.ok(p.available, 'Muse Code must be on PATH');
    console.log(p.command('--version').trim());
    const plugin = join(p.home, owner);
    mkdirSync(join(plugin, '.muse-plugin'), { recursive: true });
    writeFileSync(join(plugin, '.muse-plugin/plugin.json'), JSON.stringify({
        schemaVersion: 1, name: owner, version: '1.0.0', description: 'Local skill publisher',
        compat: { source: 'native', manifestDir: '.muse-plugin' }, capabilities: { mcpServers: [publisher(plugin)] }
    }));
    for (const family of ['events','skills']) execFileSync(process.execPath,
        [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', 'muse', family],
        { cwd: p.home, env: p.env });
    p.command('plugins', 'install', plugin);
    p.command('plugins', 'approve', owner);
    await inspect(false);
    assert.doesNotMatch(readFileSync(join(p.own, 'requests'), 'utf8'), /resources\/read/);
    const { installed } = p.command('plugins', 'install', join(adapter, 'plugin'));
    const marketplace = JSON.parse(readFileSync(join(repo, 'muse-marketplace.json'), 'utf8'));
    assert.equal(installed.package_sha256, marketplace.plugins.find(x => x.name === 'mcp-skill-reference').integrity.digest);
    p.command('plugins', 'approve', 'mcp-skill-reference');
    await inspect(true);
} finally { p.close(); }

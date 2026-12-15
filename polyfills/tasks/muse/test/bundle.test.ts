import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Helper, waitFor } from '../../../events/codex/test/harness.ts';
import { adapter, copies, manifest, publisherFile, toolNames } from './copy-fixture.ts';

const catalog = async (h: Helper) => (await h.request('tools/list')).result.tools;
const sources = async (h: Helper) => (await catalog(h)).find(t => t.name === 'run_task')?.inputSchema.properties.source.enum ?? [];
const call = (h: Helper, tool: string, args: object) => h.request('tools/call', { name: tool, arguments: args }).then(r => r.result);
const value = (r) => { assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };

test('shipped manifest pins the owner-scoped server, hook, release marker and licences', () => {
    assert.equal(manifest.extension, 'tasks');
    assert.equal(manifest.host, 'muse');
    assert.equal(manifest.folder, 'lib/tasks');
    const full = JSON.parse(readFileSync(join(adapter, 'plugin/.muse-plugin/plugin.json'), 'utf8'));
    assert.equal(manifest.version, full.version);
    assert.deepEqual(JSON.parse(readFileSync(join(adapter, 'bundle/version.json'), 'utf8')), { name: 'mcp-tasks-muse', version: full.version });
    assert.deepEqual(manifest.files.map(f => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'tasks-bundle.mjs', 'tasks-prompt.mjs', 'version.json']);
    for (const f of manifest.files) assert.equal(createHash('sha256').update(readFileSync(join(adapter, f.from))).digest('hex'), f.sha256);
    const [server, hook] = manifest.entry.json.flatMap(edit => edit.append);
    assert.deepEqual([server.id, hook.id, hook.event], ['tasks-copy', 'tasks-copy-prompt', 'UserPromptSubmit']);
    assert.deepEqual(server.command, ['node', '{folder}/tasks-bundle.mjs', '--tasks=' + full.version]);
    assert.deepEqual(hook.command, ['node', '--disable-warning=ExperimentalWarning', '{folder}/tasks-prompt.mjs', '--tasks=' + full.version, '--prompt']);
});

test('automatic copy beside Events lists only its own server and dispatches starts through run_task', async t => {
    const { p, install, start } = copies(t);
    await install('alpha');
    await install('plain', { tasks: false });
    writeFileSync(join(p.data('alpha'), 'sources.json'), JSON.stringify({ sources: { outsider: 'http://127.0.0.1:1/private' }, tools: { outsider: ['echo'] } }));
    const h = start('alpha');
    const tools = await catalog(h);
    assert.deepEqual(tools.map(t => t.name), toolNames);
    assert.notEqual(tools.find(t => t.name === 'run_task').annotations?.readOnlyHint, true);
    assert.deepEqual(await sources(h), ['feed']);
    for (const source of ['personal', 'outsider', 'plain/feed', 'events-copy', 'tasks-copy'])
        assert.equal((await call(h, 'run_task', { source, tool: 'echo', arguments: {} })).isError, true);
    assert.ok(!existsSync(join(p.data('alpha'), 'requests')));
    const listed = value(await call(h, 'list_task_tools', { source: 'feed' }));
    assert.ok(listed.some(t => t.name === 'long' && t.inputSchema.type === 'object'));
    const args = { source: 'feed', arguments: { text: 'orchard' } };
    assert.equal((await call(h, 'run_task', { ...args, tool: 'unlisted' })).isError, true);
    const echo = value(await call(h, 'run_task', { ...args, tool: 'echo' }));
    assert.equal(echo.result.content[0].text, 'echo: orchard');
    const job = value(await call(h, 'run_task', { ...args, tool: 'long' }));
    assert.equal(value(await call(h, 'check_task', { handle: job.handle })).status, 'working');
    assert.ok(value(await call(h, 'cancel_task', { handle: job.handle })).cancellationRequested);
    await delay(300);
    assert.equal(value(await call(h, 'check_task', { handle: job.handle })).status, 'cancelled');
    const log = () => readFileSync(join(p.data('alpha'), 'requests'), 'utf8').trim().split('\n').map(s => JSON.parse(s));
    assert.deepEqual(log().filter(q => q.method === 'tools/call').map(q => q.params.name), ['echo', 'long']);
    assert.ok(log().filter(q => q.method === 'tools/call').every(q => q.params._meta['io.modelcontextprotocol/clientInfo'].name === 'alpha-tasks'));
    p.approvals['plugin:alpha:mcp_server:feed'] = { enabled: false };
    p.save();
    assert.deepEqual(await sources(h), []);
    const before = log().length;
    assert.equal((await call(h, 'run_task', { ...args, tool: 'echo' })).isError, true);
    assert.equal((await call(h, 'check_task', { handle: job.handle })).isError, true);
    assert.equal(log().length, before);
    assert.ok(!existsSync(join(p.data('plain'), 'requests')));
    p.approvals['plugin:alpha:mcp_server:feed'] = { enabled: true, trusted_definition_hash: p.rows.get('alpha').record.package_sha256 };
    p.save();
    const events = await p.start('alpha');
    assert.deepEqual(events.find(t => t.name === 'prepare_watch').inputSchema.properties.source.enum, ['plugin:alpha:feed', 'plugin:plain:feed']);
    assert.ok(existsSync(join(p.claimsDir, '../tasks-claims')));
    assert.ok(existsSync(p.claimsDir));
});

test('a bundled task buffers a pushed completion until the owner asks for it', async t => {
    const { p, install, start } = copies(t);
    await install('alpha');
    const file = join(p.rows.get('alpha').record.cache_path, 'feed.mjs');
    writeFileSync(file, "process.env.FIXTURE_STREAM = 'repeat'; process.env.FIXTURE_POLL_MS = '30000';\n" + readFileSync(file, 'utf8'));
    const h = start('alpha');
    const job = value(await call(h, 'run_task', { source: 'feed', tool: 'slow', arguments: { text: 'orchard' } }));
    const log = () => readFileSync(join(p.data('alpha'), 'requests'), 'utf8').trim().split('\n').map(s => JSON.parse(s).method);
    await waitFor(() => log().includes('notifications/cancelled'), 5000, 'the completed task to release its subscription');
    const result = value(await call(h, 'check_task', { handle: job.handle }));
    assert.equal(result.status, 'completed');
    assert.equal(result.result.content[0].text, 'done: orchard');
    assert.ok(!log().includes('tasks/get'));
});

test('ask uses the Muse terminal, remembers both answers and leaves Events independent', async t => {
    const { p, install, listed, say } = copies(t);
    await install('alpha', { settings: { ask: true } });
    assert.deepEqual(await listed('alpha'), []);
    assert.equal(say('alpha', 'hello'), '');
    p.terminal(true);
    assert.match(say('alpha', 'hello').systemMessage, /skip tasks for alpha/);
    assert.equal(say('alpha', 'hello again'), '');
    assert.match(say('alpha', 'skip tasks for alpha').reason, /Tasks for alpha is off/);
    assert.deepEqual(await listed('alpha'), []);
    assert.ok((await p.start('alpha')).some(t => t.name === 'prepare_watch'));
    assert.match(say('alpha', 'turn on tasks for alpha').reason, /Tasks for alpha is on/);
    assert.deepEqual(await listed('alpha'), toolNames);
    const saved = join(p.data('alpha'), 'mcp-task-monitor/bundle-choice');
    assert.equal(readFileSync(saved, 'utf8'), 'on');
    p.terminal(false);
    assert.deepEqual(await listed('alpha'), []);
    p.terminal(true);
    say('alpha', 'turn off tasks for alpha');
    writeFileSync(join(p.env('alpha').MUSE_PLUGIN_ROOT, 'nested/tasks/bundle.json'), '{}');
    assert.deepEqual(await listed('alpha'), []);
    assert.equal(readFileSync(saved, 'utf8'), 'off');
});

test('settings, native approvals and the full Tasks plugin gate the copy', async t => {
    const { p, install, listed } = copies(t);
    await install('alpha');
    const global = p.data('mcp-task-monitor'), local = join(p.data('alpha'), 'mcp-task-monitor');
    mkdirSync(global, { recursive: true });
    mkdirSync(local, { recursive: true });
    for (const folder of [global, local]) {
        writeFileSync(join(folder, 'settings.json'), '{"MCP_TASKS_OFF":"1"}');
        assert.deepEqual(await listed('alpha'), []);
        writeFileSync(join(folder, 'settings.json'), '{}');
    }
    assert.deepEqual(await listed('alpha', { MCP_TASKS_OFF: '1' }), []);
    for (const key of ['plugin:alpha:mcp_server:tasks-copy', 'plugin:alpha:hook:tasks-copy-prompt']) {
        const approved = p.approvals[key];
        p.approvals[key] = { enabled: false };
        p.save();
        assert.deepEqual(await listed('alpha'), []);
        p.approvals[key] = approved;
        p.save();
    }
    assert.deepEqual(await listed('alpha'), toolNames);
    await install('mcp-task-monitor', { tasks: false });
    assert.deepEqual(await listed('alpha'), []);
    assert.ok((await p.start('alpha')).some(t => t.name === 'list_event_types'));
    p.rows.get('mcp-task-monitor').record.enabled = false;
    p.save();
    assert.deepEqual(await listed('alpha'), toolNames);
});

test('newer and then first plugin wins, separate and declined owners stay out', async t => {
    const { p, install, start, listed, say } = copies(t);
    await install('aaa', { version: '0.1.3' });
    await install('charlie');
    await install('bravo');
    await install('solo', { settings: { combine: false } });
    await install('off');
    p.terminal(true);
    say('off', 'turn off tasks for off');
    const leader = start('bravo');
    assert.deepEqual((await sources(leader)).sort(), ['aaa/feed', 'bravo/feed', 'charlie/feed']);
    for (const id of ['aaa', 'charlie', 'off']) assert.deepEqual(await listed(id), []);
    const separate = start('solo');
    assert.deepEqual(await sources(separate), ['feed']);
    const solo = value(await call(separate, 'run_task', { source: 'feed', tool: 'long', arguments: {} }));
    assert.equal((await call(leader, 'check_task', { handle: solo.handle })).isError, true);
    const db = join(p.data('solo'), 'mcp-task-monitor/handles/tasks.sqlite');
    assert.equal(statSync(db).mode & 0o777, 0o600);
    say('charlie', 'turn off tasks for charlie');
    assert.deepEqual((await sources(leader)).sort(), ['aaa/feed', 'bravo/feed']);
    assert.equal((await call(leader, 'list_task_tools', { source: 'charlie/feed' })).isError, true);
});

test('a newer copy checks and cancels an existing publisher task in its original session', async t => {
    const { p, install, start } = copies(t);
    const port = join(p.env('alpha').HOME, 'port'), log = port + '.requests';
    const publisher = spawn(process.execPath, [publisherFile, '--http', port], { env: { ...p.env('alpha'), FIXTURE_LOG: log }, stdio: 'ignore' });
    const exited = once(publisher, 'close');
    t.after(async () => { publisher.kill(); await exited; });
    await waitFor(() => existsSync(port), 5000, 'loopback Tasks publisher');
    const url = 'http://127.0.0.1:' + readFileSync(port, 'utf8').trim() + '/mcp';
    await install('garden', { version: '0.1.3', url });
    const old = start('garden');
    const job = value(await call(old, 'run_task', { source: 'feed', tool: 'long', arguments: {} }));
    await old.stop();
    await install('newer');
    const otherSession = start('newer', { MUSE_SESSION_ID: randomUUID() });
    assert.equal((await call(otherSession, 'check_task', { handle: job.handle })).isError, true);
    await otherSession.stop();
    const next = start('newer');
    const restored = value(await call(next, 'check_task', { handle: job.handle }));
    assert.deepEqual([restored.handle, restored.source, restored.status], [job.handle, 'garden/feed', 'working']);
    assert.ok(value(await call(next, 'cancel_task', { handle: job.handle })).cancellationRequested);
    await delay(300);
    assert.equal(value(await call(next, 'check_task', { handle: job.handle })).status, 'cancelled');
    const requests = readFileSync(log, 'utf8').trim().split('\n').map(s => JSON.parse(s));
    const methods = requests.map(q => q.method);
    for (const q of requests.filter(q => q.method === 'tools/call' || q.method.startsWith('tasks/'))) {
        assert.equal(q.params._meta['io.modelcontextprotocol/clientInfo'].name, 'garden-tasks');
    }
    assert.equal(methods.filter(m => m === 'tools/call').length, 1);
    assert.equal(methods.filter(m => m === 'tasks/cancel').length, 1);
    assert.equal(statSync(join(p.claimsDir, '../bundled-tasks/tasks.sqlite')).mode & 0o777, 0o600);
});

test('the task tool listing explains when Muse cannot inspect another participating plugin', async t => {
    const { p, install, start } = copies(t);
    for (const owner of ['alpha', 'beta']) await install(owner);
    p.hide('alpha', ['beta']);
    const result = await call(start('alpha'), 'list_task_tools', { source: 'beta/feed' });
    assert.match(result.content[0].text, /muse plugins inspect beta --json/);
});

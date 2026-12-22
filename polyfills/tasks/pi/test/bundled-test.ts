import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { owner, runtime, setEnv, setup } from '../../../events/pi/test/bundle-fixture.ts';
import { waitFor } from '../../../events/pi/test/pi-rpc.ts';
import { registerTasks } from '../src/bundled.ts';
import mcpTasks from '../src/index.ts';

const { joinBundle } = await import(new URL('../../../events/pi/extension/dist/bundled.js', import.meta.url).href) as {
    joinBundle(pi: ExtensionAPI, entry: string, version: string): void;
};
const adapter = fileURLToPath(new URL('..', import.meta.url));
const fixture = fileURLToPath(new URL('../../codex/test/fixture-tasks-server.mjs', import.meta.url));
const locals = ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task'];
type Host = ReturnType<typeof runtime>;

function plugin(root: string, name: string, version = '1.0.0', settings?: object) {
    const events = owner(root, name), pkg = join(root, name);
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
    manifest.pi.extensions.push('./vendor/tasks/bundled.js');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify(manifest));
    const tasks = join(pkg, 'vendor/tasks/bundled.js');
    mkdirSync(dirname(tasks), { recursive: true });
    writeFileSync(tasks, '');
    writeFileSync(join(dirname(tasks), 'version.json'), JSON.stringify({ name: 'mcp-tasks-pi', version }));
    if (settings) writeFileSync(join(dirname(tasks), 'bundle.json'), JSON.stringify(settings));
    return { tasks, events, server: join(pkg, 'server.js') };
}

const row = (name: string, extensionPath: string, config: object = { command: 'unused', enabled: false }) => ({ name, extensionPath, config });
const visible = (r: Host, label: string) => r.registrations.get(label)!.filter(t => t.exposure !== 'hidden').map(t => t.name).sort();
function tool(r: Host, group: string, local: string) {
    const t = r.registrations.get(group)!.find(t => t.name.endsWith('_' + local) && t.exposure !== 'hidden');
    assert.ok(t, group + ' serves ' + local);
    return (args = {}, ctx = r.ctx) => t.execute('test', args, undefined, undefined, ctx);
}

test('the vendored entry, marker and Apache license match the build and manifest', t => {
    const root = setup(t);
    const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
    assert.deepEqual(JSON.parse(readFileSync(join(adapter, 'bundle/version.json'), 'utf8')), { name: 'mcp-tasks-pi', version: manifest.version });
    assert.equal(manifest.version, JSON.parse(readFileSync(join(adapter, 'package.json'), 'utf8')).version);
    assert.deepEqual(manifest.files.map((f: { to: string }) => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'bundled.js', 'version.json']);
    assert.deepEqual(readFileSync(join(adapter, 'bundle/LICENSE')), readFileSync(join(adapter, '../../../LICENSE')));
    execFileSync(process.execPath, [join(adapter, 'build.mjs'), root], { stdio: 'pipe' });
    assert.ok(readFileSync(join(root, 'bundled.js')).equals(readFileSync(join(adapter, 'bundle/bundled.js'))));
});

test('Tasks and Events serve the same owner, excluding personal, shadowed, foreign and copy registrations', async t => {
    const root = setup(t), r = runtime(root);
    const acme = plugin(root, 'acme'), other = plugin(root, 'other');
    writeFileSync(join(root, 'mcp.json'), JSON.stringify({ mcpServers: { shadowed: { command: 'unused' }, personal: { command: 'unused' } } }));
    const rows = [row('jobs', acme.server), row('shadowed', acme.server), row('foreign', other.server),
        row('taskcopy', acme.tasks), row('eventcopy', acme.events)];
    for (const family of ['tasks', 'events']) r.seen.set(family, rows);
    registerTasks(r.api('tasks'), acme.tasks);
    joinBundle(r.api('events'), acme.events, '1.0.0');
    await r.start();
    try {
        assert.deepEqual(r.questions, []);
        assert.deepEqual(visible(r, 'tasks'), locals.map(n => 'tasks_acme_' + n));
        assert.equal(visible(r, 'events').length, 6);
        for (const [group, name] of [['tasks', 'list_task_servers'], ['events', 'list_event_types']]) {
            const answer = await tool(r, group, name)();
            assert.match(answer.content[0].text, /jobs/);
            assert.doesNotMatch(answer.content[0].text, /personal|shadowed|foreign|taskcopy|eventcopy/);
        }
        assert.deepEqual(await r.fire('input', { source: 'rpc', text: 'tasks preference acme' }), { action: 'handled' });
        assert.equal(existsSync(join(root, 'mcp-tasks-pi-choices')), true);
        assert.equal(existsSync(join(root, 'mcp-events-choices')), false);
    } finally { await r.stop(); }
});

for (const [alphaVersion, leader] of [['2.0.0', 'alpha'], ['1.9.0', 'beta']]) {
    test('the elected copy is ' + leader + ' with alpha at ' + alphaVersion + ', and solo has its own inventory', async t => {
        const root = setup(t), r = runtime(root);
        const entries = { beta: plugin(root, 'beta', '2.0.0'), solo: plugin(root, 'solo', '3.0.0', { combine: false }), alpha: plugin(root, 'alpha', alphaVersion) };
        for (const [name, entry] of Object.entries(entries)) {
            registerTasks(r.api(name), entry.tasks);
            r.seen.set(name, [row(name + '_jobs', entry.server)]);
        }
        await r.start();
        try {
            assert.deepEqual(visible(r, leader), locals.map(n => 'tasks_' + leader + '_' + n));
            assert.deepEqual(visible(r, leader === 'alpha' ? 'beta' : 'alpha'), []);
            assert.deepEqual(visible(r, 'solo'), locals.map(n => 'tasks_solo_' + n));
            const rows = Object.entries(entries).flatMap(([name, entry]) => [row(name + '_jobs', entry.server), row('shared', entry.server)]);
            await r.fire('mcp_servers_change', { servers: rows });
            const catalog = (await tool(r, leader, 'list_task_servers')()).content[0].text;
            for (const name of ['alpha_jobs', 'beta_jobs', 'alpha/shared', 'beta/shared']) assert.ok(catalog.includes(name), catalog);
            assert.doesNotMatch(catalog, /solo/);
            const solo = (await tool(r, 'solo', 'list_task_servers')()).content[0].text;
            assert.match(solo, /solo_jobs/);
            assert.doesNotMatch(solo, /alpha|beta/);
            const bases = readdirSync(join(root, 'mcp-tasks-pi/bundled'));
            assert.equal(bases.length, 2);
            assert.ok(bases.includes('combined'));
            assert.ok(bases.some(n => /^[a-f0-9]{64}$/.test(n)));
        } finally { await r.stop(); }
    });
}

for (const [answer, enabled] of [['Turn on', true], ['Not now', false]] as const) {
    test('the native Tasks question remembers ' + answer + ' when the package later starts automatically', async t => {
        const root = setup(t), acme = plugin(root, 'acme', '1.0.0', { ask: true });
        for (const stage of ['unattended', 'ask', 'restart']) {
            const r = runtime(root, stage !== 'unattended', answer);
            if (stage === 'restart') writeFileSync(join(dirname(acme.tasks), 'bundle.json'), '{"ask":false}');
            registerTasks(r.api('acme'), acme.tasks);
            await r.start();
            try {
                assert.equal(visible(r, 'acme').length, stage !== 'unattended' && enabled ? 7 : 0);
                assert.equal(r.questions.length, stage === 'ask' ? 1 : 0);
                if (stage === 'ask') {
                    assert.match(r.questions[0]!.title, /Turn on Tasks for acme/);
                    assert.deepEqual(r.questions[0]!.options, ['Not now', 'Turn on']);
                }
            } finally { await r.stop(); }
        }
    });
}

test('a tool from the installed full Tasks package suppresses the copy before it asks', async t => {
    const root = setup(t), r = runtime(root), acme = plugin(root, 'acme', '1.0.0', { ask: true });
    const api = r.api('tasks');
    const tools = [{ name: 'start_task', sourceInfo: { path: join(adapter, 'extension/dist/index.js') } }];
    t.mock.method(api, 'getAllTools', () => tools as ReturnType<ExtensionAPI['getAllTools']>);
    registerTasks(api, acme.tasks);
    await r.start();
    try {
        assert.deepEqual(visible(r, 'tasks'), []);
        assert.deepEqual(r.questions, []);
        assert.equal(existsSync(join(root, 'mcp-tasks-pi')), false);
    } finally { await r.stop(); }
});

test('the Tasks global off switch suppresses only Tasks', async t => {
    const root = setup(t), r = runtime(root), acme = plugin(root, 'acme', '1.0.0', { ask: true });
    setEnv(t, 'MCP_TASKS_OFF', '1');
    registerTasks(r.api('tasks'), acme.tasks);
    joinBundle(r.api('events'), acme.events, '1.0.0');
    await r.start();
    try {
        assert.deepEqual(r.questions, []);
        assert.deepEqual(visible(r, 'tasks'), []);
        assert.equal(visible(r, 'events').length, 6);
        assert.equal(existsSync(join(root, 'mcp-tasks-pi')), false);
    } finally { await r.stop(); }
});

for (const [form, delivered] of [['full', true], ['full', false], ['bundled', true], ['bundled', false]] as const) test('a wake queued behind a long Pi turn, which Pi ' +
    (delivered ? 'delivers, is not repeated' : 'drops, is sent again on the next turn') + ' by the ' + form + ' polyfill', async t => {
    // Pi queues the wake until its run ends. The acknowledgement wait is shortened so the run outlasts it.
    const timeout = globalThis.setTimeout, interval = globalThis.setInterval;
    const shorter = (ms?: number) => ms === 30_000 ? 50 : ms;
    t.mock.method(globalThis, 'setTimeout', ((fn: () => void, ms?: number) => timeout(fn, shorter(ms))) as typeof setTimeout);
    t.mock.method(globalThis, 'setInterval', ((fn: () => void, ms?: number) => interval(fn, shorter(ms))) as typeof setInterval);
    const root = setup(t), r = runtime(root), acme = plugin(root, 'acme'), api = r.api('acme');
    setEnv(t, 'MCP_TASKS_STATE', join(root, 'mcp-tasks'));
    const cfg = { command: process.execPath, args: [fixture], env: { FIXTURE_LOG: join(root, 'requests.jsonl'), FIXTURE_TASK_MS: '100' } };
    r.seen.set('acme', [row('jobs', acme.server, cfg)]);
    const builtin = { name: 'mcp__jobs__slow', description: 'Run a job', parameters: { type: 'object' }, sourceInfo: { path: 'builtin:mcp' }, namespace: { aliases: ['jobs'] } };
    t.mock.method(api, 'getAllTools', () => [builtin] as unknown as ReturnType<ExtensionAPI['getAllTools']>);
    let idle = false;
    const ctx = Object.assign(r.ctx, { tools: [builtin], isIdle: () => idle });
    const queued: Parameters<ExtensionAPI['sendMessage']>[0][] = [];
    t.mock.method(api, 'sendMessage', (msg: Parameters<ExtensionAPI['sendMessage']>[0]) => { queued.push(msg); });
    if (form === 'full') mcpTasks(api); else registerTasks(api, acme.tasks);
    await r.start();
    try {
        r.ctx.ui.select = async () => 'Start it';
        await r.fire('input', { source: 'rpc', text: 'start the invoice' });
        const start = r.registrations.get('acme')!.find(tool => tool.name.endsWith('start_task'))!;
        const started = await start.execute('test', { server: 'jobs', tool: 'slow', arguments: { text: 'invoice' } }, undefined, undefined, ctx);
        assert.match(started.content[0].text, /Started task/);
        await waitFor(() => queued.length === 1, 10000, 'the queued wake');
        await new Promise(resolve => timeout(resolve, 300));
        if (delivered) await r.fire('message_end', { message: { ...queued[0], role: 'custom' } });
        idle = true;
        await new Promise(resolve => timeout(resolve, 300));
        await r.fire('input', { source: 'rpc', text: 'next' });
        await new Promise(resolve => timeout(resolve, 1500));
        assert.equal(queued.length, delivered ? 1 : 2);
    } finally { await r.stop(); }
});

for (const form of ['full', 'bundled']) test('a result Pi has shown needs no wake, and one whose call was stopped does, with the ' + form + ' polyfill', async t => {
    const root = setup(t), r = runtime(root), acme = plugin(root, 'acme'), api = r.api('acme');
    setEnv(t, 'MCP_TASKS_STATE', join(root, 'mcp-tasks'));
    const cfg = { command: process.execPath, args: [fixture], env: { FIXTURE_LOG: join(root, 'requests.jsonl'), FIXTURE_TASK_MS: '100', FIXTURE_POLL_MS: '100' } };
    r.seen.set('acme', [row('jobs', acme.server, cfg)]);
    const builtin = { name: 'mcp__jobs__slow', description: 'Run a job', parameters: { type: 'object' }, sourceInfo: { path: 'builtin:mcp' }, namespace: { aliases: ['jobs'] } };
    t.mock.method(api, 'getAllTools', () => [builtin] as unknown as ReturnType<ExtensionAPI['getAllTools']>);
    const ctx = Object.assign(r.ctx, { tools: [builtin], isIdle: () => true });
    const wakes: string[] = [];
    t.mock.method(api, 'sendMessage', (msg: Parameters<ExtensionAPI['sendMessage']>[0]) => { wakes.push(JSON.stringify(msg)); });
    if (form === 'full') mcpTasks(api); else registerTasks(api, acme.tasks);
    await r.start();
    try {
        r.ctx.ui.select = async () => 'Start it';
        await r.fire('input', { source: 'rpc', text: 'start two jobs' });
        const call = async (name: string, args: object, signal?: AbortSignal) =>
            (await r.registrations.get('acme')!.find(tool => tool.name.endsWith(name))!.execute('test', args, signal, undefined, ctx)).content.map((c: { text?: string }) => c.text).join('\n');
        const start = async () => /t-[0-9a-f]{6}/.exec(await call('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'invoice' } }))![0];
        const read = await start(), stopped = await start();
        for (const [task, signal] of [[read, undefined], [stopped, AbortSignal.abort()]] as const)
            await waitFor(async () => (await call('get_task_result', { task }, signal)).includes('done: invoice'), 5000, 'the result');
        await waitFor(() => wakes.length > 0, 5000, 'the wake about the stopped call');
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.match(wakes.join(), new RegExp(stopped));
        assert.doesNotMatch(wakes.join(), new RegExp(read));
    } finally { await r.stop(); }
});

test('a start needs approval, wakes name the tools, and a new leader preserves only the participating owners’ handles', async t => {
    const root = setup(t), r = runtime(root);
    const a = plugin(root, 'alpha'), b = plugin(root, 'beta', '2.0.0', { ask: true });
    const solo = plugin(root, 'solo', '1.0.0', { combine: false });
    registerTasks(r.api('solo'), solo.tasks);
    const log = join(root, 'requests.jsonl');
    const cfg = { command: process.execPath, args: [fixture], env: { FIXTURE_LOG: log, FIXTURE_TASK_MS: '100' } };
    const rows = [row('jobs', a.server, cfg)];
    const builtin = { name: 'mcp__jobs__slow', description: 'Run a job', parameters: { type: 'object' }, sourceInfo: { path: 'builtin:mcp' }, namespace: { aliases: ['jobs'] } };
    const ctx = Object.assign(r.ctx, { tools: [builtin] });
    const wakes: string[] = [];
    for (const [name, entry] of [['alpha', a.tasks], ['beta', b.tasks]]) {
        r.seen.set(name, rows);
        const api = r.api(name);
        t.mock.method(api, 'getAllTools', () => [builtin] as unknown as ReturnType<ExtensionAPI['getAllTools']>);
        t.mock.method(api, 'sendMessage', (msg: Parameters<ExtensionAPI['sendMessage']>[0]) => {
            assert.equal(msg.customType, 'tasks_' + name);
            wakes.push(String(msg.content));
            // An unacknowledged wake remains due for the successor.
            if (name === 'beta') void r.fire('message_end', { message: { ...msg, role: 'custom' } });
        });
        registerTasks(api, entry);
    }
    r.ctx.ui.select = async () => 'Not now';
    await r.start();
    try {
        const start = tool(r, 'alpha', 'start_task');
        const args = { server: 'jobs', tool: 'slow', arguments: { text: 'invoice' } };
        const requests = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(s => JSON.parse(s)).filter(s => s.method === 'tools/call');
        r.ctx.ui.select = async (title, choices) => {
            assert.match(title, /jobs[\s\S]*slow[\s\S]*invoice/);
            assert.deepEqual(choices, ['Decline', 'Start it']);
            return 'Decline';
        };
        assert.match((await start(args, ctx)).content[0].text, /chose not to start/);
        assert.deepEqual(requests(), []);
        r.ctx.ui.select = async () => {
            r.seen.set('alpha', []);
            return 'Start it';
        };
        assert.match((await start(args, ctx)).content[0].text, /configuration changed/);
        assert.deepEqual(requests(), []);
        r.seen.set('alpha', rows);
        r.ctx.ui.select = async () => 'Start it';
        await r.fire('input', { source: 'rpc', text: 'start the invoice' });
        const text = (await start(args, ctx)).content[0].text;
        assert.match(text, /tasks_alpha_get_task/);
        const id = text.match(/t-[0-9a-f]{6}/)![0];
        const result = tool(r, 'alpha', 'get_task');
        await waitFor(async () => (await result({ task: id })).content[0].text.includes('tasks_alpha_get_task_result'), 10000, 'completed task');
        assert.equal(requests().length, 1);

        r.ctx.ui.select = async () => 'Turn on';
        await r.fire('input', { source: 'rpc', text: 'tasks preference beta' });
        assert.deepEqual(visible(r, 'alpha'), []);
        assert.equal((await start(args, ctx)).isError, true);
        await waitFor(() => wakes.some(text => text.includes('tasks_beta_get_task_result')), 10000, 'wake under the successor');
        assert.match(wakes.at(-1)!, /beta-tasks/);
        assert.equal((await tool(r, 'solo', 'get_task_result')({ task: id })).isError, true);
        assert.match((await tool(r, 'beta', 'get_task_result')({ task: id })).content[1].text, /done: invoice/);
        r.ctx.ui.select = async () => 'Not now';
        await r.fire('input', { source: 'rpc', text: 'tasks preference alpha' });
        const replacement = [row('jobs', b.server, cfg)];
        r.seen.set('beta', replacement);
        await r.fire('mcp_servers_change', { servers: replacement });
        assert.doesNotMatch((await tool(r, 'beta', 'list_tasks')()).content[0].text, new RegExp(id));
        assert.equal((await tool(r, 'beta', 'get_task_result')({ task: id })).isError, true);
        r.seen.set('beta', rows);
        await r.fire('mcp_servers_change', { servers: rows });
        r.ctx.ui.select = async () => 'Turn on';
        await r.fire('input', { source: 'rpc', text: 'tasks preference alpha' });
        assert.match((await tool(r, 'beta', 'get_task_result')({ task: id })).content[1].text, /done: invoice/);
        assert.equal(requests().length, 1);
    } finally { await r.stop(); }
});

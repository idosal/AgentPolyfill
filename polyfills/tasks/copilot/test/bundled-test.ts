import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inventory } from '../../../events/copilot/src/bundle-kit/bundle.ts';
import { localLock } from '../../../events/copilot/src/bundle-kit/bundle-lock.ts';
import { ownerKey } from '../../../events/copilot/src/bundle-kit/choice.ts';
import { declaredServers } from '../../../events/copilot/src/bundle-kit/servers.ts';
import { eventsFamily } from '../../../events/copilot/src/events-family.ts';
import { Extension, newSession, ROOT, waitFor, world } from '../../../events/copilot/test/harness.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { bundledTools, serveTasks, type TasksSession } from '../src/bundle-service.ts';
import { tasks } from '../src/tasks-family.ts';
// @ts-expect-error This fixture also runs directly in Node.
import { plugin, read, write } from './bundle-fixture.mjs';

type Plugin = { name: string; rootPath: string; version: string; marketplace: string; enabled: boolean };
const toolNames = (prefix: string) => Object.keys(DEFAULT_TOOL_NAMES).map(name => prefix + name).sort();
const key = (name: string) => ownerKey(name, 'marketplace:local');

function setup(t: TestContext) {
    const w = world(), listing = join(w.dir, 'plugins.json');
    const alpha: Plugin = plugin(w.dir, 'alpha', ['events', 'tasks']);
    const beta: Plugin = plugin(w.dir, 'beta');
    const other: Plugin = plugin(w.dir, 'other', []);
    const configFile = join(alpha.rootPath, '.mcp.json');
    const config = read(configFile);
    copyFileSync(join(ROOT, '../claude-code/test/fixture-events-server.ts'), join(alpha.rootPath, 'alerts.ts'));
    config.mcpServers.alerts = { command: 'node', args: ['${PLUGIN_ROOT}/alerts.ts'], env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/upstream.jsonl' } };
    for (const family of ['events', 'tasks']) {
        config.mcpServers['alpha-' + family] = { command: 'node', args: ['${PLUGIN_ROOT}/lib/' + family + '/bundle.mjs', '--bundled'] };
    }
    write(configFile, config);
    write(listing, [alpha, beta, other]);
    const configured = [alpha, beta, other].flatMap(p => Object.keys(read(join(p.rootPath, '.mcp.json')).mcpServers).map(name => ({
        name, source: 'plugin', sourcePlugin: p.name, sourcePluginVersion: p.version, enabled: true
    })));
    const children: Extension[] = [];
    async function stop() { await Promise.all(children.splice(0).map(child => child.stop())); }
    t.after(stop);

    function launch(p: Plugin, id: string, family = tasks, extra: NodeJS.ProcessEnv = {}) {
        const env = w.env(id, { MCP_TASKS_FALLBACK: '1', FAKE_PROMPT_MODE: '1', FAKE_COPILOT_PLUGINS: listing,
            FAKE_COPILOT_CONFIGURED: JSON.stringify([...configured, { name: 'tickets', source: 'user', enabled: true }]), ...extra });
        const entry = join(p.rootPath, 'extensions', p.name + '-' + family.key);
        const service = new Extension(env, w.cwd, join(entry, 'extension.mjs'));
        const inspector = new Extension(env, w.cwd, join(entry + '-inventory', 'extension.mjs'));
        children.push(service, inspector);
        return { service, inspector };
    }

    function choice(p: Plugin, answer: string, family = tasks) {
        return execFileSync(process.execPath, [join(p.rootPath, family.names.copy, 'choice.mjs'), answer], {
            encoding: 'utf8', env: w.env('choice', { TEST_ROWS: listing,
                NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')) })
        });
    }
    function release(p: Plugin, version: string) {
        write(join(p.rootPath, 'lib/tasks/release.json'), { extension: tasks.marker, host: 'copilot', version });
    }
    return { w, alpha, beta, other, listing, configured, launch, stop, choice, release };
}

async function quiet(child: Extension) {
    await waitFor(() => child.child.exitCode !== null, 9000, 'copy to exit');
    assert.equal(child.child.exitCode, 0, child.stderr);
    assert.deepEqual(child.published, []);
}

test('stock mode, the enabled full Tasks plugin, and the Tasks off switch suppress both copy entries', async t => {
    const { w, alpha, launch, listing } = setup(t);
    const off = launch(alpha, newSession(), tasks, { MCP_TASKS_OFF: '1' });
    await quiet(off.service);
    await quiet(off.inspector);
    const stock = launch(alpha, newSession(), tasks, { MCP_TASKS_FALLBACK: undefined });
    for (const entry of [stock.service, stock.inspector]) {
        const joined = await entry.joined;
        assert.deepEqual(joined.tools, []);
        assert.deepEqual(joined.hooks, []);
    }
    await stock.service.stop();
    await stock.inspector.stop();
    assert.equal(existsSync(join(w.copilotHome, tasks.names.state)), false);
    write(listing, [alpha, { ...alpha, name: 'mcp-tasks' }]);
    const full = launch(alpha, newSession());
    await quiet(full.service);
    await quiet(full.inspector);
    write(listing, [alpha, { ...alpha, name: 'mcp-tasks', enabled: false }]);
    const active = launch(alpha, newSession());
    await waitFor(() => active.service.published.length);
    assert.deepEqual(active.service.published.map(t => t.name).sort(), toolNames('alpha_tasks_'));
});

test('optional setup asks once in the terminal, keeps both answers, and leaves an unattended copy off', async t => {
    const { w, alpha, launch, listing, choice, stop } = setup(t);
    write(listing, [alpha]);
    write(join(alpha.rootPath, 'lib/tasks/bundle.json'), { ask: true });
    const answer = join(w.copilotHome, tasks.names.choices, key('alpha'));
    const unattended = launch(alpha, newSession());
    await quiet(unattended.service);
    await quiet(unattended.inspector);
    assert.deepEqual(unattended.inspector.asked, []);
    assert.equal(existsSync(answer), false);
    const id = newSession(), dir = join(w.copilotHome, 'session-state', id);
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, 'inuse.' + process.pid + '.lock');
    writeFileSync(lock, String(process.pid));
    write(join(w.copilotHome, 'open-sessions-state.json'), { [id]: {
        schemaVersion: 1, openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString()
    } });
    for (const [ui, saved] of [['no', 'off'], ['yes', 'on']]) {
        const first = launch(alpha, id, tasks, { FAKE_UI: ui });
        await quiet(first.inspector);
        assert.deepEqual(first.inspector.asked[0]?.options, ['Not now', 'Turn on']);
        assert.match(first.inspector.asked[0]!.message, /^Turn on Tasks for alpha\?/);
        assert.equal(readFileSync(answer, 'utf8'), saved);
        assert.equal(first.inspector.reload, saved === 'on');
        await stop();
        const next = launch(alpha, id);
        await quiet(next.inspector);
        assert.deepEqual(next.inspector.asked, []);
        if (saved === 'off') await quiet(next.service);
        else await waitFor(() => next.service.published.length);
        await stop();
        assert.match(choice(alpha, 'reset'), /Tasks answer for alpha was reset/);
    }
});

test('a capability hint excludes only its publisher in a combined Copilot catalog', async t => {
    const { alpha, beta, launch } = setup(t);
    write(join(beta.rootPath, 'lib/tasks/bundle.json'), { skipServers: ['beta-queue'] });
    const id = newSession();
    launch(beta, id);
    const leader = launch(alpha, id);
    await waitFor(() => leader.service.published.length);
    const list = await leader.service.call('alpha_tasks_list_task_servers');
    assert.match(list.text, /alpha-queue: offers Tasks/);
    assert.doesNotMatch(list.text, /beta-queue/);
});

test('the default-on leader and Events coexist, exclude personal and unrelated servers, and respect a member switching off', async t => {
    const { w, alpha, beta, listing, launch, choice, release } = setup(t);
    release(beta, '0.1.0');
    const id = newSession();
    const follower = launch(beta, id);
    const leader = launch(alpha, id);
    const events = launch(alpha, id, eventsFamily);
    await waitFor(() => leader.service.published.length && events.service.published.length);
    const list = await leader.service.call('alpha_tasks_list_task_servers');
    assert.equal(list.isError, false);
    for (const p of [alpha, beta]) assert.match(list.text, new RegExp(p.name + '-queue: offers Tasks; tools: echo, slow'));
    const alerts = await events.service.call('alpha_events_list_event_types');
    assert.match(alerts.text, /alerts.*ticket.created/s);
    for (const answer of [alerts, list]) assert.doesNotMatch(answer.text, /other-queue|tickets:|alpha-events|alpha-tasks/);
    assert.deepEqual((await follower.service.joined).tools, []);
    assert.deepEqual(leader.inspector.asked, []);
    assert.deepEqual(leader.service.published.map(t => t.name).sort(), toolNames('alpha_tasks_'));
    assert.equal(leader.service.published.find(t => t.name === 'alpha_tasks_start_task')?.skipPermission, false);
    for (const family of [eventsFamily, tasks]) assert.ok(existsSync(join(w.copilotHome, family.names.claims)));
    assert.match(choice(beta, 'off'), /Tasks for beta is off/);
    assert.doesNotMatch((await leader.service.call('alpha_tasks_list_task_servers')).text, /beta-queue/);
    assert.match(choice(alpha, 'off'), /Tasks for alpha is off/);
    assert.equal((await leader.service.call('alpha_tasks_list_tasks')).isError, true);
    assert.match((await events.service.call('alpha_events_list_event_types')).text, /ticket.created/);
    assert.ok(!existsSync(join(w.copilotHome, eventsFamily.names.choices)));
    assert.equal(inventory(tasks, read(listing), w.copilotHome).filter(m => m.permitted).length, 0);
});

test('copies elect by version then name, and a noncombining copy has an owner-private store', async t => {
    const { w, alpha, beta, launch, stop, release } = setup(t);
    release(alpha, '1.2.0');
    release(beta, '1.10.0');
    const id = newSession();
    for (const p of [beta, alpha]) {
        if (p === alpha) release(alpha, '1.10.0');
        const other = launch(p === alpha ? beta : alpha, id);
        const leader = launch(p, id);
        await waitFor(() => leader.service.published.length);
        const list = await leader.service.call(p.name + '_tasks_list_task_servers');
        assert.match(list.text, /alpha-queue: offers Tasks/);
        assert.match(list.text, /beta-queue: offers Tasks/);
        assert.deepEqual((await other.service.joined).tools, []);
        await stop();
    }
    write(join(beta.rootPath, 'lib/tasks/bundle.json'), { combine: false });
    const a = launch(alpha, id), b = launch(beta, id);
    for (const [p, ext] of [[alpha, a], [beta, b]] as const) {
        await waitFor(() => ext.service.published.length);
        const list = await ext.service.call(p.name + '_tasks_list_task_servers');
        assert.match(list.text, new RegExp(p.name + '-queue: offers Tasks'));
        assert.doesNotMatch(list.text, new RegExp((p === alpha ? beta : alpha).name + '-queue'));
        const group = p === beta ? key(p.name) : 'combined';
        assert.ok(existsSync(join(w.copilotHome, tasks.names.state, group, 'threads', id, 'owner.pid')));
    }
    assert.equal(existsSync(join(w.copilotHome, 'mcp-tasks')), false);
});

test('unavailable shared claims keep each owner serving in a distinct store', { skip: process.platform === 'win32' }, async t => {
    const { w, alpha, beta, launch, stop } = setup(t);
    const claims = join(w.copilotHome, tasks.names.claims);
    mkdirSync(claims);
    chmodSync(claims, 0o755);
    const id = newSession();
    const state = join(w.copilotHome, tasks.names.state);
    // Both simultaneous BEGIN EXCLUSIVE attempts can return SQLITE_BUSY.
    const release = localLock(tasks, w.copilotHome, id, 'store/combined');
    assert.ok(release);
    const a = launch(alpha, id);
    const b = launch(beta, id, tasks, { NODE_OPTIONS: '--import=' + new URL('./approval-sdk.mjs', import.meta.url).href });
    try {
        for (const [p, ext] of [[alpha, a], [beta, b]] as const) {
            await waitFor(() => ext.service.published.length);
            const seen = await ext.service.call(p.name + '_tasks_list_task_servers');
            assert.match(seen.text, new RegExp(p.name + '-queue: offers Tasks'));
            assert.doesNotMatch(seen.text, new RegExp((p === alpha ? beta : alpha).name + '-queue'));
        }
    } finally { release(); }

    const pollers = readdirSync(state).map(group => join(state, group, 'threads', id, 'owner.v2'))
        .filter(dir => existsSync(dir)).map(dir => readdirSync(dir).map(token => token.split('-')[0]));
    assert.deepEqual(pollers.sort(), [[String(a.service.child.pid)], [String(b.service.child.pid)]].sort());

    const started = await b.service.call('beta_tasks_start_task', {
        server: 'beta-queue', tool: 'slow', arguments: { text: 'separate store' }
    });
    const handle = /Started task (t-[a-f0-9]{6})/.exec(started.text)?.[1];
    assert.ok(handle, started.text);
    const stores = () => {
        return readdirSync(state).filter(group => {
            const file = join(state, group, 'threads', id, 'tasks.json');
            return existsSync(file) && read(file).tasks.some((task: { id: string }) => task.id === handle);
        });
    };
    await waitFor(async () => (await b.service.call('beta_tasks_get_task_result', { task: handle })).text.includes('done: separate store'));
    assert.match((await a.service.call('alpha_tasks_get_task_result', { task: handle })).text, /no task by that id/);
    const split = stores();
    assert.equal(split.length, 1);
    assert.match(split[0]!, /^group-[a-f0-9]{64}$/);

    await stop();
    chmodSync(claims, 0o700);
    const successor = launch(alpha, id);
    await waitFor(() => successor.service.published.length);
    assert.match((await successor.service.call('alpha_tasks_get_task_result', { task: handle })).text, /done: separate store/);
    assert.deepEqual(stores(), ['combined']);
});

test('a handle and wake from an approved start survive leadership changes, and a withdrawal during approval sends nothing', async t => {
    const { w, alpha, beta, listing, configured, launch, release, stop, choice } = setup(t);
    const sessionId = newSession(), questions: string[] = [], wakes: string[] = [];
    let revoke = false;
    const session: TasksSession = {
        sessionId, on: () => () => {}, capabilities: { ui: { elicitation: true } },
        rpc: { plugins: { list: async () => ({ plugins: read(listing) }) }, mcp: { listConfigured: async () => ({ servers: configured }) } },
        send: async message => { assert.equal(message.source, 'automation-alpha_tasks'); wakes.push(message.prompt); return newSession(); },
        ui: { elicitation: async ({ message, requestedSchema }) => {
            questions.push(message);
            const choices = (requestedSchema.properties as { decision: { enum: string[] } }).decision.enum;
            if (revoke && choices.at(-1) === 'Start it') choice(beta, 'off');
            return { action: 'accept', content: { decision: choices.at(-1) } };
        } }
    };
    const members = () => inventory(tasks, read(listing), w.copilotHome);
    const owners = members().map(member => ({
        ...member, stateFolder: join(w.copilotHome, tasks.names.state, member.key),
        allowed: async () => members().some(m => m.key === member.key && m.permitted),
        declaredServers: () => declaredServers(tasks.label, tasks.full, session.rpc, member.plugin, w.copilotHome, process.env)
    }));
    let close!: () => Promise<void>;
    const dispatch = await serveTasks({ home: w.copilotHome, session, leader: alpha.name, owners, onStop: fn => { close = fn; } });
    t.after(async () => { if (close) await close(); });
    const defs = bundledTools('alpha', ['alpha', 'beta'], dispatch);
    const start = defs.find(t => t.name === 'alpha_tasks_start_task')!;
    const args = { server: 'beta-queue', tool: 'slow', arguments: { text: 'handle takeover' } };
    for (const invocation of [{ sessionId: newSession() }, { sessionId, agentId: 'subagent' }]) {
        assert.match(JSON.stringify(await start.handler(args, invocation)), /joined Copilot session/);
    }
    assert.deepEqual(questions, []);
    const receipt = await start.handler(args, { sessionId });
    const handle = /Started task (t-[a-f0-9]{6})/.exec(JSON.stringify(receipt))?.[1];
    assert.ok(handle, JSON.stringify(receipt));
    await waitFor(() => wakes.length);
    assert.match(wakes[0]!, /alpha_tasks_get_task_result/);
    assert.doesNotMatch(wakes[0]!, /handle takeover/);
    assert.match(questions.join('\n'), /handle takeover/);
    const [shownTask, stoppedTask] = await Promise.all([undefined, AbortSignal.abort()].map(async signal => {
        const task = /Started task (t-[a-f0-9]{6})/.exec(JSON.stringify(await start.handler(args, { sessionId })))![1]!;
        const result = defs.find(t => t.name === 'alpha_tasks_get_task_result')!;
        await waitFor(async () => JSON.stringify(await result.handler({ task }, { sessionId, signal })).includes('done: handle takeover'));
        return task;
    }));
    await waitFor(() => wakes.some(text => text.includes(stoppedTask!)));
    assert.ok(!wakes.some(text => text.includes(shownTask!)));
    revoke = true;
    const withdrawn = await start.handler(args, { sessionId });
    assert.match(JSON.stringify(withdrawn), /access changed|not started|cancelled/);
    const sent = readFileSync(join(beta.rootPath, 'requests.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(sent.filter(r => r.method === 'tools/call').length, 3);
    assert.doesNotMatch(JSON.stringify(await defs.find(t => t.name === 'alpha_tasks_list_tasks')!.handler({}, { sessionId })), new RegExp(handle));
    await close();
    close = async () => {};
    choice(beta, 'on');
    release(beta, '1.1.0');
    const successor = launch(beta, sessionId);
    await waitFor(() => successor.service.published.length);
    const found = await successor.service.call('beta_tasks_get_task_result', { task: handle });
    assert.match(found.text, /done: handle takeover/);
    await stop();
    const otherSession = launch(beta, newSession());
    await waitFor(() => otherSession.service.published.length);
    assert.match((await otherSession.service.call('beta_tasks_get_task_result', { task: handle })).text, /no task by that id/);
});

test('a tool the server redefines after it was listed is read again and can start', async t => {
    const { alpha, launch, listing } = setup(t);
    write(listing, [alpha]);
    const file = join(alpha.rootPath, '.mcp.json'), config = read(file);
    // The fixture gives every tool another description from its second listing on.
    config.mcpServers['alpha-queue'].env.FIXTURE_CATALOG = 'replace';
    write(file, config);
    const { service } = launch(alpha, newSession(), tasks, { NODE_OPTIONS: '--import=' + new URL('./approval-sdk.mjs', import.meta.url).href });
    await waitFor(() => service.published.length);
    assert.match((await service.call('alpha_tasks_list_task_servers')).text, /alpha-queue: offers Tasks/);
    const started = await service.call('alpha_tasks_start_task', { server: 'alpha-queue', tool: 'slow', arguments: { text: 'new definition' } });
    assert.match(started.text, /Started task t-[a-f0-9]{6}/);
});

test('owner and family tool namespaces are distinct and bounded', () => {
    const owners = ['mcp', 'weather.maps', 'weather-maps', 'weather_maps', 'x'.repeat(40), 'x'.repeat(90)];
    const names = owners.flatMap(owner => bundledTools(owner, [owner], async () => '').map(t => t.name));
    assert.equal(new Set(names).size, 7 * owners.length);
    for (const name of names) {
        assert.match(name, /^[a-z0-9_-]{1,64}$/);
        assert.ok(!name.includes('_events_') && !Object.hasOwn(DEFAULT_TOOL_NAMES, name));
    }
    assert.equal(tasks.marker, 'mcp-tasks-copilot');
    for (const folder of Object.values(tasks.names)) assert.ok(!Object.values(eventsFamily.names).includes(folder));
});

test('the Tasks server list explains an unavailable Copilot server inventory', async t => {
    const r = setup(t);
    write(r.listing, [r.alpha]);
    r.choice(r.alpha, 'on');
    const { service } = r.launch(r.alpha, newSession(), tasks, { FAKE_COPILOT_CONFIGURED: 'error' });
    await waitFor(() => service.published.length);
    const result = await service.call('alpha_tasks_list_task_servers');
    assert.match(result.text, /mcp\.listConfigured.*open \/mcp/);
    assert.equal(service.stderr.split('mcp.listConfigured').length - 1, 1);
});

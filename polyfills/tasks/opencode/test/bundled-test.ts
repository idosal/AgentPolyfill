import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, type TestContext } from 'node:test';
import { waitFor } from '../../../../tools/opencode/harness.ts';
import { host } from '../../../events/opencode/test/bundle-host.ts';
import type { Plugin, Terminal } from '../../../events/opencode/src/bundle-kit/index.ts';
import type { McpServerConfig } from '../../../events/opencode/src/opencode.ts';
import { catalog, type Member } from '../src/bundle-catalog.ts';
import full from '../src/server.ts';
import { dialogId, hash, install, jobs, namespace, repo, toolNames } from './copy-fixture.ts';

const sessionID = 'ses_fixture00001';
const ids = (owner: string) => toolNames.map(name => namespace(owner) + '_' + name);
type Ticket = { sessionID: string; ticket: string };
type Reply = Ticket & { proof: string; action: string; value?: string };
type Dialog = {
    question(ticket: Ticket): Promise<{ title?: string; message?: string; proof?: string; input?: boolean }>;
    reply(reply: Reply): Promise<unknown>;
};

function fixture(t: TestContext) {
    const w = host(t);
    const data = join(w.dir, 'data');
    const log = join(w.dir, 'upstream.jsonl');
    writeFileSync(log, '');
    const old = { XDG_DATA_HOME: process.env.XDG_DATA_HOME, MCP_TASKS_OFF: process.env.MCP_TASKS_OFF };
    process.env.XDG_DATA_HOME = data;
    delete process.env.MCP_TASKS_OFF;
    t.after(() => {
        for (const [key, value] of Object.entries(old)) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    });
    // Node resolves the modules supplied by OpenCode from the pinned host SDK.
    symlinkSync(join(repo, 'polyfills/tasks/opencode/node_modules'), join(w.dir, 'node_modules'), 'junction');
    const dialogs = new Map<string, Dialog>();
    const events = new Map<string, (q: Ticket) => Promise<void>>();
    const choice = (owner: string) => join(data, 'opencode/mcp-tasks/bundled/choices', hash(owner), 'answer');
    const save = (owner: string, on: boolean) => {
        mkdirSync(dirname(choice(owner)), { recursive: true });
        writeFileSync(choice(owner), on ? 'on\n' : 'off\n');
    };
    async function load(owner: string, options: {
        version?: string; marker?: string; families?: string[]; settings?: object; options?: object; servers?: Record<string, McpServerConfig>
    } = {}) {
        const servers = options.servers ?? { [owner]: jobs(log) };
        const source = `export default { id: ${JSON.stringify(owner)}, async setup(ctx) {
            const r = await ctx.mcp.transform(e => {
                for (const [key, value] of Object.entries(${JSON.stringify(servers)})) e.set(key, value);
            }); return () => r.dispose();
        } }`;
        const root = install(w.dir, owner, source, options.families ?? ['tasks']);
        const copy = join(root, 'vendor/tasks');
        if (options.version || options.marker) writeFileSync(join(copy, 'version.json'), JSON.stringify({
            version: options.version ?? '1.0.0', name: options.marker ?? 'mcp-tasks-opencode'
        }));
        if (options.settings) writeFileSync(join(copy, 'bundle.json'), JSON.stringify(options.settings));
        const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
        assert.deepEqual(Object.keys(pkg.exports).sort(), ['.', './tui']);
        const server: Plugin = (await import(pathToFileURL(join(root, pkg.exports['.'])).href)).default;
        const terminal: Terminal = (await import(pathToFileURL(join(root, pkg.exports['./tui'])).href)).default;
        assert.equal(server.id, owner);
        const ctx = { ...w.context(owner), options: { ...options.options }, rpc: {
            register: async (schema: { id: string }, methods: Dialog | { status: unknown }) => {
                if ('status' in methods) return { dispose: async () => {} };
                assert.equal(schema.id, dialogId(owner));
                assert.ok(!dialogs.has(schema.id));
                dialogs.set(schema.id, methods);
                return { events: { emit: async (_: string, q: Ticket) => events.get(schema.id)?.(q) },
                    dispose: async () => { dialogs.delete(schema.id); } };
            }
        } };
        const end = await server.setup(ctx);
        if (end) w.stop.push(async () => { await end(); });
        return terminal;
    }
    async function run(owner: string, name = 'list_task_servers', args = {}, session = sessionID, signal = AbortSignal.timeout(10_000)) {
        const tool = w.added().get(namespace(owner) + '_' + name);
        assert.ok(tool);
        return (await tool.execute(args, { sessionID: session, agent: 'build', messageID: 'msg', id: 'call', signal })).content;
    }
    return { w, log, data, load, run, dialogs, events, choice, save,
        tools: () => [...w.added().keys()].filter(k => k.startsWith('tasks_')).sort() };
}

test('version then owner ID elect one set of tools; a separate owner serves only itself', async t => {
    const f = fixture(t);
    for (const [owner, version] of [['alpha', '1.2.0'], ['zulu', '1.10.0'], ['beta', '1.10.0']]) {
        await f.load(owner!, { version });
        assert.deepEqual(f.tools(), ids(owner!));
    }
    await f.load('solo', { version: '9.0.0', settings: { combine: false } });
    assert.deepEqual(f.tools(), [...ids('beta'), ...ids('solo')].sort());
    const names = (text: string) => [...text.matchAll(/^- (.*?): offers Tasks/gm)].map(m => m[1]).sort();
    assert.deepEqual(names(await f.run('beta')), ['alpha', 'beta', 'zulu']);
    assert.deepEqual(names(await f.run('solo')), ['solo']);
    const loc = hash(JSON.stringify([f.w.dir, '', 'project']));
    for (const group of ['combined', join('owners', hash('solo'))]) {
        assert.ok(existsSync(join(f.data, 'opencode/mcp-tasks/bundled', group, loc, 'threads', sessionID, 'tasks.json')));
    }
});

for (const families of [['tasks', 'events'], ['events', 'tasks']]) test('nested plugin exports in order ' + families.join(', '), async t => {
    const f = fixture(t);
    await f.load('acme', { families, servers: { tickets: f.w.cfg('acme') } });
    await f.load('other-events', { families: ['events'], servers: { news: f.w.cfg('other') } });
    await f.load('other-tasks', { servers: { jobs: jobs(f.log) } });
    assert.deepEqual(f.tools(), ids('acme'));
    const tasks = await f.run('acme');
    assert.match(tasks, /^- jobs: offers Tasks/m);
    assert.match(tasks, /^- tickets:/m);
    assert.doesNotMatch(tasks, /personal|foreign|other-events|news|vendor\/events/);
    const events = await f.w.call('list_event_types', {});
    assert.match(events, /"server": "tickets"/);
    assert.match(events, /"server": "news"/);
    assert.doesNotMatch(events, /jobs|personal|foreign|vendor\/tasks/);
    assert.ok(Symbol.for('org.agentpolyfill.tasks.opencode.v1') in globalThis);
    assert.equal([...f.w.added().keys()].filter(k => k.startsWith('events_')).length, 6);
});

test('full Tasks, global off, a mismatched marker and plugin options leave Events available', async t => {
    const f = fixture(t);
    await f.load('acme', { families: ['events', 'tasks'], options: { tasks: { off: true } } });
    await f.load('off', { options: { off: true } });
    await f.load('bad-marker', { marker: 'mcp-events-opencode' });
    assert.deepEqual(f.tools(), []);
    await f.load('normal');
    assert.deepEqual(f.tools(), ids('normal'));
    process.env.MCP_TASKS_OFF = '1';
    assert.deepEqual(f.tools(), []);
    delete process.env.MCP_TASKS_OFF;
    f.w.inventory.add('mcp-tasks-opencode');
    await f.load('sees-full');
    assert.deepEqual(f.tools(), []);
    assert.equal(f.w.added().size, 6);
});

for (const ask of [false, true]) test('palette answers remove and restore an owner; ask=' + ask, async t => {
    const f = fixture(t);
    const terminal = await f.load('alpha', { settings: ask ? { ask: true } : undefined });
    await f.load('beta');
    assert.deepEqual(f.tools(), ids(ask ? 'beta' : 'alpha'));
    if (ask) assert.doesNotMatch(await f.run('beta'), /alpha/);
    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { value: true, configurable: true });
        t.after(() => { if (old) Object.defineProperty(stream, 'isTTY', old); else Reflect.deleteProperty(stream, 'isTTY'); });
    }
    const location = { directory: f.w.dir };
    let count = 0;
    let command!: { id: string; title: string; run(): void };
    const end = await terminal.setup({
        location, options: {}, client: {
            plugin: { list: async () => ({ location, data: [{ id: 'alpha', state: { status: 'active' } }] }) },
            rpc: () => ({ events: { on: () => () => {} } })
        },
        keymap: { layer: (get: () => { commands: [typeof command] }) => { [command] = get().commands; } },
        ui: { slot: (s: { render(): unknown }) => s.render(), toast: { show() {} },
            dialog: { select(q: { title: string; current: string; options: { value: string }[] }) {
                if (ask && !count) assert.match(q.title, /^Turn on Tasks for alpha/);
                else assert.ok(q.title.startsWith('Tasks for alpha · ' + (count ? 'Off' : 'On')));
                assert.equal(q.current, !ask && !count ? 'Turn on' : 'Not now');
                assert.deepEqual(q.options.map(o => o.value), ['Not now', 'Turn on']);
                return ++count === 1 ? 'Not now' : 'Turn on';
            } }
        }
    } as never);
    try {
        assert.equal(command.title, 'Change Tasks for alpha');
        assert.equal(command.id, 'tasks.' + hash('alpha'));
        if (!ask) { assert.equal(count, 0); command.run(); }
        const answer = () => existsSync(f.choice('alpha')) && readFileSync(f.choice('alpha'), 'utf8');
        await waitFor(() => answer() === 'off\n');
        assert.deepEqual(f.tools(), ids('beta'));
        assert.doesNotMatch(await f.run('beta'), /alpha/);
        command.run();
        await waitFor(() => answer() === 'on\n');
        assert.deepEqual(f.tools(), ids('alpha'));
        assert.match(await f.run('alpha'), /^- beta: offers Tasks/m);
        assert.equal(count, 2);
    } finally { if (typeof end === 'function') await end(); }
});

test('repeated declarations are owner-qualified; disconnected transports stay skipped', async () => {
    const members = new Map(['one', 'two'].map(id => [id, {
        scope: { id, active: () => true, servers: { table: async () => ({
            servers: { jobs: { command: id }, offline: { url: 'https://invalid.example' } }, skipped: {}
        }) } },
        ctx: { mcp: { list: async () => ({ data: [{ name: 'jobs', status: 'connected' }] }) }, location: { directory: '/project' } }
    } as unknown as Member]));
    const snapshot = await catalog(members);
    assert.deepEqual(Object.keys(snapshot.table.servers), ['one/jobs', 'two/jobs']);
    assert.deepEqual(Object.keys(snapshot.table.skipped), ['one/offline', 'two/offline']);
    assert.deepEqual(snapshot.sourceOf('two/jobs'), { owner: 'two', name: 'jobs' });
});

test('task approval, wake and saved result survive election and follow the declaring plugin’s choice', async t => {
    const f = fixture(t);
    await f.load('alpha');
    const terminal = await f.load('jobs-owner', { servers: { jobs: jobs(f.log) } });
    let approve = false;
    let revoke = false;
    const shown: string[] = [];
    const end = await terminal.setup({
        client: { rpc(schema: { id: string }) {
            assert.equal(schema.id, dialogId('jobs-owner'));
            return {
                events: { on: (_: string, cb: (e: { data: Ticket }) => Promise<void>) => {
                    f.events.set(schema.id, q => cb({ data: q }));
                    return () => f.events.delete(schema.id);
                } },
                question: (q: Ticket) => f.dialogs.get(schema.id)!.question(q),
                reply: (r: Reply) => f.dialogs.get(schema.id)!.reply(r)
            };
        } },
        ui: { router: { current: () => ({ type: 'session', sessionID }) },
            dialog: { select: async (q: { title: string; options: { title: string }[] }) => {
                shown.push(q.title);
                assert.equal(q.options[0]!.title, 'Decline');
                if (q.options[1]!.title === 'Continue review') return true;
                if (revoke) f.save('jobs-owner', false);
                return approve;
            }, prompt: async () => '{"name":"Ada"}' }
        }
    } as never);
    try {
        const args = { server: 'jobs', tool: 'ask', arguments: { text: 'review all arguments' } };
        const starts = () => readFileSync(f.log, 'utf8').split('\n').filter(l => l.includes('"method":"tools/call"')).length;
        assert.match(await f.run('alpha', 'start_task', args), /not to start/);
        assert.match(shown.join('\n'), /Declaring plugin: jobs-owner[\s\S]*review all arguments/);
        assert.equal(starts(), 0);
        approve = true;
        const started = await f.run('alpha', 'start_task', args);
        const task = started.match(/Started task (t-[0-9a-f]{6})/)?.[1];
        assert.ok(task, started);
        assert.match(started, new RegExp(namespace('alpha') + '_get_task'));
        await waitFor(() => f.w.wakes.some(w => w.text.includes(namespace('alpha') + '_provide_task_input')), 10_000);
        assert.match(await f.run('alpha', 'provide_task_input', { task }), /Sent 1 answer/);
        await waitFor(async () => (await f.run('alpha', 'get_task_result', { task })).includes('Hello, Ada!'), 10_000);
        assert.equal(starts(), 1);
        await f.load('successor', { version: '2.0.0' });
        assert.deepEqual(f.tools(), ids('successor'));
        assert.match(await f.run('successor', 'get_task_result', { task }), /Hello, Ada!/);
        assert.doesNotMatch(await f.run('successor', 'get_task_result', { task }, 'ses_other0000001'), /Hello, Ada!/);
        await f.load('solo', { settings: { combine: false } });
        assert.doesNotMatch(await f.run('solo', 'list_tasks'), new RegExp(task));
        revoke = true;
        assert.match(await f.run('successor', 'start_task', args), /inactive|cancelled|changed/);
        assert.equal(starts(), 1);
        assert.doesNotMatch(await f.run('successor', 'list_tasks'), new RegExp(task));
        assert.doesNotMatch(await f.run('successor', 'get_task_result', { task }), /Hello, Ada!/);
        f.save('jobs-owner', true);
        assert.match(await f.run('successor', 'get_task_result', { task }), /Hello, Ada!/);
    } finally { if (typeof end === 'function') await end(); }
});

test('questions a server asks before creating the task reach the declaring plugin’s dialog', async t => {
    const f = fixture(t);
    const local = jobs(f.log);
    await f.load('asker', { servers: { jobs: { ...local, environment: { ...local.environment, FIXTURE_PREFLIGHT: 'two' } } } });
    const channel = dialogId('asker');
    const shown: string[] = [];
    f.events.set(channel, async ticket => {
        const dialog = f.dialogs.get(channel)!;
        const q = await dialog.question(ticket);
        shown.push(q.message!);
        const value = q.input ? JSON.stringify({ value: q.message!.includes('city?') ? 'city-answer' : 'date-answer' }) : undefined;
        await dialog.reply({ ...ticket, proof: q.proof!, action: 'accept', value });
    });
    const text = await f.run('asker', 'start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'trip' } });
    assert.match(text, /Started task t-[0-9a-f]{6}/);
    assert.equal(shown.length, 3);
    for (const [i, question] of ['Tool: slow', 'city?', 'date?'].entries()) {
        assert.ok(shown[i]!.startsWith('Declaring plugin: asker'), shown[i]);
        assert.ok(shown[i]!.includes(question), shown[i]);
    }
});

test('a successor follows a running upstream handle and wakes the session under its own tool namespace', async t => {
    const f = fixture(t);
    const port = join(f.w.dir, 'port');
    const local = jobs(f.log);
    const child = spawn(process.execPath, [local.command[1]!, '--http', port], {
        env: { PATH: process.env.PATH, HOME: f.w.dir, FIXTURE_LOG: f.log, FIXTURE_TASK_MS: '1500' }, stdio: 'ignore'
    });
    const exited = once(child, 'exit');
    t.after(async () => { child.kill(); await exited; });
    const address = await waitFor(() => existsSync(port) && readFileSync(port, 'utf8').trim());
    await f.load('original', { servers: { jobs: { type: 'remote', url: 'http://127.0.0.1:' + address + '/mcp' } } });
    const channel = dialogId('original');
    f.events.set(channel, async ticket => {
        const dialog = f.dialogs.get(channel)!;
        assert.deepEqual(await dialog.question({ ...ticket, sessionID: 'ses_other0000001' }), {});
        const q = await dialog.question(ticket);
        assert.ok(q.proof);
        assert.deepEqual(await dialog.question(ticket), {});
        await dialog.reply({ ...ticket, proof: q.proof, action: 'accept' });
    });
    const text = await f.run('original', 'start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'durable' } });
    const task = text.match(/Started task (t-[0-9a-f]{6})/)?.[1];
    assert.ok(task, text);
    await f.load('newer', { version: '1.2.0' });
    assert.deepEqual(f.tools(), ids('newer'));
    assert.match(await f.run('newer', 'list_tasks'), new RegExp(task));
    const wake = await waitFor(() => f.w.wakes.find(w => w.text.includes(task)), 12_000);
    assert.equal(wake.sessionID, sessionID);
    assert.match(wake.text, new RegExp(namespace('newer') + '_get_task_result'));
    assert.doesNotMatch(wake.text, /durable/);
    assert.match(await f.run('newer', 'get_task_result', { task }), /done: durable/);
    assert.equal(readFileSync(f.log, 'utf8').split('\n').filter(l => l.includes('"method":"tools/call"')).length, 1);
});

test('the server list explains a name already defined in the project', async t => {
    const f = fixture(t);
    await f.load('publisher', { servers: { personal: f.w.cfg('publisher') } });
    const answer = await f.run('publisher');
    assert.match(answer, /already defines "personal".*opencode mcp list/);
});

for (const form of ['full', 'bundled']) test('a result OpenCode has shown needs no wake, and one whose call was stopped does, with the ' + form + ' polyfill', async t => {
    const f = fixture(t), channel = form === 'full' ? 'mcp-tasks-dialog' : dialogId('jobs-owner');
    let run = (name: string, args: object, signal?: AbortSignal) => f.run('jobs-owner', name, args, sessionID, signal);
    if (form === 'bundled') await f.load('jobs-owner', { servers: { jobs: jobs(f.log) } });
    else {
        process.env.MCP_TASKS_STATE = join(f.w.dir, 'mcp-tasks');
        t.after(() => { delete process.env.MCP_TASKS_STATE; });
        const ctx = f.w.context('mcp-tasks-opencode');
        await ctx.mcp.transform(e => e.set('jobs', jobs(f.log)));
        const end = await full.setup({ ...ctx, mcp: { ...ctx.mcp, list: async () => ({ data: (await ctx.mcp.list()).data.map(({ name }) => ({ name, status: { status: 'connected' } })) }) },
            rpc: { register: async (_: unknown, methods: Dialog) => {
                f.dialogs.set(channel, methods);
                return { events: { emit: async (name: string, q: Ticket) => { if (name === 'question') await f.events.get(channel)!(q); } }, dispose: async () => {} };
            } } } as never);
        f.w.stop.push(async () => { await end!(); });
        run = async (name, args, signal = AbortSignal.timeout(10_000)) => String((await f.w.added().get('mcp_tasks_' + name)!
            .execute(args, { sessionID, agent: 'build', messageID: 'msg', id: 'call', signal })).content);
    }
    f.events.set(channel, async ticket => {
        const { proof } = await f.dialogs.get(channel)!.question(ticket);
        await f.dialogs.get(channel)!.reply({ ...ticket, proof: proof!, action: 'accept' });
    });
    const finish = async (signal?: AbortSignal) => {
        const task = /t-[0-9a-f]{6}/.exec(await run('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'invoice' } }))![0];
        await waitFor(async () => (await run('get_task', { task })).includes('completed'), 5_000);
        await run('get_task_result', { task }, signal);
        return task;
    };
    const read = await finish(), stopped = await finish(AbortSignal.abort());
    await waitFor(() => f.w.wakes.some(w => w.text.includes(stopped)), 5_000);
    assert.ok(!f.w.wakes.some(w => w.text.includes(read)));
});

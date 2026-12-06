import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { EventsConnection } from '../../core/src/events-client.ts';
import full from '../src/index.ts';
import { bundleSettings, joinBundle } from '../src/bundled.ts';
import { PiSession } from '../src/session.ts';

function directory(t: TestContext) {
    const root = mkdtempSync(join(tmpdir(), 'pi-events-bundled-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

function owner(root: string, name: string, settings?: unknown) {
    const dir = join(root, name);
    const entry = join(dir, 'nested', 'arbitrary', 'bundled.js');
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, '');
    writeFileSync(join(dir, 'server.js'), '');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, pi: { extensions: ['./server.js', './nested/arbitrary/bundled.js'] } }));
    if (settings !== undefined) writeFileSync(join(dirname(entry), 'bundle.json'), JSON.stringify(settings));
    return entry;
}

test('settings default each missing boolean and fail closed on invalid files', t => {
    const root = directory(t);
    const file = join(root, 'bundle.json');
    const settings = (ask: boolean, combine: boolean) => assert.deepEqual(bundleSettings(root), { ask, combine });
    settings(false, true);
    for (const [input, ask, combine] of [
        [{}, false, true], [{ other: 1 }, false, true], [{ ask: true }, true, true],
        [{ combine: false }, false, false], [{ ask: false, combine: true }, false, true],
        [{ ask: true, combine: false }, true, false],
    ] as const) {
        writeFileSync(file, JSON.stringify(input));
        settings(ask, combine);
    }
    for (const raw of ['null', '[]', '1', '"ok"', '{', '{"ask":null}', '{"combine":1}', '{"ask":"false","combine":true}', ' '.repeat(16384) + '{}']) {
        writeFileSync(file, raw);
        settings(true, false);
    }
    writeFileSync(file, Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]));
    settings(true, false);
    writeFileSync(file, ' '.repeat(16382) + '{}');
    settings(false, true);
    chmodSync(file, 0);
    try { if (process.platform !== 'win32' && process.getuid?.() !== 0) settings(true, false); }
    finally { chmodSync(file, 0o600); }
    rmSync(file);
    mkdirSync(file);
    settings(true, false);
    rmSync(file, { recursive: true });
    symlinkSync(join(root, 'missing'), file);
    settings(true, false);
});

type Handler = (...args: any[]) => any;
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

function runtime(root: string, hasUI = true, answer: string | undefined = 'Turn on') {
    const bus = new EventEmitter();
    const hooks = new Map<string, Handler[]>();
    const commands = new Map<string, Handler>();
    const questions: { title: string; options: string[] }[] = [];
    const id = randomUUID();
    const ctx = { hasUI, mode: hasUI ? 'rpc' : 'print', cwd: root, isProjectTrusted: () => true, sessionManager: { getSessionId: () => id },
        ui: { select: async (title: string, options: string[], _opts?: { signal?: AbortSignal }): Promise<string | undefined> => { questions.push({ title, options }); return answer; }, notify(_message: string, _level: string) {} } };
    type Tool = { name: string; execute: Handler; exposure?: string };
    const registrations = new Map<string, Tool[]>();
    const seen = new Map<string, { name: string; config: object; extensionPath: string }[]>();
    function api(label: string) {
        const tools: Tool[] = [];
        registrations.set(label, tools);
        return {
            registerTool(tool: typeof tools[number]) {
                const i = tools.findIndex(t => t.name === tool.name);
                if (i < 0) tools.push(tool); else tools[i] = tool;
            },
            registerCommand(name: string, def: { handler: Handler }) { assert.ok(!commands.has(name)); commands.set(name, def.handler); },
            on(name: string, fn: Handler) {
                const hs = hooks.get(name) ?? [];
                hs.push(fn); hooks.set(name, hs);
                return () => { const i = hs.indexOf(fn); if (i >= 0) hs.splice(i, 1); };
            },
            events: { on: (key: string, fn: Handler) => { bus.on(key, fn); return () => bus.off(key, fn); }, emit: (key: string, data: unknown) => bus.emit(key, data) },
            getCommands: () => [{ name: 'mcp', sourceInfo: { path: 'builtin:mcp' } }], getAllTools: () => [],
            getMcpServers: () => seen.get(label) ?? [], sendMessage() {},
        } as unknown as ExtensionAPI;
    }
    const fire = async (name: string, event: object = { reason: 'startup' }) => { for (const fn of [...(hooks.get(name) ?? [])]) {
        const result = await fn(event, ctx);
        if (result?.action === 'handled') return result;
    } };
    return { api, registrations, commands, questions, ctx, seen, fire, async start() { await fire('session_start'); await new Promise(r => setTimeout(r, 15)); },
        async stop() { await fire('session_shutdown'); } };
}

function setEnv(t: TestContext, key: string, value: string) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
}

function setup(t: TestContext) {
    const root = directory(t);
    setEnv(t, 'PI_CODING_AGENT_DIR', root);
    setEnv(t, 'MCP_EVENTS_STATE', join(root, 'mcp-events'));
    return root;
}

for (const reverse of [false, true]) {
    for (const versions of [['1.2.0', '1.2.0'], ['1.2.0', '1.2.0', '1.2.0'], ['1.2.0', '1.11.0'], ['1.10.0-beta.2', '1.10.0-beta.10', '1.10.0'], ['1.1.0', '1.2.0', '1.2.0']]) {
        test('one serving copy in ' + (reverse ? 'reverse ' : '') + versions.join(', '), async t => {
            const root = setup(t);
            const entries = versions.map((version, i) => ({ version, name: ['alpha', 'beta', 'gamma'][i]! }));
            const leader = versions.every(v => v === versions[0]) ? 'alpha' : versions[2] === '1.10.0' ? 'gamma' : 'beta';
            const r = runtime(root);
            for (const { version, name } of reverse ? [...entries].reverse() : entries) joinBundle(r.api(name), owner(root, name), version);
            await r.start();
            try {
                for (const [name, tools] of r.registrations) assert.equal(tools.length, name === leader ? 6 : 0);
                assert.equal(r.questions.length, 0);
                assert.equal(r.commands.size, 0);
            } finally { await r.stop(); }
        });
    }
}

for (const hasUI of [true, false]) {
    test('an unusable owner state directory leaves peers callable in ' + (hasUI ? 'RPC' : 'print') + ' mode', async t => {
        const root = setup(t), r = runtime(root, hasUI);
        const notify = t.mock.method(r.ctx.ui, 'notify');
        // Pi snapshots the prompt handlers before it awaits the first one.
        r.api('earlier').on('before_agent_start', () => {});
        for (const name of ['alpha', 'beta', 'gamma']) {
            joinBundle(r.api(name), owner(root, name, { combine: name !== 'gamma' }), '1.0.0');
        }
        const key = createHash('sha256').update('beta\0' + realpathSync(join(root, 'beta'))).digest('hex');
        const base = join(root, 'mcp-events', 'bundled');
        mkdirSync(base, { recursive: true });
        const blocked = join(base, key);
        writeFileSync(blocked, 'occupied');
        await r.start();
        try {
            const list = (name: string) => {
                const tool = r.registrations.get(name)!.find(t => t.name === 'events_' + name + '_list_watches');
                assert.ok(tool, name + ' must publish its tools');
                return (plugin: string) => tool.execute('id', { plugin }, undefined, undefined, r.ctx);
            };
            const alpha = list('alpha'), gamma = list('gamma');
            assert.ok(!(await alpha('alpha')).isError);
            assert.ok(!(await gamma('gamma')).isError);
            assert.ok((await alpha('beta')).isError);
            await r.fire('mcp_servers_change', { servers: [] });
            assert.ok(!(await alpha('alpha')).isError);
            assert.equal(notify.mock.callCount(), hasUI ? 1 : 0);
            if (hasUI) {
                assert.match(notify.mock.calls[0]!.arguments[0], /beta/);
                assert.equal(notify.mock.calls[0]!.arguments[1], 'warning');
            }
            const catalog = async () => {
                const sections: Record<string, string> = {};
                await r.fire('before_agent_start', { systemPromptOptions: { sections } });
                return Object.values(sections).join('\n');
            };
            assert.equal((await catalog()).match(/Not available: beta\b/g)?.length, 1);
            rmSync(blocked);
            await r.fire('mcp_servers_change', { servers: [] });
            assert.ok(!(await list('alpha')('beta')).isError);
            assert.ok(!(await gamma('gamma')).isError);
            assert.doesNotMatch(await catalog(), /Not available: beta\b/);
            const pendingCatalog = catalog();
            await full(r.api('full'));
            assert.doesNotMatch(await pendingCatalog, /Not available: beta\b/);
        } finally { await r.stop(); }
    });
}

test('separate, unanswered and refused owners stay outside the group, across simultaneous sessions', async t => {
    const root = setup(t);
    const all = [['alpha', {}], ['beta', { combine: false }], ['gamma', { ask: true }]] as const;
    const entries = all.map(([name, settings]) => [name, owner(root, name, settings)] as const);
    const a = runtime(root, false), b = runtime(root, true, 'Not now');
    for (const r of [a,b]) for (const [name, entry] of entries) joinBundle(r.api(name), entry, '1.0.0');
    await Promise.all([a.start(), b.start()]);
    try {
        for (const r of [a,b]) assert.deepEqual([...r.registrations.values()].map(xs => xs.length), [6,6,0]);
        assert.equal(a.questions.length, 0);
        assert.equal(b.questions.length, 1);
    } finally { await Promise.all([a.stop(), b.stop()]); }
});

for (const answer of ['Not now', 'Turn on', undefined]) {
    test('the owner question remembers ' + String(answer) + ' and can be reversed', async t => {
        const root = setup(t), entry = owner(root, 'alpha', { ask: true });
        for (const [run, hasUI, want, count] of [[0,false,0,0], [1,true,answer === 'Turn on' ? 6 : 0,1],
            [2,true,answer === 'Turn on' ? 6 : 0,0], [3,true,answer === 'Turn on' ? 0 : 6,0]] as const) {
            const r = runtime(root, hasUI, run === 2 ? answer === 'Turn on' ? 'Not now' : 'Turn on' : answer);
            // An explicit dismissal returns undefined from the native selector.
            if (run === 1 && answer === undefined) {
                const select = r.ctx.ui.select;
                r.ctx.ui.select = async (...args) => { await select(...args); return undefined; };
            }
            joinBundle(r.api('alpha'), entry, '1.0.0');
            await r.start();
            try {
                assert.equal(r.registrations.get('alpha')!.length, want);
                assert.equal(r.questions.length, count);
                if (count) {
                    assert.equal(r.questions[0]!.title, "Turn on Events for alpha? alpha's servers can then notify Pi (for example when a job finishes), and Pi starts a turn in this session when they do. " +
                        'To change this later, type "events preference alpha".');
                    assert.deepEqual(r.questions[0]!.options, ['Not now', 'Turn on']);
                }
                if (run === 2) {
                    await r.fire('input', { source: 'rpc', text: 'events preference alpha' });
                }
            } finally { await r.stop(); }
        }
    });
}

for (const ask of [false, true]) test('a mistyped preference gives a working command with ask ' + ask, async t => {
    const root = setup(t), r = runtime(root, true, 'Not now');
    const notice = t.mock.method(r.ctx.ui, 'notify');
    joinBundle(r.api('alpha'), owner(root, 'alpha', { ask }), '1.0.0');
    await r.start();
    try {
        for (const text of ['events preference', 'events preference unknown', 'events preference alpha extra']) {
            assert.deepEqual(await r.fire('input', { source: 'rpc', text }), { action: 'handled' });
            assert.deepEqual(notice.mock.calls.at(-1)?.arguments, ['Expected one plugin with an Events preference. Type "events preference alpha".', 'warning']);
        }
        assert.equal(await r.fire('input', { source: 'rpc', text: 'tell me about events preferences' }), undefined);
        assert.equal(r.questions.length, ask ? 1 : 0);
        assert.equal(r.registrations.get('alpha')!.length, ask ? 0 : 6);
    } finally { await r.stop(); }
});

test('an automatic owner honors a saved off across starts and can change it in a combined session', async t => {
    const root = setup(t);
    const entries = ['alpha', 'beta'].map(name => [name, owner(root, name)] as const);
    const key = createHash('sha256').update('beta\0' + realpathSync(join(root, 'beta'))).digest('hex');
    const choice = join(root, 'mcp-events-choices', key, 'choice');
    mkdirSync(dirname(choice), { recursive: true });
    writeFileSync(choice, 'off\n');
    for (const hasUI of [false, true]) {
        const r = runtime(root, hasUI);
        for (const [name, entry] of entries) joinBundle(r.api(name), entry, '1.0.0');
        await r.start();
        try {
            const beta = () => r.registrations.get('alpha')!.find(t => t.name.endsWith('_list_watches'))!
                .execute('id', { plugin: 'beta' }, undefined, undefined, r.ctx);
            assert.equal((await beta()).isError, true);
            assert.equal(r.questions.length, 0);
            if (hasUI) {
                const change = () => r.fire('input', { source: 'rpc', text: 'events preference beta' });
                assert.deepEqual(await change(), { action: 'handled' });
                assert.equal((await beta()).isError, false);
                assert.equal(readFileSync(choice, 'utf8'), 'on\n');
                // Closing the dialog changes nothing.
                r.ctx.ui.select = async () => undefined;
                assert.deepEqual(await change(), { action: 'handled' });
                assert.equal((await beta()).isError, false);
                assert.equal(readFileSync(choice, 'utf8'), 'on\n');
                r.ctx.ui.select = async () => 'Not now';
                assert.deepEqual(await change(), { action: 'handled' });
                assert.equal((await beta()).isError, true);
                assert.equal(readFileSync(choice, 'utf8'), 'off\n');
            }
        } finally { await r.stop(); }
    }
});

test('an automatic owner keeps its default when the preference cannot be saved', async t => {
    const root = setup(t), r = runtime(root);
    const notify = t.mock.method(r.ctx.ui, 'notify');
    r.ctx.ui.select = async () => { throw Error('dialog unavailable'); };
    joinBundle(r.api('alpha'), owner(root, 'alpha'), '1.0.0');
    await r.start();
    try {
        assert.deepEqual(await r.fire('input', { source: 'rpc', text: 'events preference alpha' }), { action: 'handled' });
        assert.deepEqual(notify.mock.calls[0]?.arguments, ['Pi could not save the Events preference for alpha.', 'warning']);
        const list = r.registrations.get('alpha')!.find(tool => tool.name.endsWith('list_watches'))!;
        assert.equal((await list.execute('id', {}, undefined, undefined, r.ctx)).isError, false);
    } finally { await r.stop(); }
});

test('a failed first refresh leaves no preference input handler', async t => {
    const root = setup(t), r = runtime(root);
    writeFileSync(join(root, 'mcp-events'), 'occupied');
    const notify = t.mock.method(r.ctx.ui, 'notify');
    joinBundle(r.api('alpha'), owner(root, 'alpha'), '1.0.0');
    await r.start();
    assert.deepEqual(notify.mock.calls[0]?.arguments, ['Pi could not start Events.', 'warning']);
    assert.equal(await r.fire('input', { source: 'rpc', text: 'events preference alpha' }), undefined);
    rmSync(join(root, 'mcp-events'));
    await r.fire('mcp_servers_change', { servers: [] });
    await r.stop();
});

for (const order of ['full-first', 'full-last', 'off']) {
    test(order + ' suppresses every bundled effect', async t => {
        const root = setup(t), r = runtime(root), entry = owner(root, 'alpha', { ask: true });
        if (order === 'off') setEnv(t, 'MCP_EVENTS_OFF', '1');
        if (order === 'full-first') full(r.api('full'));
        joinBundle(r.api('alpha'), entry, '1.0.0');
        if (order === 'full-last') full(r.api('full'));
        await r.start();
        try {
            assert.equal(r.registrations.get('alpha')!.length + r.questions.length + r.commands.size, 0);
            assert.equal(existsSync(join(root, 'mcp-events', 'bundled')), false);
            if (order !== 'off') {
                const tool = r.registrations.get('full')!.find(t => t.name === 'list_watches')!;
                assert.ok(!(await tool.execute('id', {}, undefined, undefined, r.ctx)).isError);
            }
        } finally { await r.stop(); }
    });
}

test('full registration hides every group immediately and waits for its watches to stop', async t => {
    const root = setup(t), r = runtime(root);
    for (const name of ['alpha', 'beta']) joinBundle(r.api(name), owner(root, name, { combine: false }), '1.0.0');
    await r.start();
    const tools = [...r.registrations.values()].flat();
    assert.equal(tools.length, 12);
    const stopping = deferred<void>();
    const original = PiSession.prototype.stop;
    const stops = t.mock.method(PiSession.prototype, 'stop', async function (this: PiSession, withdrawn?: string[]) {
        assert.deepEqual(withdrawn ?? [], []);
        await stopping.promise;
        await original.call(this, withdrawn);
    });
    const fullApi = r.api('full');
    const opens = t.mock.method(fullApi, 'getMcpServers');
    try {
        const takeover = full(fullApi);
        for (const name of ['alpha', 'beta']) {
            assert.ok(r.registrations.get(name)!.every(tool => tool.exposure === 'hidden'));
        }
        assert.equal(stops.mock.callCount(), 2);
        assert.equal(opens.mock.callCount(), 0);
        for (const tool of tools) assert.ok((await tool.execute('stale', {}, undefined, undefined, r.ctx)).isError);
        stopping.resolve();
        await takeover;
        assert.equal(opens.mock.callCount(), 1);
        await r.fire('mcp_servers_change', { servers: [] });
        const list = r.registrations.get('full')!.find(t => t.name === 'list_watches')!;
        assert.ok(!(await list.execute('id', {}, undefined, undefined, r.ctx)).isError);
    } finally { stopping.resolve(); await r.stop(); }
});

test('full registration while bundled startup is queued prevents publication and discovery', async t => {
    const root = setup(t), r = runtime(root);
    joinBundle(r.api('alpha'), owner(root, 'alpha'), '1.0.0');
    const startup = r.fire('session_start');
    try {
        await full(r.api('full'));
        await startup;
        assert.deepEqual(r.registrations.get('alpha'), []);
        assert.equal(existsSync(join(root, 'mcp-events', 'bundled')), false);
        const list = r.registrations.get('full')!.find(t => t.name === 'list_watches')!;
        assert.ok(!(await list.execute('id', {}, undefined, undefined, r.ctx)).isError);
    } finally { await r.stop(); }
});

test('full Events waits for a bundled connection still in discovery to close', async t => {
    const root = setup(t), r = runtime(root);
    joinBundle(r.api('alpha'), owner(root, 'alpha'), '1.0.0');
    r.seen.set('alpha', [{ name: 'tickets', config: { command: 'fixture' }, extensionPath: join(root, 'alpha/server.js') }]);
    const connecting = deferred<void>(), connected = deferred<void>();
    const order: string[] = [];
    t.mock.method(EventsConnection.prototype, 'connect', () => { connecting.resolve(); return connected.promise; });
    t.mock.method(EventsConnection.prototype, 'close', async () => { order.push('bundled closed'); });
    const fullApi = r.api('full');
    t.mock.method(fullApi, 'getMcpServers', () => { order.push('full opened'); return []; });
    await r.fire('session_start');
    try {
        await connecting.promise;
        const takeover = full(fullApi);
        assert.deepEqual(order, []);
        connected.resolve();
        await takeover;
        assert.deepEqual(order, ['bundled closed', 'full opened']);
    } finally { connected.resolve(); await r.stop(); }
});

test('full registration cancels the owner question and discards a late answer', async t => {
    const root = setup(t), r = runtime(root);
    const dialog = deferred<string>();
    let question: AbortSignal | undefined;
    r.ctx.ui.select = (_title, _options, opts) => { question = opts?.signal; return dialog.promise; };
    joinBundle(r.api('alpha'), owner(root, 'alpha', { ask: true }), '1.0.0');
    await r.start();
    try {
        assert.ok(question);
        const takeover = full(r.api('full'));
        assert.ok(question.aborted);
        dialog.resolve('Turn on');
        await takeover;
        await r.fire('input', { source: 'rpc', text: 'events preference alpha' });
        await r.fire('mcp_servers_change', { servers: [] });
        assert.deepEqual(r.registrations.get('alpha'), []);
        const choices = join(root, 'mcp-events-choices');
        for (const dir of readdirSync(choices)) assert.deepEqual(readdirSync(join(choices, dir)), []);
    } finally { dialog.resolve('Turn on'); await r.stop(); }
});

test('a pending watch confirmation closes when full Events takes over', async t => {
    const root = setup(t), r = runtime(root);
    joinBundle(r.api('alpha'), owner(root, 'alpha'), '1.0.0');
    await r.start();
    const answer = deferred<boolean>(), question = deferred<AbortSignal>();
    const ctx = { ...r.ctx, ui: { ...r.ctx.ui, confirm(_title: string, _message: string, opts: { signal: AbortSignal }) {
        question.resolve(opts.signal);
        return answer.promise;
    } } };
    try {
        const watch = r.registrations.get('alpha')!.find(t => t.name.endsWith('_watch_event'))!;
        const call = watch.execute('id', { server: 'sample', event: 'updated' }, new AbortController().signal, undefined, ctx);
        const signal = await question.promise;
        const takeover = full(r.api('full'));
        assert.ok(signal.aborted);
        answer.resolve(true);
        assert.ok((await call).isError);
        await takeover;
    } finally { answer.resolve(false); await r.stop(); }
});

test('a partial inventory at the winner still serves a peer, excluding personal, shadowed and unrelated declarations', async t => {
    const root = setup(t), r = runtime(root);
    for (const name of ['alpha', 'beta']) joinBundle(r.api(name), owner(root, name), '1.0.0');
    owner(root, 'native');
    writeFileSync(join(root, 'mcp.json'), JSON.stringify({ mcpServers: { personal: { command: 'outside' }, shadow: { command: 'outside' } } }));
    writeFileSync(join(root, 'beta', 'personal.js'), '');
    r.seen.set('beta', ['owned', 'shadow', 'foreign', 'unlisted'].map(name => ({
        name, config: { command: 'never-run', enabled: false }, extensionPath: join(root, name === 'foreign' ? 'native' : 'beta', name === 'unlisted' ? 'personal.js' : 'server.js'),
    })));
    await r.start();
    try {
        const tool = r.registrations.get('alpha')!.find(tool => tool.name === 'events_alpha_list_event_types');
        assert.ok(tool);
        const answer = await tool.execute('id', { plugin: 'beta' }, undefined, undefined, r.ctx);
        assert.match(answer.content[0].text, /beta[\s\S]*owned/);
        assert.doesNotMatch(answer.content[0].text, /personal|shadow|foreign|unlisted/);
        assert.deepEqual(r.registrations.get('beta'), []);
    } finally { await r.stop(); }
});

test('an open dialog leaves peers active and a late grant transfers service to the newer copy', async t => {
    const root = setup(t), r = runtime(root);
    let grant!: (value: string) => void;
    r.ctx.ui.select = () => new Promise(resolve => { grant = resolve; });
    joinBundle(r.api('new'), owner(root, 'alpha', { ask: true }), '2.0.0');
    joinBundle(r.api('old'), owner(root, 'beta'), '1.0.0');
    await r.start();
    try {
        assert.equal(r.registrations.get('old')!.length, 6);
        assert.equal(r.registrations.get('new')!.length, 0);
        grant('Turn on');
        await new Promise(r => setTimeout(r, 50));
        assert.equal(r.registrations.get('new')!.length, 6);
        assert.deepEqual(r.registrations.get('old')!.filter((tool: any) => tool.exposure !== 'hidden'), []);
    } finally { await r.stop(); }
});

test('two interactive runtimes share a single first question and both serve the approved owner', async t => {
    const root = setup(t), entry = owner(root, 'alpha', { ask: true });
    const a = runtime(root), b = runtime(root);
    let grant!: (value: string) => void;
    a.ctx.ui.select = (title, options) => {
        a.questions.push({ title, options });
        return new Promise(resolve => { grant = resolve; });
    };
    joinBundle(a.api('alpha'), entry, '1.0.0'); joinBundle(b.api('alpha'), entry, '1.0.0');
    await Promise.all([a.start(), b.start()]);
    grant('Turn on');
    await new Promise(r => setTimeout(r, 180));
    try {
        for (const r of [a,b]) assert.equal(r.registrations.get('alpha')!.length, 6);
        assert.equal(a.questions.length + b.questions.length, 1);
    } finally { await Promise.all([a.stop(), b.stop()]); }
});

test('a server withdrawn or reassigned by Pi disappears from the owner catalog', async t => {
    const root = setup(t), r = runtime(root);
    const entry = owner(root, 'alpha');
    owner(root, 'native');
    const row = { name: 'original', config: { command: 'never-run', enabled: false }, extensionPath: join(root, 'alpha', 'server.js') };
    r.seen.set('alpha', [row]);
    joinBundle(r.api('alpha'), entry, '1.0.0');
    await r.start();
    const list = async () => (await r.registrations.get('alpha')!.find(x => x.name.endsWith('list_event_types'))!.execute('id', {}, undefined, undefined, r.ctx)).content[0].text;
    try {
        assert.match(await list(), /original/);
        await r.fire('mcp_servers_change', { servers: [{ ...row, extensionPath: join(root, 'native', 'server.js') }] });
        assert.doesNotMatch(await list(), /original/);
        await r.fire('mcp_servers_change', { servers: [{ ...row, name: 'restored' }] });
        assert.match(await list(), /restored/);
    } finally { await r.stop(); }
});

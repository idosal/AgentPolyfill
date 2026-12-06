import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Context, MCPEditor, McpServerConfig, ToolEditor, ToolInfo, SyntheticInput, PermissionAssert } from '../src/opencode.ts';
import { installCopy } from './install-copy.ts';
import { choicePath } from '../src/bundle-settings.ts';
import { build } from 'esbuild';

const fixture = fileURLToPath(new URL('../../claude-code/test/fixture-events-server.ts', import.meta.url));
async function readyCursor(dir: string, session = 'ses_one') {
    const path = join(dir, 'state', 'owners', createHash('sha256').update('beta').digest('hex'), 'threads', session, 'watches.json');
    for (let i = 0; i < 100; i++) {
        if (existsSync(path) && readFileSync(path, 'utf8').includes('line:0')) return;
        await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail('first poll did not establish its cursor');
}
function host(t: TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'events-host-'));
    const upstream = join(dir, 'events.jsonl');
    writeFileSync(upstream, '');
    const env = { MCP_EVENTS_STATE: join(dir, 'state'), MCP_EVENTS_BATCH_MS: '10', MCP_EVENTS_WAKE_GAP_S: '0' };
    const old = { ...process.env };
    Object.assign(process.env, env);
    const tools = new Set<(e: ToolEditor) => void>();
    const mcp = new Set<(e: MCPEditor) => void>();
    const wakes: SyntheticInput[] = [];
    const asks: PermissionAssert[] = [];
    const inventory = new Set<string>();
    const reloads: string[] = [];
    const stop: (() => Promise<void>)[] = [];
    const register = <T>(set: Set<T>, cb: T) => {
        set.add(cb);
        return Promise.resolve({
            dispose: async () => {
                set.delete(cb);
            }
        });
    };
    const cfg = (owner: string): McpServerConfig => ({
        type: 'local',
        command: [process.execPath, '--no-warnings', fixture],
        environment: { FIXTURE_UPSTREAM: upstream, FIXTURE_TICKET_DELIVERY: 'poll', FIXTURE_POLL_MS: '100', DECLARER: owner }
    });
    function apply() {
        const map = new Map([
            ['personal', cfg('personal')],
            ['foreign', cfg('foreign')]
        ]);
        const editor: MCPEditor = {
            list: () => [...map],
            get: (key) => map.get(key),
            set: (k, v) => {
                map.set(k, v);
            },
            update: (k, fn) => fn(map.get(k)!),
            remove: (k) => {
                map.delete(k);
            }
        };
        for (const cb of mcp) cb(editor);
        return map;
    }
    const added = () => {
        const out = new Map<string, ToolInfo>();
        for (const cb of tools)
            cb({
                namespace() {},
                add(t) {
                    out.set(t.options!.namespace + '_' + t.name, t);
                }
            });
        return out;
    };
    const context = (owner: string) =>
        ({
            app: { version: '2.4.1' },
            location: { directory: dir, project: { id: 'project', directory: dir, canonical: dir } },
            options: {},
            plugin: { list: async () => ({ data: [owner, ...inventory].map((id) => ({ id, state: { status: 'active' } })) }) },
            tool: {
                list: async () => [...added().keys()].map((id) => ({ id })),
                transform: (cb: (e: ToolEditor) => void) => register(tools, cb),
                reload: async () => { reloads.push(owner); }
            },
            mcp: {
                list: async () => ({ data: [...apply().keys()].map((name) => ({ name, status: 'connected' })) }),
                transform: (cb: (e: MCPEditor) => void) => register(mcp, cb),
                reload: async () => {}
            },
            session: {
                get: async () => ({}),
                hook: async () => ({ dispose: async () => {} }),
                synthetic: async (input: SyntheticInput) => {
                    wakes.push(input);
                    return { id: 'id' };
                }
            },
            event: { subscribe: async function* () {} },
            storage: { get: async () => undefined, set: async () => {} },
            permission: {
                hook: async () => ({ dispose: async () => {} }),
                assert: async (input: PermissionAssert) => {
                    asks.push(input);
                }
            }
        }) as Context;
    async function load(owner: string, settings?: object, replacements?: Record<string, Uint8Array>) {
        const root = join(dir, owner);
        const source =
            'export default { id:' +
            JSON.stringify(owner) +
            ', async setup(ctx) { const r = await ctx.mcp.transform(e => e.set(' +
            JSON.stringify(owner) +
            ',' +
            JSON.stringify(cfg(owner)) +
            ')); return () => r.dispose() } }';
        const { server, terminal } = await installCopy(root, owner, 'deep/events', source, undefined, replacements);
        if (settings) writeFileSync(join(root, 'deep/events/bundle.json'), JSON.stringify(settings));
        const end = await server.setup(context(owner));
        stop.push(end);
        return { end, terminal };
    }
    async function call(action: string, input: object, sessionID = 'ses_one') {
        const tool = [...added()].find(([id]) => id.endsWith('_' + action))?.[1];
        assert.ok(tool);
        return (
            await tool.execute(input, { sessionID, agent: 'build', messageID: 'msg', id: 'call', signal: new AbortController().signal })
        ).content;
    }
    t.after(async () => {
        try {
            for (const end of stop.reverse()) await end();
        } finally {
            for (const k of [...Object.keys(env), 'MCP_EVENTS_OFF']) {
                if (old[k] === undefined) delete process.env[k];
                else process.env[k] = old[k];
            }
            rmSync(dir, { recursive: true, force: true });
        }
    });
    return { load, added, context, call, asks, wakes, upstream, dir, inventory, reloads };
}
for (const order of [
    ['alpha', 'beta'],
    ['beta', 'alpha']
])
    test('independently copied modules share scoped service in order ' + order.join(', '), async (t) => {
        const world = host(t);
        for (const name of order) await world.load(name);
        assert.equal(world.added().size, 6);
        const prefix = 'events_' + createHash('sha256').update('alpha').digest('hex').slice(0, 20) + '_';
        assert.ok([...world.added().keys()].every((id) => id.startsWith(prefix)));
        const answer = await world.call('list_event_types', {});
        for (const name of order) assert.match(answer, new RegExp(name + '[\\s\\S]*ticket.created'));
        assert.doesNotMatch(answer, /personal|foreign/);
        const watch = await world.call('watch_event', { plugin: 'beta', server: 'beta', event: 'ticket.created', note: 'report' });
        assert.match(watch, /beta/);
        assert.equal(world.asks.at(-1)?.action, 'mcp_events_watch');
        assert.match(await world.call('list_watches', { plugin: 'beta' }), /ticket.created/);
        assert.doesNotMatch(await world.call('list_watches', { plugin: 'beta' }, 'ses_two'), /ticket.created/);
        assert.match(
            await world.call('watch_event', { plugin: 'beta', server: 'beta', event: 'ticket.created' }, 'ses_two'),
            /Watching beta/
        );
        await readyCursor(world.dir);
        await readyCursor(world.dir, 'ses_two');
        appendFileSync(
            world.upstream,
            JSON.stringify({
                eventId: 'evt_one',
                name: 'ticket.created',
                timestamp: new Date().toISOString(),
                data: { title: 'local event', priority: 'high' }
            }) + '\n'
        );
        for (let i = 0; i < 100 && world.wakes.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
        assert.deepEqual(world.wakes.map((wake) => wake.sessionID).sort(), ['ses_one', 'ses_two']);
        assert.equal(world.wakes[0]?.resume, true);
        assert.match(world.wakes[0]!.text, /beta/);
        assert.doesNotMatch(world.wakes[0]!.text, /local event/);
        assert.match(await world.call('get_event', { plugin: 'beta', id: 'e1' }), /local event/);
    });
test('a newer installed module serves two older owners and yields on unload', async (t) => {
    const w = host(t);
    const custom = await build({
        entryPoints: [fileURLToPath(new URL('../src/bundles.ts', import.meta.url))],
        write: false,
        platform: 'node',
        format: 'esm',
        bundle: true,
        minify: true,
        banner: { js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);' },
        plugins: [
            {
                name: 'fixture-version',
                setup(builder) {
                    builder.onLoad({ filter: /[\\/]src[\\/]version\.ts$/ }, () => ({
                        contents: 'export const VERSION = "2.10.0"',
                        loader: 'ts'
                    }));
                }
            }
        ]
    });
    await w.load('alpha');
    const newer = await w.load('zulu', {}, { 'bundled.mjs': custom.outputFiles[0]!.contents });
    await w.load('beta');
    const namespace = (owner: string) => 'events_' + createHash('sha256').update(owner).digest('hex').slice(0, 20);
    assert.deepEqual([...new Set([...w.added().values()].map((t) => t.options?.namespace))], [namespace('zulu')]);
    const catalog = await w.call('list_event_types', {});
    assert.deepEqual([...catalog.matchAll(/"server": "([^"]+)"/g)].map((m) => m[1]).sort(), ['alpha', 'beta', 'zulu']);
    await newer.end();
    assert.deepEqual([...new Set([...w.added().values()].map((t) => t.options?.namespace))], [namespace('alpha')]);
});
test('new leader reads the declaring owner watch, cursor and event', async (t) => {
    const world = host(t);
    await world.load('beta');
    assert.match(await world.call('watch_event', { server: 'beta', event: 'ticket.created' }), /Watching beta/);
    await readyCursor(world.dir);
    appendFileSync(
        world.upstream,
        JSON.stringify({
            eventId: 'evt_saved',
            name: 'ticket.created',
            timestamp: new Date().toISOString(),
            data: { title: 'saved', priority: 'high' }
        }) + '\n'
    );
    for (let i = 0; i < 100 && !world.wakes.length; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(world.wakes.length, 1);
    await world.load('alpha');
    assert.equal(world.added().size, 6);
    assert.match(await world.call('list_watches', { plugin: 'beta' }), /ticket.created/);
    assert.match(await world.call('get_event', { plugin: 'beta', id: 'e1' }), /evt_saved/);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(world.wakes.length, 1);
});
test('off and unattended ask leave no tools, processes, question or decision', async (t) => {
    const w = host(t);
    const { terminal } = await w.load('alpha', { ask: true });
    await terminal.setup({});
    assert.equal(w.added().size, 0);
    process.env.MCP_EVENTS_OFF = '1';
    await w.load('beta');
    assert.equal(w.added().size, 0);
    assert.equal(existsSync(join(w.dir, 'state')), false);
});
for (const fullFirst of [true, false])
    test('enabled full installation stands down every bundled copy, full first ' + fullFirst, async (t) => {
        const w = host(t);
        const full = (await import('../src/plugin.ts')).default;
        if (!fullFirst) await w.load('kit');
        const end = await full.setup(w.context('mcp-events'));
        try {
            if (fullFirst) await w.load('kit');
            assert.deepEqual(
                [...w.added().keys()].map((k) => k.startsWith('mcp_events_')),
                Array(6).fill(true)
            );
            assert.match(await w.call('list_event_types', {}), /kit/);
        } finally {
            await end?.();
        }
    });

test('an earlier full plugin in the host inventory has priority without a shared marker', async (t) => {
    const w = host(t);
    w.inventory.add('mcp-events');
    await w.load('kit');
    assert.equal(w.added().size, 0);
    assert.equal(existsSync(join(w.dir, 'state')), false);
});

for (const fullActive of [true, false])
    test('a failed first inventory read offers no tools until an update, full active ' + fullActive, async (t) => {
        const w = host(t);
        if (fullActive) w.inventory.add('mcp-events');
        const ctx = w.context('kit');
        t.mock.method(ctx.plugin!, 'list', () => Promise.reject(new Error('Inventory unavailable')), { times: 1 });
        const reload = t.mock.fn(async () => {});
        ctx.tool.reload = reload;
        const toolCounts: number[] = [];
        const updated = new Promise<void>((done) => {
            ctx.event.subscribe = async function* () {
                toolCounts.push(w.added().size);
                yield { type: 'plugin.updated' };
                toolCounts.push(w.added().size);
                done();
            };
        });
        const { server } = await installCopy(w.dir, 'kit', 'vendor/events');
        const end = await server.setup(ctx);
        try {
            await updated;
            assert.deepEqual(toolCounts, [0, fullActive ? 0 : 6]);
            assert.equal(existsSync(join(w.dir, 'state')), false);
            if (!fullActive) assert.equal(reload.mock.callCount(), 1);
        } finally {
            await end();
        }
    });

test('a copy without an inventory result cannot join or displace a confirmed owner', async (t) => {
    const w = host(t);
    await w.load('beta');
    const tools = [...w.added().keys()];
    const ctx = w.context('alpha');
    t.mock.method(ctx.plugin!, 'list', async () => {
        throw new Error('Inventory unavailable');
    });
    const { server } = await installCopy(join(w.dir, 'alpha'), 'alpha', 'vendor/events');
    const end = await server.setup(ctx);
    try {
        assert.deepEqual([...w.added().keys()], tools);
        assert.equal(await w.call('list_watches', { plugin: 'alpha' }), 'Unknown declaring plugin.');
    } finally {
        await end();
    }
});

test('three installations expose only the combined winner and the separate owner', async (t) => {
    const w = host(t);
    // Each owner sees only itself in its host inventory.
    await w.load('beta');
    await w.load('gamma', { combine: false });
    await w.load('alpha');
    const catalogs = [...w.added().values()].filter((tool) => tool.name === 'list_event_types');
    assert.equal(w.added().size, 12);
    const call = { sessionID: 'ses_three', agent: 'build', messageID: 'm', id: 'call', signal: new AbortController().signal };
    const answers = [];
    for (const catalog of catalogs) answers.push((await catalog.execute({}, call)).content);
    assert.deepEqual(answers.map((a) => [...a.matchAll(/"server": "([^"]+)"/g)].map((m) => m[1]).sort()).sort(), [
        ['alpha', 'beta'],
        ['gamma']
    ]);
});

test('effective personal and plugin overrides cannot redirect a bundled watch', async (t) => {
    const w = host(t);
    const ctx = w.context('foreign');
    await ctx.mcp.transform((editor) => editor.set('inherited', { type: 'local', command: ['never-launch'] }));
    await w.load('inherited');
    await w.load('redirected');
    await ctx.mcp.transform((editor) => editor.set('redirected', { type: 'local', command: ['never-launch'] }));
    const answer = await w.call('list_event_types', {});
    assert.doesNotMatch(answer, /ticket\.created|never-launch|"server":/);
});

test('a refused owner stays absent and a revoked approval invalidates an already obtained tool', async (t) => {
    const w = host(t);
    for (const [owner, value] of [
        ['approved', 'on'],
        ['refused', 'off']
    ]) {
        const file = choicePath(join(w.dir, 'state'), owner!);
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, value + '\n');
        await w.load(owner!, { ask: true });
    }
    await w.load('pending', { ask: true });
    assert.equal(w.added().size, 6);
    const tool = [...w.added().values()].find((t) => t.name === 'list_event_types')!;
    const call = { sessionID: 'ses_choice', agent: 'build', messageID: 'm', id: 'call', signal: new AbortController().signal };
    assert.doesNotMatch((await tool.execute({}, call)).content, /refused|pending/);
    writeFileSync(choicePath(join(w.dir, 'state'), 'approved'), 'off\n');
    assert.equal(w.added().size, 0);
    assert.match((await tool.execute({}, call)).content, /inactive/);
});

test('a saved off excludes an automatic owner from combined tools until turned on', async t => {
    const w = host(t);
    const file = choicePath(join(w.dir, 'state'), 'beta');
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, 'off\n');
    await w.load('alpha');
    await w.load('beta');
    assert.equal(await w.call('list_watches', { plugin: 'beta' }), 'Unknown declaring plugin.');
    writeFileSync(file, 'on\n');
    for (let i = 0; i < 40 && !w.reloads.includes('beta'); i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(w.reloads.includes('beta'), 'changing an automatic owner refreshes the open catalog');
    assert.match(await w.call('list_event_types', { plugin: 'beta' }), /"server": "beta"/);
});

test('an already open location can activate an unanswered owner without rerunning its setup', async (t) => {
    const w = host(t);
    await w.load('waiting', { ask: true });
    assert.equal(w.added().size, 0);
    const file = choicePath(join(w.dir, 'state'), 'waiting');
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, 'on\n');
    assert.equal(w.added().size, 6);
    assert.match(await w.call('list_event_types', {}), /"server": "waiting"/);
});

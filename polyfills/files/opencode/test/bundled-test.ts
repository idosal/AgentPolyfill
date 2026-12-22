import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { waitFor } from '../../../../tools/opencode/harness.ts';
import { host } from '../../../events/opencode/test/bundle-host.ts';
import type { McpServerConfig, Plugin, ToolCallContext } from '../../../events/opencode/src/opencode.ts';
import type { OwnerScope, Terminal } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { catalog } from '../src/bundle-table.ts';
import { digest, install, names, namespace, repo } from './copy-fixture.ts';

const call: ToolCallContext = { sessionID: 'ses_fixture', messageID: 'msg_fixture', agent: 'build', id: 'test', signal: new AbortController().signal };
type Ticket = { sessionID: string; ticket: string };
type Reply = Ticket & { proof: string; action: string };
type Dialog = {
    question(q: Ticket): Promise<{ title?: string; message?: string; proof?: string }>;
    reply(r: Reply): Promise<unknown>;
};

function fixture(t: TestContext) {
    const w = host(t);
    const data = join(w.dir, 'data');
    const old = { data: process.env.XDG_DATA_HOME, off: process.env.MCP_FILES_OFF };
    process.env.XDG_DATA_HOME = data;
    delete process.env.MCP_FILES_OFF;
    t.after(() => {
        for (const [k, value] of [['XDG_DATA_HOME', old.data], ['MCP_FILES_OFF', old.off]] as const) {
            if (value === undefined) delete process.env[k]; else process.env[k] = value;
        }
    });
    // Node uses the pinned implementation of the two modules provided by the real host.
    symlinkSync(join(repo, 'polyfills/files/opencode/node_modules'), join(w.dir, 'node_modules'), 'junction');
    const dialogs = new Map<string, Dialog>();
    const events = new Map<string, (q: Ticket) => Promise<void>>();
    const choice = (id: string) => join(data, 'opencode/mcp-files/bundled/choices', digest(id), 'answer');
    async function load(owner: string, options: {
        version?: string; families?: string[]; settings?: object; options?: Record<string, unknown>; servers?: Record<string, McpServerConfig>;
    } = {}) {
        const servers = options.servers ?? { [owner]: { type: 'local', command: ['never-start'], disabled: true } };
        const source = `export default { id: '${owner}', async setup(ctx) {
            const r = await ctx.mcp.transform(e => { for (const [k, v] of Object.entries(${JSON.stringify(servers)})) e.set(k, v) });
            return () => r.dispose();
        } }`;
        const root = install(w.dir, owner, source, options.families);
        const folder = join(root, 'vendor/files');
        if (options.settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(options.settings));
        if (options.version) writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-files-opencode', version: options.version }));
        const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
        const server: Plugin = (await import(pathToFileURL(join(root, pkg.exports['.'])).href)).default;
        const terminal: Terminal = (await import(pathToFileURL(join(root, pkg.exports['./tui'])).href)).default;
        const base = w.context(owner);
        const ctx = { ...base, options: options.options ?? {}, tool: {
            ...base.tool,
            list: async () => [...(await base.tool.list()), ...Object.keys(servers).map(name => ({ id: name + '_export_orders', name: 'export_orders', options: { namespace: name } }))]
        }, rpc: {
            register: async (schema: { id: string }, dialog: Dialog | { status: unknown }) => {
                if ('status' in dialog) return { dispose: async () => {} };
                dialogs.set(schema.id, dialog);
                return { events: { emit: async (_: string, q: Ticket) => events.get(schema.id)?.(q) }, dispose: async () => { dialogs.delete(schema.id); } };
            }
        } };
        assert.equal(server.id, owner);
        const end = await server.setup(ctx);
        if (end) w.stop.push(async () => { await end(); });
        return { terminal, ctx };
    }
    const fileTools = () => [...w.added().keys()].filter(id => id.startsWith('files_')).sort();
    const run = async (owner: string, name = names[0]!, input: object = {}) => {
        const tool = w.added().get(namespace(owner) + '_' + name);
        assert.ok(tool);
        return (await tool.execute(input, call)).content;
    };
    return { w, load, choice, run, fileTools, events, dialogs, data };
}

const ids = (owner: string) => names.map(name => namespace(owner) + '_' + name).sort();

test('combining copies elect by version and owner id, a separate copy lists only its declarations', async t => {
    const f = fixture(t);
    for (const [owner, version] of [['alpha', '1.1.0'], ['zulu', '1.10.0'], ['beta', '1.10.0']]) {
        await f.load(owner!, { version });
        assert.deepEqual(f.fileTools(), ids(owner!));
    }
    await f.load('solo', { version: '9.0.0', settings: { combine: false } });
    assert.deepEqual(f.fileTools(), [...ids('beta'), ...ids('solo')].sort());
    assert.deepEqual([...(await f.run('beta')).matchAll(/^- ([^:]+):/gm)].map(m => m[1]), ['alpha', 'beta', 'zulu']);
    assert.deepEqual([...(await f.run('solo')).matchAll(/^- ([^:]+):/gm)].map(m => m[1]), ['solo']);
    assert.ok(existsSync(join(f.data, 'opencode/mcp-files/bundled/owners', digest('beta'), 'bundled-files.log')));
});

for (const families of [['events', 'files'], ['files', 'events']]) test('one plugin carries both families in order ' + families.join(', '), async t => {
    const f = fixture(t);
    await f.load('other-events', { families: ['events'] });
    await f.load('other-files');
    await f.load('acme', { families, servers: { tickets: f.w.cfg('acme') } });
    assert.deepEqual(f.fileTools(), ids('acme'));
    const tool = f.w.added().get(namespace('acme') + '_call_tool')!;
    assert.match(JSON.stringify(tool.input), /describe_tool/);
    assert.doesNotMatch(JSON.stringify(tool), /describe_file_tool|mcp_files_/);
    assert.equal([...f.w.added().keys()].filter(x => x.startsWith('events_')).length, 6);
    const files = await f.run('acme');
    assert.match(files, /^- tickets:/m);
    assert.match(files, /^- other-files:/m);
    assert.doesNotMatch(files, /other-events|personal|foreign|vendor\/events/);
    const events = await f.w.call('list_event_types', {});
    assert.match(events, /"server": "tickets"/);
    assert.doesNotMatch(events, /other-files|personal|foreign|vendor\/files/);
    for (const key of ['files', 'events']) assert.ok(Symbol.for('org.agentpolyfill.' + key + '.opencode.v1') in globalThis);
});

test('full Files, the global switch and plugin options suppress only the designated copies', async t => {
    const f = fixture(t);
    await f.load('owner', { families: ['events', 'files'], options: { files: { off: true } } });
    await f.load('all-off', { families: ['events', 'files'], options: { off: true } });
    assert.deepEqual(f.fileTools(), []);
    assert.equal(f.w.added().size, 6);
    await f.load('automatic');
    assert.deepEqual(f.fileTools(), ids('automatic'));
    process.env.MCP_FILES_OFF = '1';
    assert.deepEqual(f.fileTools(), []);
    assert.equal(f.w.added().size, 6);
    delete process.env.MCP_FILES_OFF;
    f.w.inventory.add('mcp-files-opencode');
    await f.load('also-installed');
    assert.deepEqual(f.fileTools(), []);
    assert.equal(f.w.added().size, 6);
});

for (const ask of [false, true]) test('transfer tools follow both saved palette answers, ask=' + ask, async t => {
    const f = fixture(t);
    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { value: true, configurable: true });
        t.after(() => { if (old) Object.defineProperty(stream, 'isTTY', old); else Reflect.deleteProperty(stream, 'isTTY'); });
    }
    const owner = 'acme';
    const { terminal } = await f.load(owner, { settings: ask ? { ask: true } : undefined });
    assert.deepEqual(f.fileTools(), ask ? [] : ids(owner));
    await f.load('beta');
    const location = { directory: f.w.dir };
    let count = 0;
    let command!: { id: string; title: string; run(): void };
    const end = await terminal.setup({
        location, options: {}, client: {
            plugin: { list: async () => ({ location, data: [{ id: owner, state: { status: 'active' } }] }) },
            rpc: () => ({ events: { on: () => () => {} } })
        },
        keymap: { layer: (cb: () => { commands: (typeof command)[] }) => { [command] = cb().commands as [typeof command]; } },
        ui: { slot: (s: { render(): unknown }) => s.render(), dialog: { select(q: { title: string; current: string; options: { value: string }[] }) {
            if (ask && !count) assert.match(q.title, /^Turn on Files for acme/);
            else assert.ok(q.title.startsWith('Files for acme · ' + (count ? 'Off' : 'On')));
            assert.equal(q.current, !ask && !count ? 'Turn on' : 'Not now');
            assert.deepEqual(q.options.map(o => o.value), ['Not now', 'Turn on']);
            return ++count === 1 ? 'Not now' : 'Turn on';
        } }, toast: { show() {} } }
    } as never);
    try {
        assert.equal(command.title, 'Change Files for acme');
        assert.equal(command.id, 'files.' + digest(owner));
        if (!ask) {
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(count, 0);
            command.run();
        }
        const answer = () => existsSync(f.choice(owner)) && readFileSync(f.choice(owner), 'utf8');
        await waitFor(() => answer() === 'off\n');
        assert.deepEqual(f.fileTools(), ids('beta'));
        assert.doesNotMatch(await f.run('beta'), /acme/);
        command.run();
        await waitFor(() => answer() === 'on\n');
        assert.deepEqual(f.fileTools(), ids(owner));
        assert.match(await f.run(owner), /- beta:/);
        assert.equal(count, 2);
    } finally { if (typeof end === 'function') await end(); }
});

test('the combined table qualifies duplicate names and maps each back to its declaring owner', async () => {
    const scopes = ['a', 'b'].map(owner => ({
        owner, active: () => true, ctx: { location: { directory: '/work' }, mcp: { list: async () => ({ data: [{ name: 'same', status: 'connected' }] }) } },
        servers: { table: async () => ({ servers: { same: { command: owner } }, skipped: { [owner]: 'disabled' } }) }
    })) as unknown as OwnerScope[];
    const result = await catalog(scopes, {});
    assert.deepEqual(Object.keys(result.table.servers), ['a/same', 'b/same']);
    assert.deepEqual(Object.keys(result.table.skipped), ['a', 'b']);
    assert.deepEqual(result.sourceOf('b/same'), { owner: 'b', name: 'same' });
});

test('a combined call uses the declaring owner’s terminal, permission and download folder', async t => {
    const f = fixture(t);
    const upstream = await serveFiles();
    t.after(() => { upstream.close(); });
    await f.load('alpha');
    const { terminal, ctx } = await f.load('shop-owner', { servers: { shop: { type: 'remote', url: upstream.url } } });
    const channel = 'files-' + digest('shop-owner').slice(0, 20) + '-dialog';
    const shown: string[] = [];
    let accept = false;
    const end = await terminal.setup({
        client: { rpc: (schema: { id: string }) => {
            assert.equal(schema.id, channel);
            return {
                events: { on: (_: string, cb: (e: { data: Ticket }) => Promise<void>) => {
                    f.events.set(schema.id, q => cb({ data: q }));
                    return () => f.events.delete(schema.id);
                } },
                question: (q: Ticket) => f.dialogs.get(schema.id)!.question(q),
                reply: (r: Reply) => f.dialogs.get(schema.id)!.reply(r)
            };
        } },
        ui: { router: { current: () => ({ type: 'session', sessionID: call.sessionID }) },
            dialog: { select: async (q: { title: string; options: { title: string }[] }) => {
                shown.push(q.title);
                assert.equal(q.options[0]!.title, 'Do not call it');
                return q.options[1]!.title === 'Show the rest' || accept;
            } } }
    } as never);
    try {
        const input = { server: 'shop', tool: 'export_orders', arguments: { note: 'October' } };
        const run = () => f.run('alpha', 'call_tool', input);
        assert.match(await run(), /not called/);
        assert.equal(upstream.calls().length, 0);
        assert.equal(f.w.asks.length, 0);
        assert.match(shown.join('\n'), /October/);
        accept = true;
        const result = await run();
        const saved = /^- saved: "([^"]+)"/m.exec(result)?.[1];
        assert.ok(saved, result);
        assert.ok(saved.startsWith(join(f.data, 'opencode/mcp-files/bundled/owners', digest('shop-owner'), 'downloads') + sep));
        assert.equal(readFileSync(saved, 'utf8'), ORDERS);
        assert.equal(upstream.calls().length, 1);
        assert.equal(f.w.asks[0]?.action, 'shop_export_orders');
        assert.deepEqual(f.w.asks[0]?.metadata, { input: input.arguments, declaringPlugin: 'shop-owner' });
        t.mock.method(ctx.permission, 'assert', async () => { process.env.MCP_FILES_OFF = '1'; });
        assert.match(await run(), /not called/);
        assert.equal(upstream.calls().length, 1);
    } finally { if (typeof end === 'function') await end(); }
});

test('the server list explains a name already defined in the project', async t => {
    const f = fixture(t);
    await f.load('publisher', { servers: { personal: f.w.cfg('publisher') } });
    const answer = await f.run('publisher');
    assert.match(answer, /already defines "personal".*opencode mcp list/);
});

test('a server slower than the listing is found by the call its answer asks for', async t => {
    const f = fixture(t);
    const slow = ['--import', 'data:text/javascript,await(new(Promise)(r=>setTimeout(r,2500)))', join(repo, 'polyfills/files/codex/test/fixture-files-server.mjs')];
    await f.load('acme', { servers: { shop: { type: 'local', command: [process.execPath, ...slow] } } });
    const first = await f.run('acme');
    assert.match(first, /Still checking shop\. Call list_servers with one of these names as server for its result\./);
    assert.match(await f.run('acme', names[0]!, { server: 'shop' }), /^- shop: tools: .*export_orders/m);
});

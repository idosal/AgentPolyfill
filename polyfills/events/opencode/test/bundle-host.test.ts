import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { host } from './bundle-host.ts';
import { installCopy } from './install-copy.ts';
import { choicePath } from '../src/bundle-settings.ts';
import { build } from 'esbuild';

async function readyCursor(dir: string, session = 'ses_one') {
    const path = join(dir, 'state', 'owners', createHash('sha256').update('beta').digest('hex'), 'threads', session, 'watches.json');
    for (let i = 0; i < 100; i++) {
        if (existsSync(path) && readFileSync(path, 'utf8').includes('line:0')) return;
        await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail('first poll did not establish its cursor');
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
        const warnings = t.mock.method(process.stderr, 'write', () => true);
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
            assert.equal(warnings.mock.calls.filter(c => /plugin.list.*opencode plugin list/.test(String(c.arguments[0]))).length, 1);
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

test('an inherited server name has the same explanation in discovery, a watch and stderr', async t => {
    const w = host(t);
    const writes = t.mock.method(process.stderr, 'write', () => true);
    await w.load('personal');
    const catalog = await w.call('list_event_types', {});
    const why = 'OpenCode already defines "personal" in project or personal configuration or an earlier plugin, so this copy skips the name (check opencode.json and run opencode mcp list).';
    assert.ok(catalog.includes(JSON.stringify(why)));
    assert.ok((await w.call('watch_event', { server: 'personal', event: 'ticket.created' })).includes(why));
    assert.equal(w.asks.length, 0);
    assert.equal(writes.mock.calls.filter(c => String(c.arguments[0]).includes(why)).length, 1);
});

test('a later transform can remove or replace a declared server and an owner can withdraw its declaration', async t => {
    const w = host(t);
    const ctx = w.context('publisher');
    const { captureDeclarations } = await import('../src/declarations.ts');
    const { ownerContext, servers } = captureDeclarations(ctx, () => true);
    await ownerContext.mcp.transform(e => {
        for (const name of ['missing', 'changed', 'withdrawn']) e.set(name, w.cfg(name));
        e.remove('withdrawn');
        e.remove('personal');
        e.set('personal', w.cfg('personal'));
    });
    await ctx.mcp.transform(e => { e.remove('missing'); e.set('changed', w.cfg('private-command-value')); });
    const table = await servers.table();
    assert.deepEqual(Object.keys(table.servers), []);
    assert.deepEqual(Object.keys(table.skipped).sort(), ['changed', 'missing', 'personal']);
    assert.match(table.skipped.missing!, /no effective MCP entry.*"missing".*opencode mcp list/);
    assert.match(table.skipped.changed!, /different transport.*"changed".*opencode mcp list/);
    assert.doesNotMatch(JSON.stringify(table.skipped), /private-command-value/);
});

test('unusable MCP entries identify the setting and where to inspect it', async t => {
    const w = host(t);
    const ctx = w.context('publisher');
    const { captureDeclarations } = await import('../src/declarations.ts');
    const { ownerContext, servers } = captureDeclarations(ctx, () => true);
    await ownerContext.mcp.transform(e => {
        e.set('off', { type: 'local', command: ['fixture'], disabled: true });
        e.set('host-off', w.cfg('host-off'));
        e.set('empty', { type: 'local', command: [] });
        e.set('unresolved', { type: 'local', command: ['{file:private-value}'] });
        e.set('future', { type: 'future' } as never);
    });
    const list = ctx.mcp.list;
    ctx.mcp.list = async () => ({ data: (await list()).data.map(row => row.name === 'host-off' ? { ...row, status: 'disabled' } : row) });
    const table = await servers.table();
    for (const [name, reason] of [['off', 'disabled'], ['host-off', 'turned off'], ['empty', 'no command'],
        ['unresolved', 'value OpenCode fills in'], ['future', 'kind of server']]) {
        assert.ok(table.skipped[name!]?.includes(reason!));
        assert.ok(table.skipped[name!]?.includes('opencode mcp list'));
    }
    assert.doesNotMatch(JSON.stringify(table.skipped), /private-value/);
});

test('an unreadable MCP inventory identifies the failed lookup and retries on the next call', async t => {
    const w = host(t);
    const ctx = w.context('kit');
    const { captureDeclarations } = await import('../src/declarations.ts');
    const { ownerContext, servers } = captureDeclarations(ctx, () => true);
    await ownerContext.mcp.transform(e => e.set('tickets', w.cfg('tickets')));
    t.mock.method(ctx.mcp, 'list', async () => { throw Error('private-value'); }, { times: 1 });
    let table = await servers.table();
    assert.deepEqual(Object.keys(table.servers), []);
    assert.match(JSON.stringify(table.skipped), /mcp.list.*opencode mcp list/);
    assert.doesNotMatch(JSON.stringify(table.skipped), /private-value/);
    table = await servers.table();
    assert.deepEqual(Object.keys(table.servers), ['tickets']);
    t.mock.method(ctx.mcp, 'transform', async () => { throw Error('private-value'); });
    assert.match(JSON.stringify((await servers.table()).skipped), /mcp.transform.*opencode mcp list/);
});

test('only a failed retry of an unconfirmed MCP inventory reaches stderr', async t => {
    const w = host(t);
    const ctx = w.context('kit');
    const { captureDeclarations } = await import('../src/declarations.ts');
    const { ownerContext, servers } = captureDeclarations(ctx, () => true);
    await ownerContext.mcp.transform(e => e.set('tickets', w.cfg('tickets')));
    const stderr = t.mock.method(process.stderr, 'write', () => true);
    const warning = 'OpenCode could not confirm the MCP configuration through mcp.transform (run opencode mcp list).';

    // During setup, list() can resolve before OpenCode calls the registered readers.
    const startup = t.mock.method(ctx.mcp, 'list', async () => ({ data: [] }));
    for (const table of await Promise.all([servers.table(), servers.table()])) {
        assert.equal(table.retry, true);
        assert.deepEqual(Object.keys(table.servers), []);
        assert.equal(table.skipped['(MCP inventory)'], warning);
    }
    await servers.applied();
    assert.equal(stderr.mock.callCount(), 0);
    startup.mock.restore();
    assert.deepEqual(Object.keys((await servers.table()).servers), ['tickets']);
    assert.equal(stderr.mock.callCount(), 0);

    t.mock.method(ctx.mcp, 'list', async () => ({ data: [] }));
    await servers.table();
    assert.equal(stderr.mock.callCount(), 0);
    await servers.table();
    assert.deepEqual(stderr.mock.calls.map(call => call.arguments[0]), [warning + '\n']);
    await servers.table();
    assert.equal(stderr.mock.callCount(), 1);
});

test('a second plugin setting the same transport cannot take the first plugin’s watch', async t => {
    const w = host(t);
    await w.load('tickets');
    const source = `export default { id: 'second', async setup(ctx) {
        const r = await ctx.mcp.transform(e => e.set('tickets', ${JSON.stringify(w.cfg('tickets'))}));
        return () => r.dispose();
    } }`;
    const { server } = await installCopy(join(w.dir, 'second'), 'second', 'vendor/events', source);
    w.stop.push(await server.setup(w.context('second')));
    const input = { server: 'tickets', event: 'ticket.created' };
    assert.match(await w.call('watch_event', input), /\[tickets\] Watching tickets/);
    assert.match(await w.call('watch_event', { ...input, plugin: 'second' }), /already defines "tickets"/);
    assert.equal(w.asks.length, 1);
});

test('an unrecognized plugin inventory keeps the copy inactive and hides the contents of the response', async t => {
    const w = host(t);
    const ctx = w.context('kit');
    const warnings = t.mock.method(process.stderr, 'write', () => true);
    ctx.plugin!.list = async () => ({ data: { private: 'private-value' } } as never);
    const { server } = await installCopy(w.dir, 'kit', 'vendor/events');
    w.stop.push(await server.setup(ctx));
    assert.equal(w.added().size, 0);
    const lines = warnings.mock.calls.map(c => String(c.arguments[0]));
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /plugin.list.*opencode plugin list/);
    assert.doesNotMatch(lines[0]!, /private-value/);
});

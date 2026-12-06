import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FilesApp, mergeServerTables, PLUGIN, type CallContext, type Identity } from '../../core/src/app.ts';
import { FilesConnection } from '../../core/src/connection.ts';
import { safeName } from '../../core/src/names.ts';
import { openLog, settings } from '../../core/src/settings.ts';
import { FILES_EXTENSION } from '../../core/src/targets.ts';
import { ORDERS, serveFiles } from './fixture-files-server.mjs';
import { httpServer, temp } from './harness.ts';

const options = { host: 'Codex', clientInfo: { name: 'catalog-files', version: '1' }, ownCheck: () => 'Codex asks here.', table: { servers: {}, skipped: {} } };
const accept: CallContext = { meta: {}, revision: '2025-11-25', ask: async () => ({ action: 'accept', content: { decision: 'call' } }) };

test('the default tool definitions, instructions, file names and state paths are byte-for-byte compatible', async () => {
    const base = temp();
    const log = openLog(base);
    const given = settings({}, base, log);
    const app = new FilesApp({ ...options, ...given });
    const digest = (s: string) => createHash('sha256').update(s).digest('hex');
    assert.equal(PLUGIN, 'mcp-files');
    assert.equal(digest(JSON.stringify(app.tools())), '12888342cbede65717a3c502eeb03d5bf47c39c33e093d1abc7bc496f4dc93ca');
    assert.equal(digest(app.instructions()), '47e0316ed26670f424672c3e38ca42ee49948313acbe3cfad8be0f913744b34a');
    assert.equal(given.downloads, join(base, 'downloads'));
    assert.equal(safeName(undefined), 'file');
    log('one line');
    assert.match(readFileSync(join(base, 'mcp-files.log'), 'utf8'), / one line\n$/);
    assert.equal((await app.call('other', {}, accept)).text, 'mcp-files has no tool by that name.');
    assert.equal(new FilesApp({ ...options, ...given, off: true }).instructions(), 'mcp-files is installed but turned off (MCP_FILES_OFF=1).');
    app.declared({ extensions: { [FILES_EXTENSION]: { download: {} } } }, 'initialize');
    assert.equal(app.instructions(), 'mcp-files stands down: Codex takes files from MCP servers itself (initialize).');
    await app.stop();
});

test('a copy names its tools and approval, saves and logs under its state base, and serves only its table', async (t) => {
    const fixture = await serveFiles();
    t.after(() => { fixture.close(); });
    const unlisted = await serveFiles();
    t.after(() => { unlisted.close(); });
    const home = temp();
    writeFileSync(join(home, 'config.toml'), httpServer(unlisted.url, '', 'personal'));
    const previous = process.env.CODEX_HOME;
    process.env.CODEX_HOME = home;
    t.after(() => { if (previous === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previous; });
    const full = join(home, PLUGIN);
    mkdirSync(full);
    writeFileSync(join(full, 'mcp-files.log'), 'full polyfill\n');
    const identity = {
        stateBase: join(home, 'bundled-files', 'catalog'), displayName: 'the Files copy in catalog',
        logBaseName: 'catalog-transfers', downloadsFolder: 'received',
        toolNames: { list: 'catalog_list', describe: 'catalog_describe', call: 'catalog_call' }
    } satisfies Identity;
    const table = { servers: { orders: { url: fixture.url } }, skipped: { paused: 'disabled' } };
    const app = new FilesApp({ ...options, identity, table });
    t.after(() => app.stop());
    assert.deepEqual(app.tools().map(tool => tool.name), Object.values(identity.toolNames));
    assert.match(app.instructions(), /^the Files copy in catalog lets Codex/);
    assert.match(app.instructions(), /catalog_list says.*Use catalog_call/);
    assert.doesNotMatch(JSON.stringify(app.tools()) + app.instructions(), /mcp-files|list_file_servers|describe_file_tool|call_file_tool/);
    assert.match((await app.call('catalog_list', {}, accept)).text, /orders: tools:.*\n\nOther servers:\n- paused: left alone: disabled$/s);
    assert.match((await app.call('catalog_call', { server: 'personal' }, accept)).text, /No server named "personal".*catalog_list/);
    assert.deepEqual(unlisted.log, []);
    assert.equal((await app.call('call_file_tool', {}, accept)).text, 'the Files copy in catalog has no tool by that name.');
    assert.match((await app.call('catalog_describe', { server: 'orders', tool: 'convert' }, accept)).text, /the Files copy in catalog only receives files/);
    const ask = t.mock.fn(accept.ask);
    const answer = await app.call('catalog_call', { server: 'orders', tool: 'export_orders' }, { ...accept, ask });
    assert.match(ask.mock.calls[0]!.arguments[0], /the Files copy in catalog calls this tool itself/);
    const dir = join(identity.stateBase, 'received');
    const folders = readdirSync(dir);
    assert.equal(folders.length, 1);
    const saved = join(dir, folders[0]!, 'orders.csv');
    assert.ok(answer.text.includes(saved));
    assert.equal(readFileSync(saved, 'utf8'), ORDERS);
    assert.deepEqual(readdirSync(identity.stateBase).sort(), ['catalog-transfers.log', 'received']);
    assert.match(readFileSync(join(identity.stateBase, 'catalog-transfers.log'), 'utf8'), /export_orders returned 1 file\(s\); 1 saved/);
    assert.deepEqual(readdirSync(full), ['mcp-files.log']);
    assert.equal(readFileSync(join(full, 'mcp-files.log'), 'utf8'), 'full polyfill\n');
    assert.equal(new FilesApp({ ...options, identity, off: true }).instructions(), 'the Files copy in catalog is installed but turned off (MCP_FILES_OFF=1).');
    app.declared({ extensions: { [FILES_EXTENSION]: { download: {} } } }, 'initialize');
    assert.match(app.instructions(), /^the Files copy in catalog stands down:/);
});

test('an embedded resource hides a secret address under the app identity and unnamed downloads use its fallback', async (t) => {
    const f = await serveFiles();
    t.after(() => { f.close(); });
    t.mock.method(FilesConnection.prototype, 'callTool', async () => ({
        content: [{ type: 'resource', resource: { uri: 'urn:secret', text: 'file' } }],
        _meta: { [FILES_EXTENSION]: { downloads: [{ path: '/downloads/orders', credentials: 'omit', mimeType: 'text/csv', size: ORDERS.length }] } }
    }));
    for (const [identity, uri] of [
        [{}, 'urn:mcp-files:address-left-out'],
        [{ displayName: 'Files in catalog' }, 'urn:agentpolyfill:files:Files%20in%20catalog:address-left-out'],
        [{ fallbackFileName: 'untitled.csv', redactedResourceUri: 'urn:catalog:hidden' }, 'urn:catalog:hidden']
    ] as const) {
        const app = new FilesApp({ ...options, identity, table: { servers: { orders: { url: f.url } }, skipped: {} }, downloads: temp(), memory: { targets: ['urn:secret'] } });
        t.after(() => app.stop());
        const answer = await app.call('call_file_tool', { server: 'orders', tool: 'export_orders' }, accept);
        assert.deepEqual(answer.content?.[0]?.resource, { uri, text: 'file' });
        const saved = answer.text.match(/^- saved: "([^"]+)"/m)?.[1];
        assert.ok(saved?.endsWith('/' + ('fallbackFileName' in identity ? identity.fallbackFileName : 'file')));
        assert.equal(readFileSync(saved!, 'utf8'), ORDERS);
    }
});

test('combining tables preserves exact names, skipped reasons, server policies and the source of each name', () => {
    const config = { command: 'orders', disabledTools: ['export_orders'] };
    const members: Parameters<typeof mergeServerTables>[0] = [
        { owner: 'one', table: { servers: { shop: config, Shop: config, ['__proto__']: config }, skipped: { asleep: 'paused' } } },
        { owner: 'two', table: { servers: { asleep: config, 'other/report': config }, skipped: { shop: 'disabled' } } }
    ];
    const { table, sourceOf } = mergeServerTables(members);
    assert.deepEqual(Object.keys(table.servers), ['one/shop', 'Shop', '__proto__', 'two/asleep', 'other/report']);
    assert.deepEqual(Object.entries(table.skipped), [['one/asleep', 'paused'], ['two/shop', 'disabled']]);
    assert.equal(table.servers['one/shop'], config);
    assert.deepEqual(sourceOf('two/shop'), { owner: 'two', name: 'shop' });
    assert.deepEqual(sourceOf('one/asleep'), { owner: 'one', name: 'asleep' });
    assert.deepEqual(sourceOf('Shop'), { owner: 'one', name: 'Shop' });
    assert.deepEqual(sourceOf('__proto__'), { owner: 'one', name: '__proto__' });
    assert.deepEqual(sourceOf('other/report'), { owner: 'two', name: 'other/report' });
    assert.equal(sourceOf('shop'), undefined);
    assert.equal(sourceOf('constructor'), undefined);
    assert.deepEqual(mergeServerTables(members).table, table);
    assert.deepEqual(Object.keys(mergeServerTables([]).table.servers), []);
    const ambiguous = { owner: 'three', table: { servers: { 'one/shop': config }, skipped: {} } };
    assert.throws(() => mergeServerTables([...members, ambiguous]), /Ambiguous Files server name "one\/shop"/);
});

test('a call on a repeated name reaches the selected owner and uses the tool rules for that server', async (t) => {
    const first = await serveFiles();
    const second = await serveFiles();
    t.after(() => { first.close(); second.close(); });
    const { table, sourceOf } = mergeServerTables([
        { owner: 'one', table: { servers: { shop: { url: first.url, disabledTools: ['plain'] } }, skipped: {} } },
        { owner: 'two', table: { servers: { shop: { url: second.url } }, skipped: {} } }
    ]);
    const app = new FilesApp({ ...options, table, downloads: temp() });
    t.after(() => app.stop());
    const ask = t.mock.fn(accept.ask);
    const ctx = { ...accept, ask, serverAllowed: (server: string) => sourceOf(server)?.owner === 'two' };
    const call = (server: string) => app.call('call_file_tool', { server, tool: 'plain' }, ctx);
    assert.equal((await call('shop')).isError, true);
    assert.equal((await call('one/shop')).isError, true);
    assert.equal(ask.mock.callCount(), 0);
    assert.match((await call('two/shop')).text, /plain on two\/shop answered/);
    assert.equal(ask.mock.callCount(), 1);
    assert.equal(first.calls().length, 0);
    assert.equal(second.calls().length, 1);
});

test('settings passes one copy identity through while honoring the chosen download directory', async () => {
    const stateBase = temp();
    const identity = { displayName: 'Files in catalog', stateBase, downloadsFolder: 'received', logBaseName: 'transfers' };
    assert.equal(settings({}, identity).downloads, join(stateBase, 'received'));
    const destination = temp();
    const given = settings({ MCP_FILES_DIR: destination, MCP_FILES_ORIGINS: 'invalid' }, identity);
    assert.equal(given.downloads, destination);
    assert.match(readFileSync(join(stateBase, 'transfers.log'), 'utf8'), /MCP_FILES_ORIGINS/);
    const app = new FilesApp({ ...options, ...given });
    assert.match(app.instructions(), /^Files in catalog lets Codex/);
    await app.stop();
});

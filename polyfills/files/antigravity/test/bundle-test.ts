import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { adapter, call, client, gate, hook, install, json, names, write } from './bundle-fixture.mjs';

type Row = ReturnType<typeof install>;
function rig(t: TestContext) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-files-bundle-')));
    const clients: Awaited<ReturnType<typeof client>>[] = [];
    t.after(async () => {
        try { for (const c of clients.reverse()) await c.close(); }
        finally { rmSync(home, { recursive: true, force: true }); }
    });
    const config = join(home, '.gemini/config'), state = join(home, '.gemini/agentpolyfill/mcp-files');
    const bin = join(home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\nexec /bin/cat "$HOME/rows"\n', { mode: 0o700 });
    const env = { PATH: bin + ':' + dirname(process.execPath) + ':/usr/bin:/bin', HOME: home };
    const rows: Row[] = [];
    function add(name: string, options?: Parameters<typeof install>[2]) {
        const row = install(join(config, 'plugins', name), name, options);
        rows.push(row);
        write(join(home, 'rows'), rows);
        return row;
    }
    const change = (row: Row, value: string) => execFileSync(process.execPath, [join(row.path, 'lib/files/server.mjs'), '--choice', value], { env, encoding: 'utf8' });
    async function connect(row: Row, key = 'fi', launch: NodeJS.ProcessEnv = env) {
        const c = await client(row, launch, key, 'cli');
        clients.push(c);
        return c;
    }
    return { home, config, state, add, env, change, connect, id: randomUUID() };
}

test('the Files manifest registers its own eager names, gates, license and version', () => {
    const m = json(join(adapter, 'bundle-manifest.json')), e = m.entry.json;
    assert.equal(m.extension, 'files');
    assert.equal(m.folder, 'lib/files');
    assert.deepEqual(Object.keys(e), ['mcp_config.json', 'hooks.json']);
    const server = e['mcp_config.json'].mcpServers.fi;
    assert.deepEqual(server.args, ['${PLUGIN_ROOT}/{folder}/server.mjs', '--agentpolyfill-files-bundle']);
    assert.deepEqual(Object.keys(server.tools), [...names, 'enable']);
    const hooks = e['hooks.json']['{owner}-files'];
    assert.deepEqual(Object.keys(hooks), ['PreToolUse', 'SessionStart', 'PreInvocation', 'Stop']);
    assert.deepEqual(json(join(adapter, 'version.json')), { name: 'mcp-files-antigravity', version: json(join(adapter, 'package.json')).version });
    assert.equal(m.version, json(join(adapter, 'version.json')).version);
    assert.deepEqual(m.files.map((f: { to: string }) => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'server.mjs', 'version.json']);
    for (const f of m.files) assert.equal(f.sha256, createHash('sha256').update(readFileSync(join(adapter, f.from))).digest('hex'));
    assert.deepEqual(readFileSync(join(adapter, 'LICENSE')), readFileSync(join(adapter, '../../../LICENSE')));
});

test('Files and Events serve the owner, exclude both launchers, and honor family-specific choices', async t => {
    const w = rig(t), a = w.add('alpha', { events: true });
    copyFileSync(join(adapter, '../../events/claude-code/test/fixture-events-server.ts'), join(a.path, 'feed.ts'));
    writeFileSync(join(a.path, 'updates'), '');
    const file = join(a.path, 'mcp_config.json'), data = json(file);
    data.mcpServers.feed = { command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/feed.ts'],
        env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/updates', FIXTURE_TICKET_DELIVERY: 'push' } };
    write(file, data);
    a.mcpServers.push('feed');
    const personal = { personal: { command: 'unavailable' } };
    write(join(w.config, 'mcp_config.json'), { mcpServers: personal });
    w.add('outsider', { files: false });
    const overrides = join(w.home, 'other.json');
    write(overrides, { mcpServers: { outside: { command: 'unavailable' } } });
    const f = await w.connect(a, 'fi', { ...w.env, MCP_FILES_CONFIG: overrides });
    assert.deepEqual(await f.tools(), names);
    const list = await call(f, a, w.env, w.id, names[0]!);
    assert.match(list, /- orders: tools:.*export_orders/);
    assert.doesNotMatch(list, /personal|outsider|outside|alpha_|- fi:|- ev:/);
    assert.match(await call(f, a, w.env, w.id, names[1]!, { server: 'orders', tool: 'export_orders' }), /fixture: export_orders/);
    const events = await w.connect(a, 'ev');
    assert.equal((await events.tools()).length, 6);
    const catalog = await events.call('list_event_types', {}, w.id);
    assert.match(catalog, /alpha_feed/);
    assert.doesNotMatch(catalog, /alpha_ev\b|alpha_fi\b|outsider|personal/);
    assert.match(w.change(a, 'off'), /Files is off for alpha/);
    assert.deepEqual(await f.tools(), []);
    assert.equal((await events.tools()).length, 6);
    w.change(a, 'reset');
    assert.deepEqual(await f.tools(), names);
    write(join(w.state, 'settings.json'), { MCP_FILES_OFF: '1' });
    assert.deepEqual(await f.tools(), []);
    assert.equal((await events.tools()).length, 6);
    write(join(w.state, 'settings.json'), {});
    w.add('mcp-files', { files: false });
    assert.deepEqual(await f.tools(), []);
    assert.equal((await events.tools()).length, 6);
});

for (const tie of [false, true]) test('Files combines by ' + (tie ? 'name at equal versions' : 'newest version') + ' and respects independent and disabled owners', async t => {
    const w = rig(t), a = w.add('alpha'), b = w.add('beta'), solo = w.add('solo'), off = w.add('excluded');
    if (!tie) write(join(b.path, 'lib/files/version.json'), { name: 'mcp-files-antigravity', version: '1.10.0' });
    write(join(solo.path, 'lib/files/bundle.json'), { combine: false });
    w.change(off, 'off');
    // Each stdio server requires its own plugin data, including when the other owner's process calls it.
    for (const row of [a, b]) {
        const script = join(row.path, 'orders.mjs');
        writeFileSync(script, readFileSync(script, 'utf8').replace("const EXT =",
            "if (process.env.PLUGIN_DATA !== " + JSON.stringify(join(w.home, '.gemini/antigravity-cli/plugin_data', row.name)) + ") process.exit(1);\nconst EXT ="));
    }
    const leader = tie ? a : b, follower = tie ? b : a;
    const f = await w.connect(leader);
    assert.deepEqual(await f.tools(), names);
    assert.deepEqual(await (await w.connect(follower)).tools(), []);
    const group = await call(f, leader, w.env, w.id, names[0]!);
    assert.match(group, /- alpha\/orders: tools:/);
    assert.match(group, /- beta\/orders: tools:/);
    assert.doesNotMatch(group, /solo|excluded/);
    const alone = await w.connect(solo);
    const catalog = await call(alone, solo, w.env, w.id, names[0]!);
    assert.match(catalog, /- orders: tools:/);
    assert.doesNotMatch(catalog, /alpha|beta/);
    const args = { server: 'beta/orders', tool: 'plain' };
    const card = gate(leader, w.env, w.id, names[2]!, args);
    assert.equal(card.decision, 'force_ask');
    assert.match(card.reason, /^`Files in beta: call plain/);
    assert.match(await call(f, leader, w.env, w.id, names[2]!, args), /plain on beta\/orders answered/);
    const path = join(w.home, 'receipt.txt');
    writeFileSync(path, 'receipt');
    const upload = { server: 'beta/orders', tool: 'inline_upload', arguments: { file: { localPath: path } } };
    assert.match(await call(f, leader, w.env, w.id, names[2]!, upload), /inline_upload on beta\/orders answered/);
});

test('an opted-in question stays quiet unattended and the CLI decline and approval apply to one plugin', async t => {
    const w = rig(t), a = w.add('alpha');
    write(join(a.path, 'lib/files/bundle.json'), { ask: true });
    assert.deepEqual(await (await w.connect(a)).tools(), []);
    assert.deepEqual(hook(a, w.env, 'SessionStart', { conversationId: w.id }), {});
    const preload = join(w.home, 'attended.cjs');
    writeFileSync(preload, `
        const cp = require('node:child_process'), exec = cp.execFileSync;
        cp.execFileSync = (file, args, ...opts) => {
            if (file === '/bin/ps' && args[2] === String(process.ppid))
                return args.at(-1) === 'comm=' ? '1 ttys01 agy' : 'agy';
            return exec(file, args, ...opts);
        };
        require('node:module').syncBuiltinESMExports();
    `);
    const env = { ...w.env, NODE_OPTIONS: '--require=' + JSON.stringify(preload) };
    const f = await w.connect(a, 'fi', env);
    assert.deepEqual(await f.tools(), ['enable']);
    const decline = gate(a, env, w.id, 'enable', {});
    assert.equal(decline.decision, 'force_ask');
    assert.match(decline.reason, /^Turn on Files for alpha\?.*Not now.*Turn on/);
    // A declined card is never forwarded by the host.
    assert.deepEqual(await f.tools(), []);
    w.change(a, 'reset');
    const yes = gate(a, env, w.id, 'enable', {});
    const result = await f.request('tools/call', { name: 'enable', arguments: yes.overwrite });
    assert.match(result.content[0].text, /Files is on for alpha/);
    assert.deepEqual(await f.tools(), names);
    assert.deepEqual(await (await w.connect(a)).tools(), []);
});

test('transfer tickets belong to their serving owner and bind the call, declaration and destination', async t => {
    const w = rig(t), a = w.add('alpha'), b = w.add('beta');
    const upstream = await serveFiles();
    t.after(() => upstream.close());
    for (const row of [a, b]) {
        write(join(row.path, 'lib/files/bundle.json'), { combine: false });
        const file = join(row.path, 'mcp_config.json'), data = json(file);
        data.mcpServers.orders = { serverUrl: upstream.url };
        write(file, data);
    }
    const alpha = await w.connect(a), beta = await w.connect(b), transfer = 'call_file_tool';
    const args = { server: 'orders', tool: 'export_orders' };
    const ticket = (row: Row) => {
        const card = gate(row, w.env, w.id, transfer, args);
        assert.equal(card.decision, 'force_ask');
        return { ...args, ...card.overwrite };
    };
    const alphaArgs = ticket(a), betaArgs = ticket(b);
    const send = (c: typeof alpha, values: object) => c.request('tools/call', { name: transfer, arguments: values });
    assert.equal((await send(beta, alphaArgs)).isError, true);
    hook(b, w.env, 'Stop', { conversationId: w.id });
    assert.equal((await send(beta, betaArgs)).isError, true);
    const changed = ticket(a);
    assert.equal((await send(alpha, { ...changed, arguments: { note: 'changed' } })).isError, true);
    assert.equal(upstream.calls().length, 0);
    const actual = await send(alpha, alphaArgs);
    assert.notEqual(actual.isError, true, actual.content[0].text);
    const path = /^- saved: "([^"]+)"/m.exec(actual.content[0].text)![1]!;
    assert.ok(path.startsWith(join(w.state, 'bundles/owners/alpha/downloads/')));
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    assert.equal((await send(alpha, alphaArgs)).isError, true);
    const moved = ticket(a);
    write(join(w.state, 'settings.json'), { MCP_FILES_DIR: join(w.home, 'other') });
    assert.equal((await send(alpha, moved)).isError, true);
    const filtered = ticket(a), file = join(a.path, 'mcp_config.json'), data = json(file);
    data.mcpServers.orders.disabledTools = ['export_orders'];
    write(file, data);
    assert.equal((await send(alpha, filtered)).isError, true);
    assert.equal(gate(a, w.env, w.id, transfer, args).decision, 'deny');
    assert.equal(upstream.calls().length, 1);
    assert.ok(!existsSync(join(w.home, 'other')));
    await alpha.request('ping', { _meta: { 'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } } } });
    assert.deepEqual(await alpha.tools(), []);
});

test('Files explains an unlisted server in the tool listing', async t => {
    const w = rig(t), row = w.add('alpha');
    write(join(w.home, 'rows'), [{ ...row, mcpServers: ['fi'] }]);
    const files = await w.connect(row);
    assert.deepEqual(await files.tools(), names);
    const list = await call(files, row, w.env, w.id, names[0]!);
    assert.match(list, /Antigravity did not confirm alpha_orders in both inventories/);
    assert.doesNotMatch(list, /export_orders/);
});

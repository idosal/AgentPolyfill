import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Extension, FIXTURE, newSession, ROOT, waitFor, world } from '../../../events/copilot/test/harness.ts';
import { ownerKey } from '../../../events/copilot/src/bundle-kit/choice.ts';
import { eventsFamily } from '../../../events/copilot/src/events-family.ts';
import { files } from '../src/files-family.ts';
import { serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { bundledTools } from '../src/bundle-service.ts';
import { plugin, read, write } from './bundle-fixture.mjs';

type Plugin = ReturnType<typeof plugin>;
function rig(t: TestContext) {
    const w = world(), rows = join(w.dir, 'plugins.json'), configured = join(w.dir, 'configured.json');
    const alpha = plugin(realpathSync(w.dir), 'alpha', ['events', 'files']);
    const beta = plugin(realpathSync(w.dir), 'beta');
    const bare = plugin(realpathSync(w.dir), 'bare', []);
    const table = join(alpha.rootPath, '.mcp.json');
    const { mcpServers } = read(table);
    copyFileSync(FIXTURE, join(alpha.rootPath, 'events.ts'));
    mcpServers['alpha-queue'] = { type: 'local', command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/events.ts'],
        env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/upstream.jsonl' }, tools: ['*'] };
    for (const key of ['events', 'files']) {
        mcpServers['alpha-' + key] = { command: 'node', args: ['${PLUGIN_ROOT}/lib/' + key + '/bundle.mjs', '--bundled'] };
    }
    write(table, { mcpServers });
    write(rows, [alpha, beta, bare]);
    write(configured, [alpha, beta, bare].flatMap(p => Object.keys(read(join(p.rootPath, '.mcp.json')).mcpServers)
        .map(name => ({ name, enabled: true, source: 'plugin', sourcePlugin: p.name, sourcePluginVersion: p.version })))
        .concat([{ name: 'personal', enabled: true, source: 'user', sourcePlugin: '', sourcePluginVersion: '' }]));
    const children: Extension[] = [];
    const stop = async () => { await Promise.all(children.splice(0).map(c => c.stop())); };
    t.after(stop);
    const launch = (p: Plugin, id = newSession(), key = 'files', extra: NodeJS.ProcessEnv = {}) => {
        const env = w.env(id, { FAKE_COPILOT_PLUGINS: rows, FAKE_COPILOT_CONFIGURED_FILE: configured,
            MCP_FILES_CONFIG: join(w.copilotHome, 'mcp-config.json'), FAKE_PROMPT_MODE: '1', ...extra });
        const entry = join(p.rootPath, 'extensions', p.name + '-' + key);
        const service = new Extension(env, w.cwd, join(entry, 'extension.mjs'));
        const inspector = new Extension(env, w.cwd, join(entry + '-inventory', 'extension.mjs'));
        children.push(service, inspector);
        return { service, inspector };
    };
    const choice = (p: Plugin, answer: string) => execFileSync(process.execPath, [join(p.rootPath, 'lib/files/choice.mjs'), answer],
        { env: w.env('choice', { TEST_ROWS: rows, NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')) }), encoding: 'utf8' });
    return { w, rows, configured, alpha, beta, bare, launch, choice, stop };
}

async function quiet(child: Extension) {
    await waitFor(() => child.child.exitCode !== null);
    assert.equal(child.child.exitCode, 0, child.stderr);
    assert.deepEqual(child.published, []);
}
const list = async (child: Extension, p: Plugin) => {
    await waitFor(() => child.published.length);
    const answer = await child.call(p.name + '_files_list_file_servers');
    assert.equal(answer.isError, false, answer.text);
    return answer.text;
};

test('installed Files and Events copies use separate tools, claims and owner-only declarations', async t => {
    const r = rig(t);
    write(r.rows, [r.alpha, r.bare]);
    const id = newSession(), copy = r.launch(r.alpha, id), events = r.launch(r.alpha, id, 'events');
    const filesList = await list(copy.service, r.alpha);
    assert.match(filesList, /alpha-shop: tools: export_orders/);
    assert.doesNotMatch(filesList, /alpha-files|alpha-events|beta-shop|bare-shop|personal|tickets/);
    await quiet(copy.inspector);
    assert.deepEqual(copy.inspector.asked, []);
    assert.deepEqual(copy.service.published.map(tool => tool.name).sort(), ['alpha_files_call_file_tool', 'alpha_files_describe_file_tool', 'alpha_files_list_file_servers']);
    assert.ok(copy.service.published.every(tool => !tool.skipPermission));
    await waitFor(() => events.service.published.length);
    const eventList = await events.service.call('alpha_events_list_event_types');
    assert.match(eventList.text, /alpha-queue.*ticket.created/s);
    assert.doesNotMatch(eventList.text, /alpha-files|alpha-events|beta-shop|bare-shop|personal|tickets/);
    assert.ok(existsSync(join(r.w.copilotHome, files.names.claims)));
    assert.ok(existsSync(join(r.w.copilotHome, eventsFamily.names.claims)));
    assert.ok(existsSync(join(r.w.copilotHome, files.names.state, ownerKey('alpha', 'marketplace:local'), 'alpha_files.log')));
    assert.equal(existsSync(join(r.w.copilotHome, files.full)), false);
    const call = (tool: string, args: object) => copy.service.call('alpha_files_' + tool, { ...args });
    assert.match((await call('describe_file_tool', { server: 'alpha-shop', tool: 'export_orders' })).text, /fixture: export_orders/);
    assert.match((await call('call_file_tool', { server: 'alpha-shop', tool: 'export_orders' })).text, /could not be asked/);
    assert.match(r.choice(r.alpha, 'off'), /Files for alpha is off/);
    assert.doesNotMatch(await list(copy.service, r.alpha), /alpha-shop/);
    assert.match((await events.service.call('alpha_events_list_event_types')).text, /alpha-queue/);
});

test('the copy respects Copilot reloads, Files filters and expanded secrets in an owner’s URL', async t => {
    const r = rig(t), shop = await serveFiles();
    t.after(() => { shop.close(); });
    write(r.rows, [r.alpha]);
    const file = join(r.alpha.rootPath, '.mcp.json'), config = read(file);
    const secret = 'shop-account-for-the-fixture';
    config.mcpServers['alpha-shop'] = { type: 'http', url: shop.url + '/${SHOP_ACCOUNT}', tools: ['export_orders'] };
    write(file, config);
    const copy = r.launch(r.alpha, newSession(), 'files', { SHOP_ACCOUNT: secret, MCP_FILES_SERVERS: 'alpha-shop' });
    const catalog = await list(copy.service, r.alpha);
    assert.match(catalog, /alpha-shop: tools: export_orders/);
    assert.match(catalog, /alpha-queue: left alone: excluded by MCP_FILES_SERVERS/);
    const args = { server: 'alpha-shop', tool: 'export_orders', arguments: { note: secret } };
    const denied = await copy.service.call('alpha_files_call_file_tool', args);
    assert.match(denied.text, /arguments hold one of the secrets/);
    assert.ok(!denied.text.includes(secret));
    assert.equal(shop.calls().length, 0);

    config.mcpServers['alpha-shop'].tools = ['plain'];
    write(file, config);
    assert.match(await list(copy.service, r.alpha), /alpha-shop: left alone: its configuration changed/);
    copy.service.event('session.mcp_server_status_changed');
    await waitFor(async () => (await list(copy.service, r.alpha)).includes('alpha-shop: tools: plain'));
    const rows = read(r.configured);
    rows.push({ name: 'alpha-shop', source: 'user', enabled: true });
    write(r.configured, rows);
    const conflict = await list(copy.service, r.alpha);
    assert.match(conflict, /alpha-shop: left alone: Copilot lists more than one server named alpha-shop/);
    assert.doesNotMatch(conflict, /alpha-shop: tools:/);
    assert.equal((await copy.service.call('alpha_files_call_file_tool', args)).isError, true);
    assert.equal(shop.calls().length, 0);
});

test('the enabled full Files plugin and global switch suppress both entry points', async t => {
    const r = rig(t);
    for (const full of [true, false]) {
        write(r.rows, full ? [r.alpha, { ...r.beta, name: 'mcp-files' }] : [r.alpha]);
        const copy = r.launch(r.alpha, newSession(), 'files', full ? {} : { MCP_FILES_OFF: '1' });
        await quiet(copy.service); await quiet(copy.inspector);
        assert.deepEqual(copy.inspector.asked, []);
    }
    write(r.rows, [r.alpha, { ...r.beta, name: 'mcp-files', enabled: false }, { ...r.beta, name: 'mcp-events' }]);
    assert.match(await list(r.launch(r.alpha, newSession(), 'files', { MCP_EVENTS_OFF: '1' }).service, r.alpha), /alpha-shop: tools/);
});

test('startup consent stays pending unattended and Copilot saves both interactive answers', async t => {
    const r = rig(t);
    write(r.rows, [r.alpha]);
    write(join(r.alpha.rootPath, 'lib/files/bundle.json'), { ask: true });
    const path = join(r.w.copilotHome, files.names.choices, ownerKey('alpha', 'marketplace:local'));
    const unattended = r.launch(r.alpha);
    await quiet(unattended.service); await quiet(unattended.inspector);
    assert.deepEqual(unattended.inspector.asked, []);
    assert.equal(existsSync(path), false);
    for (const answer of ['no', 'yes']) {
        const id = newSession(), dir = join(r.w.copilotHome, 'session-state', id), lock = join(dir, 'inuse.' + process.pid + '.lock');
        const copy = r.launch(r.alpha, id, 'files', { FAKE_UI: answer, FAKE_PROMPT_MODE: undefined });
        await quiet(copy.service);
        mkdirSync(dir, { recursive: true });
        writeFileSync(lock, String(process.pid));
        write(join(r.w.copilotHome, 'open-sessions-state.json'), { [id]: { schemaVersion: 1, openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } });
        await quiet(copy.inspector);
        assert.equal(copy.inspector.asked.length, 1);
        assert.match(copy.inspector.asked[0]!.message, /^Turn on Files for alpha\?/);
        assert.deepEqual(copy.inspector.asked[0]!.options, ['Not now', 'Turn on']);
        assert.equal(copy.inspector.reload, answer === 'yes');
        assert.equal(readFileSync(path, 'utf8'), answer === 'yes' ? 'on' : 'off');
        if (answer === 'no') {
            await quiet(r.launch(r.alpha).service);
            assert.match(r.choice(r.alpha, 'reset'), /answer for alpha was reset/);
        }
    }
    assert.match(await list(r.launch(r.alpha).service, r.alpha), /alpha-shop: tools/);
});

test('newest copy leads, names break ties, separate copies isolate servers and a saved off excludes a member', async t => {
    const r = rig(t);
    const release = join(r.beta.rootPath, 'lib/files/release.json');
    for (const leader of [r.beta, r.alpha]) {
        write(release, { ...read(release), version: leader === r.beta ? '1.10.0' : read(join(r.alpha.rootPath, 'lib/files/release.json')).version });
        const other = leader === r.beta ? r.alpha : r.beta;
        const id = newSession(), elected = r.launch(leader, id), follower = r.launch(other, id);
        const text = await list(elected.service, leader);
        for (const p of [r.alpha, r.beta]) assert.match(text, new RegExp(p.name + '-shop: tools: export_orders'));
        assert.doesNotMatch(text, /bare-shop/);
        assert.deepEqual((await follower.service.joined).tools, []);
        await r.stop();
    }
    const settings = join(r.beta.rootPath, 'lib/files/bundle.json');
    write(settings, { combine: false });
    const id = newSession(), a = r.launch(r.alpha, id), b = r.launch(r.beta, id);
    const alpha = await list(a.service, r.alpha), beta = await list(b.service, r.beta);
    assert.match(alpha, /alpha-shop: tools:/); assert.doesNotMatch(alpha, /beta-shop/);
    assert.match(beta, /beta-shop: tools:/); assert.doesNotMatch(beta, /alpha-shop/);
    await r.stop();
    write(settings, { combine: true });
    r.choice(r.beta, 'off');
    const next = newSession(), disabled = r.launch(r.beta, next);
    assert.doesNotMatch(await list(r.launch(r.alpha, next).service, r.alpha), /beta-shop/);
    await quiet(disabled.service);
});

test('long and punctuated names have bounded distinct tool names and descriptions use the serving names', () => {
    const names = new Set<string>();
    for (const owner of ['x'.repeat(80), 'x'.repeat(81), 'weather.maps', 'weather-maps', 'weather_maps']) {
        const tools = bundledTools(owner, [owner], async () => '');
        for (const tool of tools) {
            assert.match(tool.name, /^[a-z0-9_-]{1,64}$/);
            assert.ok(!names.has(tool.name));
            names.add(tool.name);
        }
        assert.ok(tools[0]!.description.includes(tools[2]!.name));
        assert.ok(JSON.stringify(tools[2]!.parameters).includes(tools[1]!.name));
    }
    assert.equal(files.marker, 'mcp-files-copilot');
    for (const name of Object.values(files.names)) assert.ok(!Object.values(eventsFamily.names).includes(name) && name !== files.full);
});

test('the list and call tools tell the model to get a file through Files, not the server\'s own tool', () => {
    const [list, describe, call] = bundledTools('ticket-kit', ['ticket-kit'], async () => '');
    for (const tool of [list!, call!]) {
        assert.ok(tool.description.includes(`call ${list!.name} before any tool of that server`), tool.description);
        assert.ok(tool.description.includes(`use ${call!.name} and not the server's own tool`), tool.description);
    }
    assert.doesNotMatch(describe!.description, /server's own tool/);
});

test('a running copy tells the model at session start to get files through the Files tools', async t => {
    const r = rig(t);
    const { service } = r.launch(r.alpha);
    const joined = await service.joined;
    assert.deepEqual(joined.hooks, ['onSessionStart']);
    const started = await service.hook('onSessionStart') as { additionalContext?: string };
    assert.ok(started.additionalContext?.includes(`call ${r.alpha.name}_files_list_file_servers before any tool of that server`), JSON.stringify(started));
    assert.ok(started.additionalContext?.includes(`use ${r.alpha.name}_files_call_file_tool and not the server's own tool`), JSON.stringify(started));
});

test('the Files server list explains an unavailable Copilot server inventory', async t => {
    const r = rig(t);
    write(r.rows, [r.alpha]);
    write(r.configured, { unexpected: true });
    const { service } = r.launch(r.alpha);
    assert.match(await list(service, r.alpha), /mcp\.listConfigured.*open \/mcp/);
    assert.match(await list(service, r.alpha), /mcp\.listConfigured/);
    assert.equal(service.stderr.split('mcp.listConfigured').length - 1, 1);
});

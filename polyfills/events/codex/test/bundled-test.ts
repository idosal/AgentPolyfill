import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { takeOverWatches } from '../../core/src/bundle/watch-takeover.ts';
import { Delivery } from '../../core/src/delivery.ts';
import { fingerprintOf } from '../../core/src/events-client.ts';
import { ProjectState, Spool, type Watch } from '../../core/src/store.ts';
import { WakeBudget } from '../../core/src/wake.ts';
import { bundleSettings, choice, choiceFile, requestChoice, resetChoice, setChoice } from '../src/bundle-choice.ts';
import { bundlePlan, requiresBundle } from '../src/plugin-inventory.ts';
import { readCodexServers } from '../src/codex-config.ts';
import { runtimeEnvironment } from '../src/runtime.ts';
import { Helper, FIXTURE, PLUGIN, ROOT, cleanup, newThread, untilActive, waitFor, world } from './harness.ts';

afterEach(cleanup);

function installation(names = ['alpha-kit', 'beta-kit'], combine = false) {
    const w = world({}, { serverName: 'personal' });
    const inventory = join(w.dir, 'inventory');
    const env = w.env({ FAKE_CODEX_INVENTORY: inventory, MCP_EVENTS_STATE: undefined });
    const plugins = names.map(name => ({ name, version: '1.0', marketplaceName: 'local', installed: true, enabled: true }));
    const full = { ...plugins[0]!, name: 'mcp-events', marketplaceName: 'other-market' };
    const rows: Record<string, unknown>[] = [];
    const roots = plugins.map(({ name, version }) => {
        const root = join(w.codexHome, 'plugins', 'cache', 'local', name, version);
        mkdirSync(join(root, '.codex-plugin'), { recursive: true });
        cpSync(join(PLUGIN, 'dist'), join(root, 'lib', 'events'), { recursive: true });
        if (!combine) writeFileSync(join(root, 'lib/events/bundle.json'), '{"ask":false,"combine":false}');
        const write = (file: string, data: unknown) => writeFileSync(join(root, file), JSON.stringify(data));
        write('.codex-plugin/plugin.json', { name, version, mcpServers: './.mcp.json' });
        const server = { command: process.execPath, args: ['--no-warnings', FIXTURE], cwd: '.', env: { FIXTURE_UPSTREAM: w.upstream, FIXTURE_LOG: w.fixtureLog, FIXTURE_ALLOW_HTTP: '1' } };
        const helper = { command: 'node', args: ['./lib/events/helper.js', '--bundled'], cwd: '.', env_vars: ['CODEX_HOME', 'MCP_EVENTS_STATE', 'MCP_EVENTS_BATCH_MS', 'MCP_EVENTS_WAKE_GAP_S'] };
        write('.mcp.json', { mcpServers: { [name]: server, [name + '-events']: helper, absent: server, shadowed: server, disabled: server, elsewhere: { ...server, environment_id: 'remote' } } });
        for (const [key, t] of [[name, server], [name + '-events', helper], ['disabled', server], ['elsewhere', server], ['shadowed', { ...server, args: ['other'] }]] as const) {
            rows.push({ name: key, enabled: key !== 'disabled', auth_status: 'unsupported', transport: { type: 'stdio', ...t, cwd: root, env_vars: 'env_vars' in t ? t.env_vars : [] } });
        }
        return root;
    });
    function listed(enabled?: boolean) {
        writeFileSync(inventory + '.plugin', JSON.stringify({ installed: [...plugins, ...(enabled === undefined ? [] : [{ ...full, enabled }])] }));
        writeFileSync(inventory + '.mcp', JSON.stringify(rows));
    }
    listed();
    const start = (index: number, extra = {}) => new Helper({ ...env, ...extra }, join(roots[index]!, 'lib', 'events', 'helper.js'), ['--bundled']);
    return { w, env, roots, inventory, listed, start, rows, plugins };
}

async function catalog(h: Helper, thread = newThread()) {
    const r = await h.call('list_event_types', {}, thread);
    assert.equal(r.isError, false, r.text);
    return (JSON.parse(r.text.slice(r.text.indexOf('\n') + 1)).servers as { server: string }[]).map(s => s.server).sort();
}

test('a local copy serves its stdio publisher while both whole listings hang and yields to an account-only full plugin', async () => {
    const x = installation(['alpha-kit']);
    writeFileSync(x.env.FAKE_CODEX_MODE!, 'cataloghang');
    const answer = join(x.w.dir, 'account-reply');
    const start = performance.now();
    const h = x.start(0, { FAKE_CODEX_ACCOUNT_REPLY: answer });
    try {
        assert.deepEqual(await catalog(h), ['alpha-kit']);
        assert.ok(performance.now() - start < 5000, 'the whole inventory deadline must not delay stdio');
        assert.equal(existsSync(join(x.w.codexHome, 'plugins/cache/openai-curated-remote')), false);
        writeFileSync(answer, JSON.stringify({ installed: [{ name: 'mcp-events', marketplaceName: 'openai-curated-remote',
            installed: true, enabled: true, version: '1.0.0' }] }));
        // The active Events runtime shuts down when the full plugin
        // takes over. Writing requests during teardown can race the pipe.
        await waitFor(() => h.child.exitCode !== null, 5000, 'full plugin takeover');
        assert.equal(await h.exited, 0, h.stderr);
    } finally { await h.stop(); }
});

test('only a valid native Events capability retires the bundled tools for Codex', async () => {
    const x = installation();
    for (const [name, events, expected] of [
        ['codex-mcp-client', {}, 0],
        ['codex-mcp-client', true, 6],
        ['other', undefined, 0],
    ] as const) {
        const h = x.start(0);
        try {
            await h.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '0.172.0' },
                capabilities: { extensions: { 'io.modelcontextprotocol/events': events } } });
            h.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
            assert.equal(await countTools(h), expected);
        } finally { await h.stop(); }
    }
});

test('one copied folder serves only effective owner declarations under conflicting settings', async () => {
    const x = installation();
    const h = x.start(0, { MCP_EVENTS_CONFIG: join(x.w.codexHome, 'config.toml'), MCP_EVENTS_SERVERS: 'personal,alpha-kit', MCP_EVENTS_BUNDLE_ID: 'beta-kit', MCP_EVENTS_STATE: x.w.state });
    try {
        await h.initialize();
        assert.deepEqual(await catalog(h), ['alpha-kit']);
        assert.ok(existsSync(join(x.w.state, 'bundled-events', 'alpha-kit@local')));
        assert.equal(existsSync(join(x.w.state, 'threads')), false);
        assert.deepEqual(readdirSync(join(x.roots[0]!, 'lib', 'events')).sort(), ['bundle.json', 'helper.js', 'package.json']);
    } finally { await h.stop(); }
    const excluded = x.start(0, { MCP_EVENTS_SKIP: 'alpha-kit' });
    try { assert.deepEqual(await catalog(excluded), []); } finally { await excluded.stop(); }
});

test('enabled full plugin from another marketplace, off switch and unknown inventory exit after discovery', async () => {
    const x = installation();
    for (const reason of ['full', 'off', 'unknown']) {
        x.listed(reason === 'full');
        if (reason === 'unknown') writeFileSync(x.inventory + '.plugin', '{}');
        const h = x.start(0, reason === 'off' ? { MCP_EVENTS_OFF: '1' } : {});
        try {
            await h.initialize();
            assert.deepEqual((await h.request('tools/list')).result, { tools: [] }, reason);
            await waitFor(() => h.child.exitCode === 0, 2500, 'launcher exit with open stdin');
            assert.equal(existsSync(join(x.w.codexHome, 'bundled-events')), false);
            assert.equal(existsSync(x.w.state), false);
            assert.deepEqual(x.w.fixtureMethods(), []);
        } finally { await h.stop(); }
    }
    x.listed(false);
    const active = x.start(0);
    try { assert.deepEqual(await catalog(active), ['alpha-kit']); } finally { await active.stop(); }
});

test('two copies route confirmations, wake messages and colliding event IDs to their own tools', async () => {
    const x = installation();
    const thread = newThread();
    const helpers = [x.start(0), x.start(1)];
    try {
        for (const [i, h] of helpers.entries()) {
            const plugin = ['alpha-kit', 'beta-kit'][i]!;
            const name = plugin + '-events';
            const info = (await h.initialize()).result as { serverInfo: { name: string }; instructions: string };
            assert.equal(info.serverInfo.name, name);
            assert.ok(info.instructions.includes(name));
            const list = (await h.request('tools/list')).result as { tools: { description: string }[] };
            assert.equal(list.tools.length, 6);
            assert.ok(!JSON.stringify(list).includes('mcp-events plugin'));
            const r = await h.call('watch_event', { server: plugin, event: 'ticket.created' }, thread);
            assert.equal(r.isError, false, r.text);
            assert.ok(r.text.includes('mcp__' + name.replaceAll('-', '_') + '.get_event'), r.text);
            await untilActive(h, thread);
        }
        x.w.emit('ticket.created', { title: 'mcp-events plugin' });
        await waitFor(() => x.w.queued().length === 2);
        for (const [i, h] of helpers.entries()) {
            const name = ['alpha-kit', 'beta-kit'][i]!;
            assert.ok(x.w.queued().some(m => m.thread === thread && m.message.startsWith('[' + name + ']') && m.message.includes('mcp__' + name.replace('-', '_') + '_events.get_event')));
            const event = await h.call('get_event', { id: 'e1' }, thread);
            assert.ok(event.text.includes('"server": "' + name + '"'));
            assert.ok(event.text.includes('"title": "mcp-events plugin"'));
        }
    } finally { await Promise.all(helpers.map(h => h.stop())); }
});

test('plugin HTTP servers need one enabled owner and the declared effective credentials', () => {
    const x = installation();
    const url = 'http://127.0.0.1:8199/tickets';
    const declared = { url, http_headers: { 'X-Team': 'blue' }, env_http_headers: { 'X-Key': 'TEAM_KEY' }, bearer_token_env_var: 'TOKEN' };
    const transport = { type: 'streamable_http', ...declared, http_headers_helper: null };
    const add = (index: number, name: string, entry: object) => {
        const file = join(x.roots[index]!, '.mcp.json');
        const config = JSON.parse(readFileSync(file, 'utf8'));
        config.mcpServers[name] = entry;
        writeFileSync(file, JSON.stringify(config));
    };
    add(0, 'tickets', declared);
    const row = { name: 'tickets', enabled: true, disabled_reason: null, auth_status: 'bearer_token', transport };
    x.rows.push(row);
    x.listed();
    const read = (extra = {}) => readCodexServers({ ...x.env, TOKEN: 'test', TEAM_KEY: 'key', ...extra }, undefined, { pluginScope: 'all', managedFiles: [] }).servers.tickets;
    assert.deepEqual(read(), { url, headers: { 'X-Team': 'blue', 'X-Key': 'key', Authorization: 'Bearer test' } });
    assert.equal(read({ TEAM_KEY: undefined }), undefined);
    for (const changes of [{ url: url + '/other' }, { http_headers: {} }, { env_http_headers: {} },
        { bearer_token_env_var: 'OTHER' }, { http_headers_helper: 'other' }]) {
        Object.assign(row, { transport: { ...transport, ...changes } });
        x.listed();
        assert.equal(read(), undefined);
    }
    Object.assign(row, { transport, auth_status: 'o_auth' });
    x.listed();
    assert.equal(read(), undefined);
    row.auth_status = 'bearer_token';
    add(1, 'tickets', declared);
    x.listed();
    assert.equal(read(), undefined);
    x.plugins[1]!.enabled = false;
    x.listed();
    assert.ok(read());
    writeFileSync(join(x.w.codexHome, 'config.toml'), '[mcp_servers.private]\nurl = ' + JSON.stringify(url) + '\nenabled = false\n');
    assert.equal(read(), undefined);
});

test('the installed copy explains a missing HTTP variable and silently omits stdio without cwd', async () => {
    const x = installation(['alpha-kit']);
    const file = join(x.roots[0]!, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const noCwd = { ...config.mcpServers['alpha-kit'] };
    delete noCwd.cwd;
    config.mcpServers.noCwd = noCwd;
    x.rows.push({ ...x.rows[0], name: 'noCwd' });
    const http = { url: 'https://publisher.invalid/events', env_http_headers: { 'X-Key': 'TEAM_KEY' } };
    config.mcpServers.tickets = http;
    x.rows.push({ name: 'tickets', enabled: true, auth_status: 'unknown', transport: {
        type: 'streamable_http', ...http, http_headers: null, bearer_token_env_var: null, http_headers_helper: null
    } });
    writeFileSync(file, JSON.stringify(config));
    x.listed();
    const h = x.start(0);
    try {
        const r = await h.call('list_event_types', {}, newThread());
        assert.equal(r.isError, false, r.text);
        const { servers, unavailable } = JSON.parse(r.text.slice(r.text.indexOf('\n') + 1));
        assert.deepEqual(servers.map((s: { server: string }) => s.server), ['alpha-kit']);
        assert.deepEqual(unavailable, [{ plugin: 'alpha-kit', name: 'tickets', why: 'its credentials come from the environment variable TEAM_KEY, which Codex does not pass to this plugin\'s helper (see "Servers that need credentials" in the README)' }]);
    } finally { await h.stop(); }
});

test('full discovery includes effective plugin servers and keeps explicit config, scope and identity', async () => {
    const x = installation();
    x.listed(true);
    const config = join(x.w.codexHome, 'config.toml');
    const original = readFileSync(config, 'utf8');
    writeFileSync(config, original + '\n[mcp_servers.beta-kit]\nenabled = false\ncommand = "unused"\n');
    for (const [extra, expected] of [[{}, ['alpha-kit', 'personal']], [{ MCP_EVENTS_CONFIG: config }, ['personal']]] as const) {
        const h = new Helper({ ...x.env, ...extra });
        try {
            const info = (await h.initialize()).result as { serverInfo: { name: string } };
            assert.equal(info.serverInfo.name, 'mcp-events');
            assert.deepEqual(await catalog(h), expected);
        } finally { await h.stop(); }
    }
});

test('an enabled plugin without a bundled helper can supply a server named after its plugin', async () => {
    const x = installation();
    const file = join(x.roots[0]!, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8')).mcpServers;
    config['alpha-kit-events'] = config['alpha-kit'];
    writeFileSync(file, JSON.stringify({ mcpServers: config }));
    const native = x.rows.find(r => r.name === 'alpha-kit')!;
    const row = x.rows.find(r => r.name === 'alpha-kit-events')!;
    row.transport = native.transport;
    x.listed(true);
    const h = new Helper(x.env);
    try { assert.ok((await catalog(h)).includes('alpha-kit-events')); } finally { await h.stop(); }
});

test('host overrides and changes to an effective transport cannot redirect an owner watch', async () => {
    const x = installation();
    const entry = x.rows.find(r => r.name === 'alpha-kit')!;
    const transport = entry.transport as Record<string, unknown>;
    for (const update of [{ env: {} }, { cwd: x.roots[1] }, { command: 'different' }, { env_vars: ['NEW'] }]) {
        entry.transport = { ...transport, ...update };
        x.listed();
        const h = x.start(0);
        try { assert.deepEqual(await catalog(h), []); } finally { await h.stop(); }
    }
    entry.transport = transport;
    x.listed();
    writeFileSync(join(x.w.codexHome, 'config.toml'), '[mcp_servers.alpha-kit]\nenabled = false\ncommand = "unused"\n');
    const h = x.start(0);
    try { assert.deepEqual(await catalog(h), []); } finally { await h.stop(); }
});

test('recent events keep the owner prefix and preserve payload text verbatim', async () => {
    const x = installation();
    const thread = newThread();
    const h = x.start(0);
    try {
        const r = await h.call('watch_event', { server: 'alpha-kit', event: 'ticket.created' }, thread);
        assert.equal(r.isError, false, r.text);
        await untilActive(h, thread);
        x.w.emit('ticket.created', { title: '[mcp-events] is part of this ticket' });
        await waitFor(() => x.w.queued().length === 1);
        const recent = await h.call('recent_events', {}, thread);
        assert.ok(recent.text.startsWith('[alpha-kit] '), recent.text);
        assert.ok(recent.text.includes('[mcp-events] is part of this ticket'));
        assert.match(r.text, /from the alpha-kit plugin that starts with "\[alpha-kit\]"/);
    } finally { await h.stop(); }
});

test('plugin discovery requires the declared child environment', async () => {
    const x = installation();
    const file = join(x.roots[0]!, '.mcp.json');
    const entries = JSON.parse(readFileSync(file, 'utf8'));
    entries.mcpServers['alpha-kit'].env_vars = ['TICKET_WORKSPACE'];
    writeFileSync(file, JSON.stringify(entries));
    const row = x.rows.find(r => r.name === 'alpha-kit')!;
    (row.transport as Record<string, unknown>).env_vars = ['TICKET_WORKSPACE'];
    x.listed();
    for (const [extra, expected] of [[{}, []], [{ TICKET_WORKSPACE: 'example' }, ['alpha-kit']]] as const) {
        const h = x.start(0, extra);
        try { assert.deepEqual(await catalog(h), expected); } finally { await h.stop(); }
    }
});

test('replacing an owner with a same-name plugin from another marketplace starts with fresh state', async () => {
    const x = installation();
    const thread = newThread();
    const first = x.start(0);
    try {
        assert.equal((await first.call('watch_event', { server: 'alpha-kit', event: 'ticket.created' }, thread)).isError, false);
    } finally { await first.stop(); }
    const next = join(x.w.codexHome, 'plugins', 'cache', 'second', 'alpha-kit', '1.0');
    cpSync(x.roots[0]!, next, { recursive: true });
    const list = JSON.parse(readFileSync(x.inventory + '.plugin', 'utf8'));
    list.installed[0].marketplaceName = 'second';
    writeFileSync(x.inventory + '.plugin', JSON.stringify(list));
    const row = x.rows.find(r => r.name === 'alpha-kit')!;
    (row.transport as Record<string, unknown>).cwd = next;
    writeFileSync(x.inventory + '.mcp', JSON.stringify(x.rows));
    const second = new Helper(x.env, join(next, 'lib', 'events', 'helper.js'), ['--bundled']);
    try {
        assert.deepEqual(await catalog(second, thread), ['alpha-kit']);
        assert.deepEqual(JSON.parse((await second.call('list_watches', {}, thread)).text), []);
    } finally { await second.stop(); }
});

test('two direct webhook receivers use and identify their own forwarders', async () => {
    const x = installation();
    const thread = newThread();
    const helpers = [];
    try {
        for (const [i, name] of ['alpha-kit', 'beta-kit'].entries()) {
            const listener = createServer().listen(0, '127.0.0.1');
            await once(listener, 'listening');
            const port = (listener.address() as { port: number }).port;
            await new Promise<void>(done => listener.close(() => done()));
            const prefix = name.toUpperCase().replaceAll('-', '_') + '_EVENTS_';
            const h = x.start(i, { [prefix + 'PUBLIC_URL']: 'http://127.0.0.1:' + port, [prefix + 'RECEIVER_PORT']: String(port) });
            helpers.push(h);
            const r = await h.call('watch_event', { server: name, event: 'deploy.finished' }, thread);
            assert.equal(r.isError, false, r.text);
            assert.ok(r.text.includes(prefix + 'PUBLIC_URL'), r.text);
            await untilActive(h, thread);
        }
        x.w.emit('deploy.finished', { service: 'api', status: 'failed' });
        await waitFor(() => x.w.queued().length === 2);
        for (const h of helpers) assert.match((await h.call('get_event', { id: 'e1' }, thread)).text, /"status": "failed"/);
    } finally { await Promise.all(helpers.map(h => h.stop())); }
});

test('hosts sharing the personal config reader keep their original discovery scope', () => {
    const x = installation();
    assert.deepEqual(Object.keys(readCodexServers(x.env).servers), ['personal']);
});

const preferences = (root: string, contents: string) => writeFileSync(join(root, 'lib/events/bundle.json'), contents);
const countTools = async (h: Helper) => ((await h.request('tools/list')).result as { tools: unknown[] }).tools.length;

test('combined runtime environments take a plugin relay only from the declaring copy', () => {
    const x = installation(undefined, true);
    const relay = 'https://beta.example';
    preferences(x.roots[1]!, JSON.stringify({ ask: true, relays: [relay] }));
    setChoice(choiceFile(x.w.codexHome, 'beta-kit@local'), 'on');
    const inherited = { ...x.env, MCP_EVENTS_PLUGIN_RELAY_URL: 'https://inherited.example' };
    const plan = bundlePlan(join(x.roots[0]!, 'lib/events/helper.js'), x.w.codexHome, inherited);
    assert.ok(plan);
    assert.deepEqual(plan.members.map(member => [member.name, runtimeEnvironment(member, inherited).env.MCP_EVENTS_PLUGIN_RELAY_URL]),
        [['alpha-kit', undefined], ['beta-kit', relay]]);
    assert.equal(inherited.MCP_EVENTS_PLUGIN_RELAY_URL, 'https://inherited.example');
});

const relayProject = join(ROOT, '../claude-code/mod/relay');
test('a combined helper delivers a peer’s webhook-only event through the relay that peer names', {
    skip: !existsSync(join(relayProject, 'node_modules/wrangler')) && 'requires the local relay test dependencies'
}, async () => {
    const x = installation(undefined, true);
    // The Workers harness writes state beside its source. Run it in this test's temporary world.
    const relayDir = join(x.w.dir, 'relay');
    for (const file of ['package.json', 'wrangler.jsonc', 'src', 'test/harness.ts']) {
        cpSync(join(relayProject, file), join(relayDir, file), { recursive: true });
    }
    symlinkSync(realpathSync(join(relayProject, 'node_modules')), join(relayDir, 'node_modules'), 'junction');
    const { startRelay } = await import(pathToFileURL(join(relayDir, 'test/harness.ts')).href);
    const relay = await startRelay({ OPEN_RELAY: '1' });
    preferences(x.roots[1]!, JSON.stringify({ relays: [relay.origin] }));
    const leader = x.start(0, { MCP_EVENTS_PLUGIN_RELAY_URL: 'http://127.0.0.1:1', MCP_EVENTS_PLUGIN_RELAY_FOR: 'unrelated' });
    const thread = newThread();
    try {
        const watch = (server: string, event: string) => leader.call('watch_event', { server, event }, thread);
        const missing = await watch('alpha-kit', 'deploy.finished');
        assert.equal(missing.isError, true, missing.text);
        assert.match(missing.text, /none is set up/);
        const push = await watch('beta-kit', 'ticket.created');
        assert.equal(push.isError, false, push.text);
        assert.match(push.text, /by push/);
        const webhook = await watch('beta-kit', 'deploy.finished');
        assert.equal(webhook.isError, false, webhook.text);
        assert.match(webhook.text, /through the relay the beta-kit plugin set up/);
        assert.match(webhook.text, /Whoever runs that relay for beta-kit can read/);
        x.w.emit('deploy.finished', { service: 'api', status: 'finished' });
        await waitFor(() => x.w.queued().some(wake => wake.thread === thread && wake.message.startsWith('[beta-kit]')));
        const event = await leader.call('get_event', { plugin: 'beta-kit', id: 'e1' }, thread);
        assert.equal(event.isError, false, event.text);
        assert.match(event.text, /"status": "finished"/);
    } finally {
        await leader.stop();
        await relay.stop();
    }
});

test('a default copy with a saved off offers no tools', async () => {
    const x = installation(['alpha-kit']);
    const dir = join(x.w.codexHome, 'bundled-events/alpha-kit@local');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'choice'), 'off\n');
    const h = x.start(0);
    try {
        assert.equal(await countTools(h), 0);
        assert.deepEqual(h.forms, []);
        assert.deepEqual(x.w.fixtureMethods(), []);
    } finally { await h.stop(); }
});

test('a combined helper skips a default peer with a saved off', async () => {
    const x = installation(['alpha-kit', 'beta-kit', 'gamma-kit'], true);
    const dir = join(x.w.codexHome, 'bundled-events/beta-kit@local');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'choice'), 'off\n');
    const leader = x.start(0);
    try {
        assert.deepEqual(await catalog(leader), ['alpha-kit', 'gamma-kit']);
        assert.deepEqual(leader.forms, []);
        assert.equal(existsSync(join(dir, 'threads')), false);
    } finally { await leader.stop(); }
});

for (const ask of [true, false]) {
    test(`direct settings work before any question with ask=${ask}`, async () => {
        const x = installation(['alpha-kit']);
        preferences(x.roots[0]!, JSON.stringify({ ask }));
        const entry = realpathSync(join(x.roots[0]!, 'lib/events/helper.js'));
        const file = choiceFile(x.w.codexHome, 'alpha-kit@local');
        for (const value of ['off', 'on', 'reset'] as const) {
            const r = spawnSync(process.execPath, [entry, '--choice', value], { cwd: x.w.dir, env: x.env, encoding: 'utf8' });
            assert.equal(r.status, 0, r.stderr);
            assert.equal(r.stderr, '');
            const other = value === 'on' ? 'off' : 'on';
            assert.equal(r.stdout, value === 'reset' ? 'Cleared the Events answer for alpha-kit. New Codex sessions use the plugin default.\n' :
                `Events is ${value} for alpha-kit in new Codex sessions. To turn it ${other}, run node "${entry}" --choice ${other}.\n`);
            assert.equal(choice(file), value === 'reset' ? 'pending' : value);
            const h = x.start(0);
            try {
                if (value === 'off') {
                    assert.equal(await countTools(h), 0);
                    assert.deepEqual(x.w.fixtureMethods(), []);
                } else {
                    h.answerForm = () => ({ action: 'accept', content: { decision: 'no' } });
                    const result = await h.call('list_event_types', {}, newThread());
                    const pending = value === 'reset' && ask;
                    assert.equal(result.isError, pending, result.text);
                    assert.equal(h.forms.length, pending ? 1 : 0);
                    if (!ask) {
                        assert.equal(result.notice, `Events is on for alpha-kit. To turn it off, run node "${entry}" --choice off.`);
                        assert.equal((await h.call('list_watches', {}, newThread())).notice, undefined);
                    }
                }
            } finally { await h.stop(); }
        }
    });
}

test('combined notices share a relative command for the same layout and respect the result on restart', async () => {
    const x = installation(['alpha-kit', 'beta-kit', 'older'], true);
    version(x.roots[2]!, '0.4.3');
    const entries = x.roots.map(root => realpathSync(join(root, 'lib/events/helper.js')));
    const h = x.start(0);
    try {
        const r = await h.call('list_event_types', {}, newThread());
        assert.equal(r.notice, `Events is on for alpha-kit, beta-kit. In the installed plugin folder, run node "${join('lib', 'events', 'helper.js')}" --choice off to disable it there.`);
        assert.ok(!r.notice.includes(x.w.dir));
        assert.deepEqual(h.forms, []);
        assert.equal((await h.call('list_watches', {}, newThread())).notice, undefined);
    } finally { await h.stop(); }
    const command = (value: string) => execFileSync(process.execPath, [entries[1]!, '--choice', value], { cwd: x.w.dir, env: x.env });
    for (const value of ['off', 'on']) {
        command(value);
        const leader = x.start(0);
        try { assert.deepEqual(await catalog(leader), value === 'off' ? ['alpha-kit', 'older'] : ['alpha-kit', 'beta-kit', 'older']); }
        finally { await leader.stop(); }
    }
});

for (const [label, response, allowed, remembered] of [
    ['turn on', { action: 'accept', content: { decision: 'on' } }, true, true],
    ['not now', { action: 'accept', content: { decision: 'no' } }, false, true],
    ['dismiss', { action: 'cancel', _meta: { codex_approval_cancellation_reason: 'user' } }, false, true],
    ['hidden', { action: 'decline' }, false, false],
    ['host cancellation', { action: 'cancel', _meta: { codex_approval_cancellation_reason: 'timeout' } }, false, false]
] as const) {
    test('bundle question: ' + label, async () => {
        const x = installation();
        preferences(x.roots[0]!, '{"ask":true}');
        const h = x.start(0);
        try {
            await h.initialize();
            assert.equal(await countTools(h), 6);
            h.answerForm = () => response;
            const result = await h.call('list_event_types', {}, newThread(), 'composer');
            assert.equal(h.forms.length, 1);
            const form = h.forms[0]!;
            const command = `node "${realpathSync(join(x.roots[0]!, 'lib/events/helper.js'))}" --choice`;
            assert.equal(form.message, `Turn on Events for alpha-kit? alpha-kit's servers can then notify Codex (for example when a job finishes), and Codex starts a turn in this session when they do. To change your answer later, run ${command} on or ${command} off.`);
            const schema = form.requestedSchema as { properties: { decision: { enumNames: string[] } } };
            assert.deepEqual(schema.properties.decision.enumNames, ['Not now', 'Turn on']);
            const off = `Events is off for alpha-kit. Turning it on is the person's choice. They can run ${command} on.`;
            if (allowed) {
                assert.match(result.text, /"server": "alpha-kit"/);
                assert.equal(result.notice, `Events is on for alpha-kit. To turn it off, run ${command} off.`);
            } else {
                assert.equal(result.text, off);
                assert.deepEqual(x.w.fixtureMethods(), []);
            }
            const later = await h.call('list_watches', {}, newThread());
            if (!allowed && remembered) assert.equal(later.text, off);
            assert.equal(later.notice, undefined);
            assert.equal(h.forms.length, 1);
        } finally { await h.stop(); }
        const next = x.start(0);
        try {
            await next.initialize();
            assert.equal(await countTools(next), !allowed && remembered ? 0 : 6);
            if (allowed) {
                assert.deepEqual(await catalog(next), ['alpha-kit']);
                assert.deepEqual(next.forms, []);
            } else if (!remembered) {
                next.answerForm = () => ({ action: 'accept', content: { decision: 'on' } });
                assert.deepEqual(await catalog(next), ['alpha-kit']);
                assert.equal(next.forms.length, 1);
            }
        } finally { await next.stop(); }
    });
}

test('unattended calls and full plugin never prompt or start the bundled runtime', async () => {
    const x = installation();
    preferences(x.roots[0]!, '{"ask":true}');
    const h = x.start(0);
    try {
        await h.initialize();
        for (const trigger of ['exec', 'queue', 'automation', 'realtime', '']) {
            const r = await h.call('list_watches', {}, newThread(), trigger);
            assert.match(r.text, /off for alpha-kit/i);
        }
        assert.equal(h.forms.length, 0);
        assert.deepEqual(x.w.fixtureMethods(), []);
        assert.equal(existsSync(join(x.w.codexHome, 'bundled-events')), false);
    } finally { await h.stop(); }
    x.listed(true);
    const full = x.start(0);
    try { await full.initialize(); assert.equal(await countTools(full), 0); assert.equal(full.forms.length, 0); }
    finally { await full.stop(); }
});

test('an accepted answer still confirms how to reverse it if the requested operation fails', async () => {
    const x = installation(['alpha-kit']);
    preferences(x.roots[0]!, '{"ask":true}');
    writeFileSync(x.w.state, 'unavailable');
    const h = x.start(0, { MCP_EVENTS_STATE: x.w.state });
    try {
        h.answerForm = () => ({ action: 'accept', content: { decision: 'on' } });
        const r = await h.call('list_event_types', {}, newThread());
        assert.equal(choice(choiceFile(x.w.codexHome, 'alpha-kit@local')), 'on');
        assert.equal(r.isError, true);
        assert.ok(r.notice?.includes(`node "${realpathSync(join(x.roots[0]!, 'lib/events/helper.js'))}" --choice off`));
    } finally { await h.stop(); }
});

test('malformed settings ask and each owner has its own choice', async () => {
    for (const settings of ['{', '{"ask":"no"}', '{"ask":null}']) {
        const x = installation();
        preferences(x.roots[0]!, settings);
        preferences(x.roots[1]!, '{"ask":false}');
        const a = x.start(0), b = x.start(1);
        try {
            await a.initialize(); await b.initialize();
            a.answerForm = () => ({ action: 'cancel' });
            assert.match((await a.call('watch_event', { server: 'alpha-kit', event: 'ticket.created' }, newThread())).text, /off for alpha-kit/i);
            assert.equal(a.forms.length, 1);
            assert.deepEqual(x.w.fixtureMethods(), []);
            assert.deepEqual(await catalog(b), ['beta-kit']);
            assert.equal(b.forms.length, 0);
        } finally { await Promise.all([a.stop(), b.stop()]); }
    }
});

test('the installed command clears either choice and the next form can reverse it', async () => {
    const x = installation();
    preferences(x.roots[0]!, '{"ask":true}');
    const entry = join(x.roots[0]!, 'lib/events/helper.js');
    for (const decision of ['on', 'no', 'on']) {
        const h = x.start(0);
        try {
            h.answerForm = () => ({ action: 'accept', content: { decision } });
            await h.initialize();
            assert.equal((await h.call('list_watches', {}, newThread())).isError, decision === 'no');
            assert.equal(h.forms.length, 1);
        } finally { await h.stop(); }
        assert.equal(execFileSync(process.execPath, [entry, '--reset-choice'], { env: x.env, encoding: 'utf8' }), 'Cleared the Events answer for alpha-kit. New Codex sessions use the plugin default.\n');
    }
});

test('settings errors give one actionable line and leave the saved answer alone', () => {
    const x = installation(['alpha-kit']);
    const entry = realpathSync(join(x.roots[0]!, 'lib/events/helper.js'));
    const command = `node "${entry}" --choice`;
    const file = choiceFile(x.w.codexHome, 'alpha-kit@local');
    const folder = join(x.w.codexHome, 'bundled-events/alpha-kit@local');
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, 'off\n');
    function fails(helper: string, args: string[], env: NodeJS.ProcessEnv, message: string, nodeArgs: string[] = []) {
        const r = spawnSync(process.execPath, [...nodeArgs, helper, ...args], { cwd: x.w.dir, env, encoding: 'utf8', timeout: 5000 });
        assert.equal(r.error, undefined);
        assert.equal(r.status, 1);
        assert.equal(r.stdout, '');
        assert.ok(r.stderr.length < 1024, `unexpected ${r.stderr.length} bytes on stderr`);
        assert.equal(r.stderr, message + '\n');
    }
    const unverified = "Codex could not verify this copy. Check CODEX_HOME, then run codex plugin list --json to find the enabled plugin and check that the full Events plugin is off.";
    fails(entry, ['--reset-choice'], { ...x.env, CODEX_HOME: x.w.dir }, unverified);
    for (const args of [['--reset-choice'], ['--choice', 'on'], ['typo']]) {
        fails(join(PLUGIN, 'dist/helper.js'), args, x.env, 'Invalid arguments for the full Events helper. Run codex plugin list --json to find your plugin.');
    }
    x.listed(true);
    fails(entry, ['--choice', 'on'], x.env, unverified);
    x.listed();
    for (const value of ['on', 'off', 'reset']) {
        fails(entry, ['--choice', value], { ...x.env, MCP_EVENTS_OFF: '1' },
            `Events is disabled by MCP_EVENTS_OFF=1. Unset it, then run ${command} ${value}.`);
    }
    const usage = `Invalid Events arguments. Run ${command} off, or replace off with on or reset.`;
    for (const args of [[], ['--choice'], ['--choice', 'yes'], ['--choice', 'off', 'extra'], ['--reset-choices'], ['--reset-choice', 'extra'], ['--bundled', '--reset-choice']]) {
        fails(entry, args, x.env, usage);
    }
    fails(entry, [], x.env, usage,
        ['--import', "data:text/javascript,Object.defineProperty(process.stdin,'isTTY',{value:true})"]);
    assert.equal(readFileSync(file, 'utf8'), 'off\n');
    renameSync(file, file + '.saved');
    mkdirSync(file);
    for (const value of ['on', 'off', 'reset']) {
        fails(entry, ['--choice', value], x.env, `Could not change the Events answer. Check folder permissions, then run ${command} ${value}.`);
    }
    assert.deepEqual(readdirSync(folder).sort(), ['choice', 'choice.saved']);
});

test('the displayed on command works from another directory with shell characters in the installed path', { skip: process.platform === 'win32' }, async () => {
    const x = installation(['alpha-kit']);
    const root = x.roots[0]!;
    preferences(root, '{"ask":true}');
    const folder = 'events "$HOME"';
    renameSync(join(root, 'lib/events'), join(root, 'lib', folder));
    const file = join(root, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    config.mcpServers['alpha-kit-events'].args[0] = `./lib/${folder}/helper.js`;
    writeFileSync(file, JSON.stringify(config));
    const h = new Helper(x.env, join(root, 'lib', folder, 'helper.js'), ['--bundled']);
    try {
        h.answerForm = () => ({ action: 'accept', content: { decision: 'no' } });
        const r = await h.call('list_event_types', {}, newThread());
        const command = r.text.match(/They can run (node .+ --choice on)\.$/)?.[1];
        assert.ok(command, r.text);
        assert.equal(choice(choiceFile(x.w.codexHome, 'alpha-kit@local')), 'off');
        execFileSync('/bin/sh', ['-c', command], { cwd: x.w.dir, env: x.env });
        assert.equal(choice(choiceFile(x.w.codexHome, 'alpha-kit@local')), 'on');
    } finally { await h.stop(); }
});

const allOwners = ['beta-kit', 'alpha-kit', 'gamma-kit'];
test('a combined helper serves an owner again after its worker exits', async () => {
    const x = installation(undefined, true);
    const thread = newThread();
    const leader = x.start(0);
    const beta = join(x.w.codexHome, 'bundled-events', 'beta-kit@local');
    const list = (plugin: string) => leader.call('list_event_types', { plugin }, thread);
    try {
        assert.equal((await list('alpha-kit')).isError, false);
        writeFileSync(beta, 'state directory unavailable');
        const failed = await Promise.all([list('beta-kit'), list('beta-kit')]);
        assert.ok(failed.every(r => r.isError && r.text.includes('unavailable for beta-kit')));
        rmSync(beta);
        assert.equal((await list('alpha-kit')).isError, false);
        const recovered = await waitFor(async () => {
            const result = await list('beta-kit');
            return !result.isError && result;
        }, 4000, 'the next call to reach the recovered beta-kit worker');
        assert.match(recovered.text, /"server": "beta-kit"/);
        assert.deepEqual(await catalog(leader, thread), ['alpha-kit', 'beta-kit']);
    } finally { await leader.stop(); }
});

test('a live PID holds a fresh question marker only until the form and its margin expire', async () => {
    const w = world();
    const dir = join(w.codexHome, 'bundled-events', 'alpha-kit@local');
    const file = choiceFile(w.codexHome, 'alpha-kit@local');
    const marker = join(dir, 'asking-' + process.pid + '-old');
    mkdirSync(marker, { recursive: true });
    let questions = 0;
    const ask = async () => { questions++; return { action: 'accept', content: { decision: 'no' } }; };
    assert.equal(await requestChoice(file, ask), 'busy');
    assert.equal(questions, 0);
    const old = new Date(Date.now() - 90_000);
    utimesSync(marker, old, old);
    assert.equal(await requestChoice(file, ask), 'off');
    assert.equal(questions, 1);
    assert.deepEqual(readdirSync(dir), ['choice']);
});

test('an expired question cannot save a late answer over a new question', async () => {
    const w = world();
    const owner = 'alpha-kit@local';
    const dir = join(w.codexHome, 'bundled-events', owner);
    const file = choiceFile(w.codexHome, owner);
    const late = await requestChoice(file, async () => {
        const [marker] = readdirSync(dir);
        const old = new Date(Date.now() - 90_000);
        utimesSync(join(dir, marker!), old, old);
        assert.equal(await requestChoice(file, async () => ({ action: 'cancel' })), 'off');
        return { action: 'accept', content: { decision: 'on' } };
    });
    assert.notEqual(late, 'on');
    assert.equal(readFileSync(file, 'utf8'), 'off\n');
    assert.deepEqual(readdirSync(dir), ['choice']);
});

test('a form cannot overwrite a command issued while it was open', async () => {
    const w = world();
    const file = choiceFile(w.codexHome, 'alpha-kit@local');
    const result = await requestChoice(file, async () => {
        setChoice(file, 'off');
        return { action: 'accept', content: { decision: 'on' } };
    });
    assert.equal(result, 'off');
    assert.equal(choice(file), 'off');
});

test('a question rechecks the owner directory when its answer arrives', async () => {
    const w = world();
    const owner = 'alpha-kit@local';
    const dir = join(w.codexHome, 'bundled-events', owner);
    const moved = join(w.dir, 'moved');
    const file = choiceFile(w.codexHome, owner);
    const result = await requestChoice(file, async () => {
        renameSync(dir, moved);
        symlinkSync(moved, dir, 'junction');
        return { action: 'accept', content: { decision: 'on' } };
    }).catch(() => 'off');
    assert.notEqual(result, 'on');
    assert.equal(existsSync(join(moved, 'choice')), false);
});

for (const linked of ['bundled-events', 'owner']) {
    test('consent storage rejects a linked ' + linked + ' directory', async () => {
        const w = world();
        const root = join(w.codexHome, 'bundled-events');
        const owner = 'alpha-kit@local';
        const target = join(w.dir, 'storage');
        const targetOwner = linked === 'owner' ? target : join(target, owner);
        mkdirSync(targetOwner, { recursive: true });
        if (linked === 'owner') mkdirSync(root);
        symlinkSync(target, linked === 'owner' ? join(root, owner) : root, 'junction');
        const file = choiceFile(w.codexHome, owner);
        const saved = join(targetOwner, 'choice');
        writeFileSync(saved, 'on\n');
        assert.equal(choice(file), 'off');
        assert.throws(() => resetChoice(file));
        assert.throws(() => setChoice(file, 'off'));
        assert.equal(readFileSync(saved, 'utf8'), 'on\n');
        rmSync(saved);
        let asked = false;
        await requestChoice(file, async () => {
            asked = true;
            return { action: 'accept', content: { decision: 'no' } };
        }).catch(() => {});
        assert.equal(asked, false);
        assert.deepEqual(readdirSync(targetOwner), []);
    });
}

function version(root: string, value: string) {
    const file = join(root, 'lib/events/package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...pkg, version: value }));
}

for (const [versions, elected] of [
    [['1.2.0', '1.2.0'], 1], [['1.10.0', '1.9.0'], 0],
    [['1.0.0', '1.0.0', '1.0.0'], 1], [['2.0.0', '2.0.0', '2.1.0'], 2]
] as const) {
    test('combined election ' + versions.join(', '), async () => {
        const names = allOwners.slice(0, versions.length);
        const x = installation(names, true);
        versions.forEach((v, i) => version(x.roots[i]!, v));
        const leader = x.start(elected);
        const thread = newThread();
        try {
            await leader.initialize();
            assert.equal((await leader.call('events_session_start', {}, thread)).isError, false);
            for (const i of names.keys()) {
                if (i === elected) continue;
                const follower = x.start(i);
                try {
                    await follower.initialize();
                    assert.equal((await follower.call('events_session_start', {}, thread)).isError, false);
                    await waitFor(async () => await countTools(follower) === 0);
                    assert.deepEqual((await follower.request('ping')).result, {});
                    assert.equal(existsSync(join(x.w.codexHome, 'bundled-events')), false);
                    assert.deepEqual(x.w.fixtureMethods(), []);
                } finally { await follower.stop(); }
            }
            assert.deepEqual(await catalog(leader, thread), names.sort());
        } finally { await leader.stop(); }
    });
}

test('combined membership excludes separate, unanswered and refused owners', async () => {
    const names = ['alpha-kit', 'beta-kit', 'solo', 'pending', 'refused'];
    const x = installation(names, true);
    preferences(x.roots[2]!, '{"combine":false}');
    for (const i of [3, 4]) preferences(x.roots[i]!, '{"ask":true}');
    const no = x.start(4);
    try {
        await no.initialize();
        no.answerForm = () => ({ action: 'accept', content: { decision: 'no' } });
        await no.call('list_watches', {}, newThread());
    } finally { await no.stop(); }
    const leader = x.start(0), solo = x.start(2), pending = x.start(3), refused = x.start(4);
    try {
        assert.deepEqual(await catalog(leader), ['alpha-kit', 'beta-kit']);
        assert.deepEqual(await catalog(solo), ['solo']);
        assert.equal(await countTools(refused), 0);
        await pending.initialize();
        pending.answerForm = () => ({ action: 'accept', content: { decision: 'on' } });
        assert.deepEqual(await catalog(pending), ['pending']);
        assert.deepEqual(await catalog(leader), ['alpha-kit', 'beta-kit']);
    } finally { await Promise.all([leader, solo, pending, refused].map(h => h.stop())); }
    const next = x.start(0);
    try { assert.deepEqual(await catalog(next), ['alpha-kit', 'beta-kit', 'pending']); } finally { await next.stop(); }
});

test('unreadable peer metadata leaves each owner on its own', async () => {
    const x = installation(undefined, true);
    writeFileSync(join(x.roots[1]!, 'lib/events/package.json'), '{"type":"module","version":false}');
    for (const i of [0, 1]) {
        const h = x.start(i);
        try { assert.deepEqual(await catalog(h), [x.plugins[i]!.name]); } finally { await h.stop(); }
    }
    x.listed(true);
    for (const i of [0, 1]) {
        const h = x.start(i);
        try { assert.equal(await countTools(h), 0); } finally { await h.stop(); }
    }
});

test('combined owners keep watches, cursors and colliding event IDs when the serving plugin changes', async () => {
    const x = installation(undefined, true);
    const thread = newThread();
    const leader = x.start(0);
    try {
        for (const server of ['alpha-kit', 'beta-kit']) {
            const r = await leader.call('watch_event', { server, event: 'ticket.created' }, thread);
            assert.equal(r.isError, false, r.text);
            assert.ok(r.text.includes(server));
        }
        await untilActive(leader, thread);
        x.w.emit('ticket.created', { ticket: 'first' });
        await waitFor(() => x.w.queued().length === 2);
        for (const plugin of ['alpha-kit', 'beta-kit']) {
            const msg = x.w.queued().find(m => m.message.startsWith('[' + plugin + ']'));
            assert.ok(msg?.message.includes('mcp__alpha_kit_events.get_event'));
            const read = await leader.call('get_event', { plugin, id: 'e1' }, thread);
            assert.match(read.text, /"ticket": "first"/);
            assert.ok(read.text.includes(plugin));
        }
        assert.equal((await leader.call('get_event', { id: 'e1' }, thread)).isError, true);
    } finally { await leader.stop(); }
    version(x.roots[1]!, '9.0.0');
    const next = x.start(1, { MCP_EVENTS_WAKE_GAP_S: '0.1' });
    try {
        const rows = JSON.parse((await next.call('list_watches', {}, thread)).text);
        assert.deepEqual(rows.map((r: { plugin: string }) => r.plugin).sort(), ['alpha-kit', 'beta-kit']);
        await untilActive(next, thread);
        for (const plugin of ['alpha-kit', 'beta-kit'])
            assert.match((await next.call('get_event', { plugin, id: 'e1' }, thread)).text, /"ticket": "first"/);
        x.w.emit('ticket.created', { ticket: 'after handover' });
        await waitFor(() => x.w.queued().length === 4);
        for (const plugin of ['alpha-kit', 'beta-kit']) {
            assert.ok(x.w.queued().slice(2).some(m => m.message.startsWith('[' + plugin + ']') && m.message.includes('mcp__beta_kit_events.get_event')));
            assert.match((await next.call('get_event', { plugin, id: 'e2' }, thread)).text, /after handover/);
        }
    } finally { await next.stop(); }
    x.plugins[1]!.enabled = false;
    x.listed();
    const remaining = x.start(0);
    try { assert.match((await remaining.call('get_event', { id: 'e1' }, thread)).text, /"ticket": "first"/); }
    finally { await remaining.stop(); }
});

test('a batch handed to codex queue by a helper that ended is not shown again by the full plugin; what came after it is', () => {
    const base = join(realpathSync(world({}, {}).dir), 'handed'), bundled = join(base, 'bundled-events'), thread = newThread();
    const from = join(bundled, 'alpha-kit@local');
    const servers = { tickets: { command: 'fixture' } };
    const watch: Watch = { id: 'w-1', server: 'tickets', fingerprint: fingerprintOf(servers.tickets), event: 'ticket.created', arguments: {}, mode: 'push', cursor: '3', createdAt: '2026-01-01T00:00:00Z', events: 2, status: 'active', seen: [] };
    const event = (eventId: string) => ({ kind: 'event' as const, watch: 'w-1', server: 'tickets', event: 'ticket.created', eventId, data: {} });
    const source = new ProjectState(from, 'codex thread', { dir: join(from, 'threads', thread) });
    source.watches = [watch];
    source.save();
    const old = new Spool(from, thread);
    old.append(event('handed'));
    new WakeBudget({ gapMs: 0, perHour: 5 }, join(old.dir, 'wakes.json')).handBatch(['w-1'], new Delivery(old).take()!.upto);
    old.append(event('waiting'));
    takeOverWatches(thread, { host: 'codex', base, bundled, servers, origins: new Map([['tickets', 'alpha-kit@local']]), allowed: () => true });
    assert.deepEqual(new Spool(base, thread).all().map(r => r.eventId), ['waiting']);
    assert.equal(new Delivery(old).pending, false);
});

test('combined owners retain their state directory and cannot inherit a value pinned by the serving launcher', async () => {
    const x = installation(undefined, true);
    const privateState = join(x.w.dir, 'beta-state');
    for (const [i, name] of ['alpha-kit', 'beta-kit'].entries()) {
        const path = join(x.roots[i]!, '.mcp.json');
        const data = JSON.parse(readFileSync(path, 'utf8'));
        const local = i === 0 ? { PRIVATE_WORKSPACE: 'alpha-only' } : { MCP_EVENTS_STATE: privateState };
        const launcher = data.mcpServers[name + '-events'];
        launcher.env = local;
        launcher.env_vars = launcher.env_vars.filter((key: string) => !(key in local));
        (x.rows.find(row => row.name === name + '-events')!.transport as Record<string, unknown>).env_vars = launcher.env_vars;
        (x.rows.find(row => row.name === name + '-events')!.transport as Record<string, unknown>).env = local;
        if (i === 1) {
            data.mcpServers[name].env_vars = ['PRIVATE_WORKSPACE'];
            (x.rows.find(row => row.name === name)!.transport as Record<string, unknown>).env_vars = ['PRIVATE_WORKSPACE'];
        }
        writeFileSync(path, JSON.stringify(data));
    }
    x.listed();
    const h = x.start(0, { PRIVATE_WORKSPACE: 'alpha-only' });
    try {
        assert.deepEqual(await catalog(h), ['alpha-kit']);
        assert.ok(existsSync(join(privateState, 'bundled-events/beta-kit@local')));
    } finally { await h.stop(); }
});

test('a combined catalog excludes a native plugin and personal overrides', async () => {
    const x = installation(['alpha-kit', 'beta-kit', 'native'], true);
    const path = join(x.roots[2]!, '.mcp.json');
    const { mcpServers } = JSON.parse(readFileSync(path, 'utf8'));
    delete mcpServers['native-events'];
    writeFileSync(path, JSON.stringify({ mcpServers }));
    const config = join(x.w.codexHome, 'config.toml');
    writeFileSync(config, readFileSync(config, 'utf8') + '\n[mcp_servers.beta-kit]\nenabled = false\ncommand = "reserved"\n');
    const h = x.start(0);
    try { assert.deepEqual(await catalog(h), ['alpha-kit']); } finally { await h.stop(); }
});

test('a cancelled tool call saves no answer and never reaches an upstream', async () => {
    const x = installation();
    preferences(x.roots[0]!, '{"ask":true}');
    const h = x.start(0);
    try {
        await h.initialize();
        const waiting = h.call('list_event_types', {}, newThread());
        await waitFor(() => h.forms.length === 1);
        h.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } }));
        assert.match((await waiting).text, /off for alpha-kit/i);
        assert.equal(existsSync(join(x.w.codexHome, 'bundled-events/alpha-kit@local/choice')), false);
        assert.deepEqual(x.w.fixtureMethods(), []);
    } finally { await h.stop(); }
});

test('parallel interactive calls share one modern form before any discovery', async () => {
    const x = installation();
    preferences(x.roots[0]!, '{"ask":true}');
    const h = x.start(0);
    try {
        await h.request('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'codex-mcp-client', version: '0.172.0' }, capabilities: { elicitation: { form: {} } } });
        const thread = newThread();
        h.answerForm = form => {
            const schema = form.requestedSchema as { properties: { decision: { oneOf: { title: string }[] } } };
            assert.deepEqual(schema.properties.decision.oneOf.map(c => c.title), ['Not now', 'Turn on']);
            assert.equal(form.mode, 'form');
            assert.deepEqual(x.w.fixtureMethods(), []);
            return { action: 'accept', content: { decision: 'on' } };
        };
        const results = await Promise.all([h.call('list_watches', {}, thread), h.call('list_event_types', {}, thread)]);
        assert.equal(h.forms.length, 1);
        assert.ok(results.every(r => !r.isError));
        assert.equal(results.filter(r => r.notice).length, 1);
    } finally { await h.stop(); }
});

test('a form with no reply expires after thirty seconds and records no choice', async () => {
    const x = installation();
    preferences(x.roots[0]!, '{"ask":true}');
    const h = x.start(0);
    try {
        await h.initialize();
        const before = Date.now();
        const r = await h.request('tools/call', { name: 'list_watches', arguments: {},
            _meta: { threadId: newThread(), 'x-codex-turn-metadata': { turn_trigger: 'user' } } }, 40_000);
        assert.ok(Date.now() - before >= 29_900);
        assert.equal(h.forms.length, 1);
        assert.match(JSON.stringify(r.result), /Events is off for alpha-kit/);
        assert.deepEqual(x.w.fixtureMethods(), []);
        assert.equal(existsSync(join(x.w.codexHome, 'bundled-events/alpha-kit@local/choice')), false);
    } finally { await h.stop(); }
});

test('bundle.json defaults each missing boolean and rejects every invalid file', () => {
    const x = installation(['alpha-kit'], true);
    const entry = join(x.roots[0]!, 'lib/events/helper.js');
    assert.deepEqual(bundleSettings(entry), { ask: false, combine: true });
    for (const [contents, ask, combine] of [
        ['{}', false, true], ['{"other":1}', false, true], ['{"ask":true}', true, true],
        ['{"combine":false}', false, false], ['{"ask":false,"combine":true}', false, true],
        ['{"ask":true,"combine":false}', true, false], ['null', true, false], ['[]', true, false],
        ['false', true, false], ['1', true, false], ['"ok"', true, false], ['{', true, false],
        ['{"ask":"yes","combine":true}', true, false], ['{"ask":false,"combine":null}', true, false],
        ['{"combine":1}', true, false], [' '.repeat(16_384) + '{}', true, false],
    ] as const) {
        preferences(x.roots[0]!, contents);
        assert.deepEqual(bundleSettings(entry), { ask, combine }, contents.slice(-40));
    }
    const settings = join(x.roots[0]!, 'lib/events/bundle.json');
    writeFileSync(settings, '{}'.padEnd(16_384));
    assert.deepEqual(bundleSettings(entry), { ask: false, combine: true });
    if (process.getuid && process.getuid() !== 0) {
        chmodSync(settings, 0);
        try { assert.deepEqual(bundleSettings(entry), { ask: true, combine: false }); }
        finally { chmodSync(settings, 0o600); }
    }
    const other = installation(['other'], true);
    const folder = join(other.roots[0]!, 'lib/events');
    mkdirSync(join(folder, 'bundle.json'));
    assert.deepEqual(bundleSettings(join(folder, 'helper.js')), { ask: true, combine: false });
});

function partialInventory(x: ReturnType<typeof installation>, index: number) {
    const file = x.inventory + '-partial';
    writeFileSync(file + '.plugin', JSON.stringify({ installed: [x.plugins[index]] }));
    writeFileSync(file + '.mcp', JSON.stringify(x.rows));
    return { FAKE_CODEX_INVENTORY: file };
}

async function offered(h: Helper, thread: string) {
    if (!await countTools(h)) return [];
    const r = await h.call('list_event_types', {}, thread);
    if (r.isError && /already served/.test(r.text)) return [];
    assert.equal(r.isError, false, r.text);
    return (JSON.parse(r.text.slice(r.text.indexOf('\n') + 1)).servers as { server: string }[]).map(s => s.server);
}

for (const partial of [0, 1]) for (const first of [0, 1]) {
    test(`split inventory, partial copy ${partial}, first copy ${first}`, async () => {
        const x = installation(undefined, true);
        const thread = newThread();
        const extra = partialInventory(x, partial);
        const helpers: Helper[] = [];
        const seen: string[] = [];
        try {
            for (const index of [first, 1 - first]) {
                const h = x.start(index, index === partial ? extra : {});
                helpers.push(h);
                await h.initialize();
                seen.push(...await offered(h, thread));
            }
            assert.deepEqual(seen.sort(), ['alpha-kit', 'beta-kit']);
            assert.equal(x.w.fixtureMethods().filter(m => m === 'events/list').length, 2);
        } finally { await Promise.all(helpers.map(h => h.stop())); }
    });
}

test('each thread can claim the same owner while two helpers share a parent', async () => {
    const x = installation(['alpha-kit'], true);
    const helpers = [x.start(0), x.start(0)];
    const threads = [newThread(), newThread()];
    try {
        const lists = await Promise.all(helpers.map((h, i) => offered(h, threads[i]!)));
        assert.deepEqual(lists, [['alpha-kit'], ['alpha-kit']]);
        const dir = join(x.w.codexHome, 'events-claims');
        for (const thread of threads) assert.ok(readdirSync(dir).some(key => key.includes(thread)));
    } finally { await Promise.all(helpers.map(h => h.stop())); }
    assert.deepEqual(readdirSync(join(x.w.codexHome, 'events-claims')), []);
});

test('a killed holder leaves a stale claim and concurrent replacements serve once', async () => {
    const x = installation(['alpha-kit'], true);
    const thread = newThread();
    const original = x.start(0);
    try { assert.deepEqual(await offered(original, thread), ['alpha-kit']); }
    finally { original.child.kill('SIGKILL'); await original.exited; }
    const dir = join(x.w.codexHome, 'events-claims');
    assert.ok(readdirSync(dir).some(key => key.includes(thread)));
    const contenders = [x.start(0), x.start(0), x.start(0)];
    try {
        const lists = await Promise.all(contenders.map(h => offered(h, thread)));
        assert.deepEqual(lists.flat(), ['alpha-kit']);
    } finally { await Promise.all(contenders.map(h => h.stop())); }
    assert.deepEqual(readdirSync(dir), []);
});

test('refreshable Codex hides a live duplicate and restores the fallback after a leader crash', async () => {
    const x = installation(undefined, true);
    writeFileSync(join(x.w.codexHome, 'config.toml'), '[features]\nmcp_tool_list_changed = true\n');
    const follower = x.start(1, { FAKE_REFRESH: 'true' });
    const leader = x.start(0);
    try {
        assert.equal(await countTools(follower), 6);
        await leader.initialize();
        await waitFor(async () => await countTools(follower) === 0);
        leader.child.kill('SIGKILL');
        await leader.exited;
        await waitFor(async () => await countTools(follower) === 6);
        assert.deepEqual(await offered(follower, newThread()), ['beta-kit']);
    } finally { await Promise.all([follower.stop(), leader.stop()]); }
});

test('a follower can answer startup and serve its owner when its leader is absent', async () => {
    const x = installation(undefined, true);
    const h = x.start(1);
    try {
        const start = performance.now();
        await h.initialize();
        assert.equal(await countTools(h), 6);
        assert.ok(performance.now() - start < 2000, 'initialize and tools/list must finish well inside the 30 s launcher timeout');
        const wait = performance.now();
        assert.deepEqual(await offered(h, newThread()), ['beta-kit']);
        assert.ok(performance.now() - wait < 2000, 'bounded wait for the preferred copy');
    } finally { await h.stop(); }
});

test('a hook gives the leader priority without making the follower wait at startup', async () => {
    const x = installation(undefined, true);
    const follower = x.start(1), leader = x.start(0);
    const thread = newThread();
    try {
        await Promise.all([follower.initialize(), leader.initialize()]);
        const start = performance.now();
        assert.equal((await follower.call('events_session_start', {}, thread)).isError, false);
        assert.ok(performance.now() - start < 150, 'the hook must return before the 250 ms fallback wait');
        assert.equal((await leader.call('events_session_start', {}, thread)).isError, false);
        await waitFor(async () => await countTools(follower) === 0);
        assert.deepEqual(await catalog(leader, thread), ['alpha-kit', 'beta-kit']);
    } finally { await Promise.all([follower.stop(), leader.stop()]); }
});

test('startup in a different thread reaps a crashed process without taking a live claim', async () => {
    const x = installation(['alpha-kit'], true);
    const first = x.start(0, { MCP_EVENTS_STATE: join(x.w.dir, 'first') });
    const thread = newThread();
    try { assert.deepEqual(await offered(first, thread), ['alpha-kit']); }
    finally { first.child.kill('SIGKILL'); await first.exited; }
    const other = x.start(0, { MCP_EVENTS_STATE: join(x.w.dir, 'other') });
    const second = newThread();
    const dir = join(x.w.codexHome, 'events-claims');
    try {
        await other.initialize();
        assert.deepEqual(readdirSync(dir), []);
        assert.deepEqual(await offered(other, second), ['alpha-kit']);
        const [key] = readdirSync(dir);
        const [marker] = readdirSync(join(dir, key!));
        const record = JSON.parse(readFileSync(join(dir, key!, marker!), 'utf8'));
        assert.deepEqual([record.thread, record.owner, record.copy, record.pid], [second, 'alpha-kit@local', 'alpha-kit@local', other.child.pid]);
        const rival = x.start(0, { MCP_EVENTS_STATE: x.w.state });
        try { assert.deepEqual(await offered(rival, second), []); }
        finally { await rival.stop(); }
    } finally { await other.stop(); }
});

test('an idle launcher releases its hook claims on termination', async () => {
    const x = installation(['alpha-kit']);
    const h = x.start(0);
    try {
        await h.initialize();
        assert.equal((await h.call('events_session_start', {}, newThread())).isError, false);
        await waitFor(() => readdirSync(join(x.w.codexHome, 'events-claims')).length === 1);
    } finally { h.child.kill('SIGTERM'); await h.exited; }
    assert.deepEqual(readdirSync(join(x.w.codexHome, 'events-claims')), []);
});

test('a reused process ID cannot retain a previous process claim', { skip: !['darwin', 'linux', 'win32'].includes(process.platform) }, async () => {
    const x = installation(['alpha-kit'], true);
    const dir = join(x.w.codexHome, 'events-claims');
    const thread = newThread();
    const original = x.start(0);
    try { await offered(original, thread); }
    finally { original.child.kill('SIGKILL'); await original.exited; }
    const [key] = readdirSync(dir);
    const path = join(dir, key!);
    const [marker] = readdirSync(path);
    renameSync(join(path, marker!), join(path, process.pid + '.00000000000000000000.' + newThread()));
    const next = x.start(0);
    try { assert.deepEqual(await offered(next, thread), ['alpha-kit']); }
    finally { await next.stop(); }
});

test('an inactive bundle also sweeps claims left by an earlier crash', async () => {
    const x = installation(['alpha-kit']);
    const first = x.start(0);
    try { await offered(first, newThread()); }
    finally { first.child.kill('SIGKILL'); await first.exited; }
    const dir = join(x.w.codexHome, 'events-claims');
    assert.equal(readdirSync(dir).length, 1);
    const inactive = x.start(0, { MCP_EVENTS_OFF: '1' });
    try {
        assert.equal(await countTools(inactive), 0);
        await inactive.exited;
        assert.deepEqual(readdirSync(dir), []);
    } finally { await inactive.stop(); }
});

test('a native plugin with a helper.js launcher leaves the Events election intact', () => {
    const x = installation(['alpha-kit', 'beta-kit', 'native'], true);
    const root = x.roots[2]!;
    const file = join(root, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const args = ['./helper.js'];
    writeFileSync(join(root, 'helper.js'), '');
    config.mcpServers['native-events'].args = args;
    writeFileSync(file, JSON.stringify(config));
    Object.assign(x.rows.find(row => row.name === 'native-events')!.transport as object, { args });
    x.listed();
    const plan = bundlePlan(join(x.roots[0]!, 'lib/events/helper.js'), x.w.codexHome, x.env);
    assert.deepEqual(plan?.members.map(plugin => plugin.name), ['alpha-kit', 'beta-kit']);
});

test('the full helper requires its own plugin root or a standalone location', () => {
    const w = world();
    const path = (name: string) => join(w.codexHome, 'plugins/cache/local', name, '1');
    for (const [name, expected] of [['mcp-events', false], ['publisher', true]] as const) {
        const root = path(name);
        const entry = join(root, 'dist/helper.js');
        assert.equal(requiresBundle(entry), true);
        mkdirSync(join(root, '.codex-plugin'), { recursive: true });
        writeFileSync(join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name }));
        assert.equal(requiresBundle(entry), expected);
    }
    assert.equal(requiresBundle(join(w.dir, 'standalone/helper.js')), false);
});

test('a copied helper selects the installed owner when the launcher omits the mode', async () => {
    const x = installation(['alpha-kit']);
    const root = x.roots[0]!;
    const file = join(root, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const launcher = config.mcpServers['alpha-kit-events'];
    launcher.args = ['./lib/events/helper.js'];
    writeFileSync(file, JSON.stringify(config));
    Object.assign(x.rows.find(row => row.name === 'alpha-kit-events')!.transport as object, { args: launcher.args });
    x.listed();
    const h = new Helper(x.env, join(root, 'lib/events/helper.js'));
    try {
        const info = (await h.initialize()).result as { serverInfo: { name: string } };
        assert.equal(info.serverInfo.name, 'alpha-kit-events');
        assert.deepEqual(await catalog(h), ['alpha-kit']);
    } finally { await h.stop(); }
});

test('a foreign MCP client stays connected without Events tools, claims, workers or forms', async () => {
    const x = installation(undefined, true);
    for (const mode of ['solo', 'combined', 'full']) {
        writeFileSync(join(x.roots[0]!, 'lib/events/bundle.json'), JSON.stringify({ ask: mode === 'solo' }));
        const client = mode === 'full' ? new Helper(x.env) : x.start(0);
        try {
            const init = await client.request('initialize', { protocolVersion: '2025-06-18',
                capabilities: { elicitation: {} }, clientInfo: { name: 'claude-code', version: '1' } });
            assert.ok(init.result);
            assert.deepEqual((await client.request('tools/list')).result, { tools: [] });
            for (const name of ['events_session_start', 'list_event_types']) {
                assert.equal((await client.call(name, {}, newThread())).isError, true);
            }
            assert.deepEqual((await client.request('ping')).result, {});
            assert.equal(client.forms.length, 0);
            assert.equal(existsSync(join(x.w.codexHome, 'events-claims')), false);
            assert.equal(existsSync(join(x.w.codexHome, 'mcp-events')), false);
            assert.deepEqual(x.w.fixtureMethods(), []);
        } finally { await client.stop(); }
    }
});

test('plugin HTTP credentials exclude helper settings while personal entries can use them', () => {
    const x = installation(['alpha-kit']);
    const root = x.roots[0]!;
    const file = join(root, '.mcp.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const settings = ['MCP_EVENTS_RELAY_ACCESS_KEY', 'MCP_EVENTS_FIXTURE', 'ALPHA_KIT_EVENTS_PUBLIC_URL', 'ALPHA_KIT_EVENTS_RECEIVER_PORT'];
    const env = { ...x.env, ...Object.fromEntries(settings.map(key => [key, 'fixture'])) };
    for (const [i, setting] of settings.entries()) {
        const name = 'remote' + i;
        const credentials = i % 2 ? { bearer_token_env_var: setting } : { env_http_headers: { 'X-Key': setting } };
        const declared = { url: 'https://publisher.invalid/' + i, ...credentials };
        config.mcpServers[name] = declared;
        x.rows.push({ name, enabled: true, auth_status: 'unknown', transport: { type: 'streamable_http',
            http_headers: null, http_headers_helper: null, env_http_headers: null, bearer_token_env_var: null, ...declared } });
    }
    writeFileSync(file, JSON.stringify(config));
    writeFileSync(join(x.w.codexHome, 'config.toml'), '[mcp_servers.mine]\nurl = "https://personal.invalid/mcp"\nbearer_token_env_var = "MCP_EVENTS_FIXTURE"\n');
    x.listed();
    const result = readCodexServers(env, undefined, { pluginScope: 'all', managedFiles: [] });
    assert.deepEqual(result.servers.mine, { url: 'https://personal.invalid/mcp', headers: { Authorization: 'Bearer fixture' } });
    for (const [i, setting] of settings.entries()) {
        assert.equal(Object.hasOwn(result.servers, 'remote' + i), false, setting);
        assert.match(result.skipped['remote' + i]!, new RegExp(setting));
    }
});

test('a trusted resume hook reconnects a saved watch without a model call or a second subscription', async () => {
    const x = installation(['alpha-kit']);
    const thread = newThread();
    const first = x.start(0);
    try {
        await first.call('events_session_start', {}, newThread());
        assert.deepEqual(x.w.fixtureMethods(), []);
        const r = await first.call('watch_event', {server:'alpha-kit', event:'ticket.created'}, thread);
        assert.equal(r.isError, false, r.text);
        await untilActive(first, thread);
    } finally { await first.stop(); }
    const before = x.w.fixtureMethods().length;
    const second = x.start(0);
    try {
        await second.call('events_session_start', {}, thread);
        await second.call('events_session_start', {}, thread);
        await waitFor(() => x.w.fixtureMethods().slice(before).includes('events/stream'));
        assert.equal(x.w.fixtureMethods().slice(before).filter(m => m === 'events/stream').length, 1);
        assert.equal(x.w.fixtureMethods().slice(before).filter(m => m === 'events/list').length, 1);
        assert.deepEqual(second.forms, []);
    } finally { await second.stop(); }
});

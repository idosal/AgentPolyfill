import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCodexServers } from '../src/codex-config.ts';
import { Helper, FIXTURE, PLUGIN, newThread, untilActive, waitFor, world } from './harness.ts';

function installation() {
    const w = world({}, { serverName: 'personal' });
    const inventory = join(w.dir, 'inventory');
    const env = w.env({ FAKE_CODEX_INVENTORY: inventory, MCP_EVENTS_STATE: undefined });
    const plugins = ['alpha-kit', 'beta-kit'].map(name => ({ name, version: '1.0', marketplaceName: 'local', installed: true, enabled: true }));
    const full = { ...plugins[0]!, name: 'mcp-events', marketplaceName: 'other-market' };
    const rows: Record<string, unknown>[] = [];
    const roots = plugins.map(({ name, version }) => {
        const root = join(w.codexHome, 'plugins', 'cache', 'local', name, version);
        mkdirSync(join(root, '.codex-plugin'), { recursive: true });
        cpSync(join(PLUGIN, 'dist'), join(root, 'lib', 'events'), { recursive: true });
        const write = (file: string, data: unknown) => writeFileSync(join(root, file), JSON.stringify(data));
        write('.codex-plugin/plugin.json', { name, version, mcpServers: './.mcp.json' });
        const server = { command: process.execPath, args: ['--no-warnings', FIXTURE], cwd: '.', env: { FIXTURE_UPSTREAM: w.upstream, FIXTURE_LOG: w.fixtureLog, FIXTURE_ALLOW_HTTP: '1' } };
        const helper = { command: 'node', args: ['./lib/events/helper.js', '--bundled'], cwd: '.' };
        write('.mcp.json', { mcpServers: { [name]: server, [name + '-events']: helper, absent: server, shadowed: server, disabled: server, elsewhere: { ...server, environment_id: 'remote' } } });
        for (const [key, t] of [[name, server], [name + '-events', helper], ['disabled', server], ['elsewhere', server], ['shadowed', { ...server, args: ['other'] }]] as const) {
            rows.push({ name: key, enabled: key !== 'disabled', auth_status: 'unsupported', transport: { type: 'stdio', ...t, cwd: root, env_vars: [] } });
        }
        return root;
    });
    function listed(enabled?: boolean) {
        writeFileSync(inventory + '.plugin', JSON.stringify({ installed: [...plugins, ...(enabled === undefined ? [] : [{ ...full, enabled }])] }));
        writeFileSync(inventory + '.mcp', JSON.stringify(rows));
    }
    listed();
    const start = (index: number, extra = {}) => new Helper({ ...env, ...extra }, join(roots[index]!, 'lib', 'events', 'helper.js'), ['--bundled']);
    return { w, env, roots, inventory, listed, start, rows };
}

async function catalog(h: Helper, thread = newThread()) {
    const r = await h.call('list_event_types', {}, thread);
    assert.equal(r.isError, false, r.text);
    return (JSON.parse(r.text.slice(r.text.indexOf('\n') + 1)).servers as { server: string }[]).map(s => s.server).sort();
}

test('one copied folder serves only effective owner declarations under conflicting settings', async () => {
    const x = installation();
    const h = x.start(0, { MCP_EVENTS_CONFIG: join(x.w.codexHome, 'config.toml'), MCP_EVENTS_SERVERS: 'personal,alpha-kit', MCP_EVENTS_BUNDLE_ID: 'beta-kit', MCP_EVENTS_STATE: x.w.state });
    try {
        await h.initialize();
        assert.deepEqual(await catalog(h), ['alpha-kit']);
        assert.ok(existsSync(join(x.w.state, 'bundled-events', 'alpha-kit@local')));
        assert.equal(existsSync(join(x.w.state, 'threads')), false);
        assert.deepEqual(readdirSync(join(x.roots[0]!, 'lib', 'events')).sort(), ['helper.js', 'package.json']);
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

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { discoverServers } from '../src/config.ts';
import { MOD, startPlugin, world, waitFor } from './harness.ts';

test('the owner alone supplies servers and state, even with an explicit servers file', async (t) => {
    const w = world();
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'weather' }));
    const fixture = JSON.parse(readFileSync(w.config, 'utf8')).mcpServers.tickets;
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { feed: fixture } }));
    const dist = join(root, 'tools', 'private copy', 'dist');
    cpSync(join(MOD, 'dist'), dist, { recursive: true });
    const data = join(w.dir, 'weather-data');
    const name = 'plugin:weather:feed';
    const verdicts: string[] = [];
    const plugin = await startPlugin(w, 'copy', { CLAUDE_PLUGIN_DATA: data, MCP_EVENTS_SOURCES: 'user,project,local,plugin' }, {
        command: [process.execPath, join(dist, 'helper.js'), '--owner', 'weather', root],
        verdict: (server) => { verdicts.push(server); return { ok: server === name }; },
        deliver: true
    });
    t.after(async () => {
        try { await plugin.stop(); } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    assert.deepEqual(verdicts, [name]);
    assert.match(plugin.instructions(), /weather plugin/);
    assert.doesNotMatch(plugin.instructions(), /mcp-events plugin/);
    assert.equal((await plugin.call('watch_event', { server: 'tickets', event: 'ticket.created' })).isError, true);
    const watch = await plugin.call('watch_event', { server: name, event: 'ticket.created' });
    assert.equal(watch.isError, false, watch.text);
    assert.match(watch.text, /weather plugin.*\[weather\]/);
    await waitFor(() => w.fixtureMethods().includes('events/stream'));
    w.emit('ticket.created', { ticketId: '123' });
    await waitFor(() => plugin.helper.lines.find(line => line.startsWith('[weather]')));
    assert.equal(existsSync(join(data, 'mcp-events', 'weather', 'sessions', 'copy')), true);
    assert.equal(existsSync(w.state), false);
});

test('full discovery uses enabled, unambiguous plugin declarations alongside personal servers', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    writeFileSync(join(w.dir, '.claude.json'), JSON.stringify({ mcpServers: { personal: { command: 'personal' } } }));
    const row = (id: string, enabled = true) => ({ id, enabled, installPath: join(w.dir, 'cache'), readFromFolder: join(w.dir, id), mcpServers: {
        feed: { command: '${CLAUDE_PLUGIN_ROOT}/run', args: ['feed'] },
        remote: { type: 'http', url: 'https://fixture.invalid', headers: { authorization: '${ANTHROPIC_API_KEY}' } }
    } });
    const plugins = [row('weather@one'), row('ships@two'), row('disabled@one', false), row('duplicate@one'), row('duplicate@two')];
    const env = { HOME: w.dir, CLAUDE_PROJECT_DIR: w.project, ANTHROPIC_API_KEY: 'private' };
    const table = discoverServers(env, undefined, { plugins });
    assert.deepEqual(Object.keys(table.servers).sort(), ['personal', 'plugin:ships:feed', 'plugin:ships:remote', 'plugin:weather:feed', 'plugin:weather:remote']);
    assert.equal((table.servers['plugin:weather:feed'] as {command:string}).command, join(w.dir, 'weather@one/run'));
    assert.equal((table.servers['plugin:weather:remote'] as {headers:Record<string,string>}).headers.authorization, '');
    assert.deepEqual(Object.keys(discoverServers({ ...env, MCP_EVENTS_SOURCES: 'user' }, undefined, { plugins }).servers), ['personal']);
    assert.deepEqual(Object.keys(discoverServers({ ...env, MCP_EVENTS_CONFIG: w.config }, undefined, { plugins }).servers), ['tickets']);
});

test('owner declarations respect manifest references, exclusions and policy', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'weather', mcpServers: ['./servers.json', '../servers.json'] }));
    writeFileSync(join(root, 'servers.json'), JSON.stringify({ mcpServers: { feed: { command: 'one' }, excluded: { command: 'two' } } }));
    const owner = { name: 'weather', root };
    const env = { HOME: w.dir, CLAUDE_PROJECT_DIR: w.project, MCP_EVENTS_CONFIG: w.config, MCP_EVENTS_SKIP: 'plugin:weather:excluded' };
    assert.deepEqual(Object.keys(discoverServers(env, undefined, { owner }).servers), ['plugin:weather:feed']);
    mkdirSync(join(w.dir, '.claude'));
    writeFileSync(join(w.dir, '.claude/settings.json'), '{"allowedMcpServers":[]}');
    assert.deepEqual(discoverServers(env, undefined, { owner }).servers, {});
});

test('a plugin declaration cannot borrow a host verdict for a different transport or a conflicting name', (t) => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), '{"name":"weather"}');
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: {
        invalid: { type: 'sse', url: 'https://fixture.invalid', command: 'unused' },
        feed: { command: 'owner' }
    } }));
    writeFileSync(join(w.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'plugin:weather:feed': { command: 'personal' } } }));
    const table = discoverServers({ HOME: w.dir, CLAUDE_PROJECT_DIR: w.project }, undefined, { owner: { name: 'weather', root } });
    assert.deepEqual(Object.keys(table.servers), []);
});

test('each owner can set its direct webhook receiver independently', async (t) => {
    const w = world({ FIXTURE_ALLOW_HTTP: '1' });
    const root = join(w.dir, 'owner');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin/plugin.json'), '{"name":"weather"}');
    cpSync(w.config, join(root, '.mcp.json'));
    const { createServer } = await import('node:net');
    const server = createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise<void>(resolve => server.close(() => resolve()));
    const plugin = await startPlugin(w, 'receiver', {
        CLAUDE_PLUGIN_DATA: join(w.dir, 'data'),
        MCP_EVENTS_PUBLIC_URL: 'http://127.0.0.1:1',
        MCP_EVENTS_RECEIVER_PORT: '1',
        MCP_EVENTS_PUBLIC_URL__weather: 'http://127.0.0.1:' + port,
        MCP_EVENTS_RECEIVER_PORT__weather: String(port)
    }, { command: [process.execPath, join(MOD, 'dist/helper.js'), '--owner', 'weather', root], deliver: true });
    t.after(async () => {
        try { await plugin.stop(); } finally { rmSync(w.dir, { recursive: true, force: true }); }
    });
    const watched = await plugin.call('watch_event', { server: 'plugin:weather:tickets', event: 'deploy.finished' });
    assert.equal(watched.isError, false, watched.text);
    await waitFor(() => readFileSync(w.fixtureLog, 'utf8').includes('127.0.0.1:' + port + '/hooks/'), 4000, 'owner callback');
    await waitFor(() => readFileSync(w.fixtureLog, 'utf8').split('\n').filter(Boolean).some(line => {
        const row = JSON.parse(line);
        return row.dir === 'out' && row.m.result?.id?.startsWith('sub_');
    }), 8000, 'webhook subscription grant');
    w.emit('deploy.finished', { service: 'web', status: 'ok' });
    await waitFor(() => plugin.helper.lines.find(line => line.startsWith('[weather]')));
});

test('two owner names keep separate watches even with the same data directory', async (t) => {
    const w = world();
    const data = join(w.dir, 'data');
    const helper = join(MOD, 'dist/helper.js');
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    for (const name of ['rain', 'rain-map']) {
        const root = join(w.dir, name);
        mkdirSync(join(root, '.claude-plugin'), { recursive: true });
        writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name }));
        cpSync(w.config, join(root, '.mcp.json'));
        const plugin = await startPlugin(w, 'same', { CLAUDE_PLUGIN_DATA: data }, { command: [process.execPath, helper, '--owner', name, root] });
        try {
            const watches = await plugin.call('list_watches');
            assert.doesNotMatch(watches.text, /plugin:rain:tickets/);
            if (name === 'rain') assert.equal((await plugin.call('watch_event', { server: 'plugin:rain:tickets', event: 'ticket.created' })).isError, false);
        } finally {
            await plugin.stop();
        }
    }
});

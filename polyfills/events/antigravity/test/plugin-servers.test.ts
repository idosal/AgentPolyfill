import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { readServers } from '../src/config.ts';
import { FIXTURE, newThread, startHelper, world } from './harness.ts';

test('enabled plugin servers use the host namespace, path expansion, filters and personal overrides', t => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-events-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const config = join(home, '.gemini/config'), root = join(config, 'plugins/portable-kit');
    const json = (file: string, value: unknown) => {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(value));
    };
    const local = { command: 'node', args: ['${PLUGIN_ROOT}/serve.mjs'], cwd: '.', env: { BASE: '${PLUGIN_ROOT}' } };
    const remote = { serverUrl: 'https://example.invalid/feed', headers: { X: 'value' } };
    const entries = {
        local, remote: { ...remote, variables: [] }, shadow: remote, empty: { command: '' }, private: { ...remote, variables: [{ name: 'TOKEN' }] },
        unresolved: { ...remote, headers: { X: '${TOKEN}' } }, data: { ...local, cwd: '${PLUGIN_DATA}' },
        outside: { ...local, args: ['${PLUGIN_ROOT}/../elsewhere'] },
        link: { ...local, cwd: 'external' }, login: { ...remote, oauth: {} }, off: { ...local, disabled: true }
    };
    json(join(root, 'plugin.json'), { name: 'portable-kit' });
    json(join(root, 'mcp_config.json'), { mcpServers: entries });
    writeFileSync(join(root, 'serve.mjs'), 'throw Error("discovery ran the server")');
    symlinkSync(home, join(root, 'external'));
    const own = join(config, 'plugins/mcp-events');
    json(join(own, 'plugin.json'), { name: 'mcp-events' });
    json(join(own, 'mcp_config.json'), { mcpServers: { alias: remote } });
    const row = { name: 'portable-kit', enabled: true, path: root, mcpServers: Object.keys(entries) };
    const self = { name: 'mcp-events', enabled: true, path: own, mcpServers: ['alias'] };
    const listing = join(home, 'listing.json');
    const bin = join(home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\n[ "$*" = "plugin list --json" ] && /bin/cat "$HOME/listing.json"\n', { mode: 0o700 });
    const env = { HOME: home, PATH: bin };
    const read = (extra = {}) => readServers({ ...env, ...extra }).servers;
    json(listing, [row, self]);
    const result = read();
    assert.deepEqual(Object.keys(result).sort(), ['portable-kit_local', 'portable-kit_remote', 'portable-kit_shadow']);
    json(join(config, 'config.json'), { plugins: { 'portable-kit': { enabled: false } } });
    assert.deepEqual(Object.keys(read()), []);
    json(join(config, 'config.json'), {});
    json(join(root, 'plugin.json'), { name: 'portable-kit', disabled: true });
    assert.deepEqual(Object.keys(read()), []);
    json(join(config, 'config.json'), { plugins: { 'portable-kit': { enabled: true } } });
    assert.ok(read()['portable-kit_local']);
    assert.deepEqual(result['portable-kit_remote'], { url: remote.serverUrl, headers: remote.headers });
    const server = result['portable-kit_local'];
    assert.ok(server && 'command' in server);
    assert.deepEqual(server.args, [join(root, 'serve.mjs')]);
    assert.equal(server.env?.BASE, root);
    assert.equal(server.env?.PLUGIN_ROOT, root);
    assert.equal(server.cwd, root);
    const file = join(config, 'mcp_config.json');
    json(file, { mcpServers: { 'portable-kit_shadow': { disabled: true }, mirror: remote } });
    assert.deepEqual(Object.keys(read()).sort(), ['mirror', 'portable-kit_local']);
    assert.deepEqual(Object.keys(read({ MCP_EVENTS_SERVERS: 'portable-kit_local', MCP_EVENTS_SKIP: 'portable-kit_local' })), []);
    assert.deepEqual(Object.keys(read({ MCP_EVENTS_CONFIG: file })), ['mirror']);
    const other = join(config, 'plugins/mcp-events-calendar');
    json(join(other, 'plugin.json'), { name: 'mcp-events-calendar' });
    json(join(other, 'mcp_config.json'), { mcpServers: { feed: { url: 'https://calendar.invalid/mcp' } } });
    json(listing, [{ ...row, name: 'mcp-events-calendar', path: other, mcpServers: ['feed'] }]);
    assert.ok(read()['mcp-events-calendar_feed']);
    for (const rows of [[{ ...row, enabled: false }], [], [row, row]]) {
        json(listing, rows);
        assert.deepEqual(Object.keys(read()), ['mirror']);
    }
});

test('a running Events server drops a plugin after it is disabled', async () => {
    const w = world();
    const root = join(w.dir, '.gemini/config/plugins/releases');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'plugin.json'), JSON.stringify({ name: 'releases' }));
    cpSync(FIXTURE, join(root, 'events.ts'));
    writeFileSync(join(root, 'spool'), '');
    writeFileSync(join(root, 'mcp_config.json'), JSON.stringify({ mcpServers: {
        feed: { command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/events.ts'], env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/spool' } }
    } }));
    const row = { name: 'releases', enabled: true, path: root, mcpServers: ['feed'] };
    writeFileSync(join(w.dir, 'listing.json'), JSON.stringify([row]));
    writeFileSync(join(w.dir, 'bin/agy'), '#!/bin/sh\n/bin/cat "$HOME/listing.json"\n', { mode: 0o700 });
    const h = await startHelper(w, { MCP_EVENTS_SERVERS: 'releases_feed' }, false);
    const id = newThread();
    const list = async () => JSON.parse((await h.call('list_event_types', {}, id)).text.split('\n').slice(1).join('\n')).servers;
    try {
        assert.deepEqual((await list()).map((s: { server: string }) => s.server), ['releases_feed']);
        writeFileSync(join(w.dir, 'listing.json'), JSON.stringify([{ ...row, enabled: false }]));
        assert.deepEqual(await list(), []);
    } finally { await h.stop(); }
});

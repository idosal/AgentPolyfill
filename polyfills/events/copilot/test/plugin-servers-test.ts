import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCopilotServers } from '../src/copilot-config.ts';
import { temp } from './harness.ts';

function fixture() {
    const home = temp();
    const root = join(home, 'weather');
    mkdirSync(root);
    const write = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data));
    write(join(root, 'plugin.json'), { name: 'weather', version: '1.2' });
    write(join(home, 'mcp-config.json'), { mcpServers: { daily: { command: 'personal' } } });
    const plugin = { name: 'weather', version: '1.2', marketplace: 'store', rootPath: root, enabled: true };
    const row = { name: 'daily', source: 'plugin', sourcePlugin: 'weather', sourcePluginVersion: '1.2', enabled: true };
    const read = (plugins = [plugin], configured = [row], env = {}) => readCopilotServers(
        { COPILOT_HOME: home, ...env }, undefined, { configured, plugins, ownPlugin: 'mcp-events' });
    return { home, root, plugin, row, write, read };
}

test('an enabled installed plugin supplies the declared name, root, child environment and tool list', () => {
    const { root, home, plugin, row, write, read } = fixture();
    write(join(root, 'daily.mjs'), '');
    write(join(root, '.mcp.json'), { mcpServers: { daily: { command: 'node', args: ['${PLUGIN_ROOT}/daily.mjs'], tools: ['forecast'] } } });
    const table = read();
    assert.deepEqual(Object.keys(table.servers), ['daily']);
    const server = table.servers.daily!;
    assert.ok('command' in server);
    assert.equal(server.cwd, root);
    assert.deepEqual(server.args, [join(root, 'daily.mjs')]);
    assert.equal(server.env?.COPILOT_PLUGIN_ROOT, root);
    assert.deepEqual(server.enabledTools, ['forecast']);
    for (const denied of [read([]), read([{ ...plugin, enabled: false }]), read([plugin, plugin]),
        read([plugin], [{ ...row, enabled: false }]), read([plugin], [{ ...row, sourcePluginVersion: '2' }]),
        read([plugin], [row, { ...row, source: 'user' }]), read([plugin], [row], { MCP_EVENTS_SKIP: 'daily' })]) {
        assert.deepEqual(Object.keys(denied.servers), []);
    }
    assert.equal((read([plugin], [row], { MCP_EVENTS_CONFIG: join(home, 'mcp-config.json') }).servers.daily as { command: string }).command, 'personal');
});

test('plugin declaration precedence follows Copilot for inline, referenced and default files', () => {
    const { root, write, read } = fixture();
    const url = (id: string) => ({ daily: { type: 'http', url: 'https://example.test/' + id } });
    const check = (id: string) => assert.equal((read().servers.daily as { url?: string })?.url, 'https://example.test/' + id);
    const manifest = { name: 'weather', version: '1.2', mcpServers: url('inline') };
    write(join(root, 'plugin.json'), manifest);
    check('inline');
    write(join(root, 'plugin.json'), { ...manifest, mcpServers: './servers.json' });
    write(join(root, 'servers.json'), { mcpServers: url('referenced') });
    check('referenced');
    mkdirSync(join(root, '.github'));
    write(join(root, '.github/mcp.json'), url('github'));
    check('github');
    write(join(root, '.mcp.json'), url('default'));
    check('default');
});

test('plugin identity, private substitutions and paths outside the installation fail closed', () => {
    const { home, root, plugin, row, write, read } = fixture();
    const table = { daily: { command: 'node' } };
    write(join(home, 'outside.json'), table);
    symlinkSync(join(home, 'outside.json'), join(root, 'link'));
    for (const ref of ['../outside.json', 'link']) {
        write(join(root, 'plugin.json'), { name: 'weather', version: '1.2', mcpServers: ref });
        assert.deepEqual(Object.keys(read().servers), []);
    }
    for (const declaration of [{ command: 'node', args: ['${user_config.token}'] }, { command: 'node', cwd: '..' },
        { command: './link' }, { command: 'node', args: ['../outside.json'] }, { command: 'node', args: ['link'] },
        { command: 'node', env: { KEY: '${COPILOT_PLUGIN_DATA}' } }, { url: 'https://example.test', oauth: {} }]) {
        write(join(root, '.mcp.json'), { daily: declaration });
        assert.deepEqual(Object.keys(read().servers), []);
    }
    write(join(root, '.mcp.json'), table);
    write(join(root, 'plugin.json'), { name: 'mcp-events', version: '1.2' });
    assert.deepEqual(Object.keys(read([{ ...plugin, name: 'mcp-events' }], [{ ...row, sourcePlugin: 'mcp-events' }]).servers), []);
});

test('portable MCP declarations use the matching schema and the installed plugin directories', () => {
    const { root, home, write, read } = fixture();
    for (const version of ['1.0.0', '1.1.0']) {
        const schema = 'https://agent-plugins.org/schemas/' + version + '/';
        write(join(root, 'plugin.json'), { $schema: schema + 'plugin.schema.json', name: 'weather', version: '1.2' });
        const config = { $schema: schema + 'mcp.schema.json', mcpServers: { daily: { type: 'stdio', command: 'node', args: ['daily.mjs'] } } };
        write(join(root, 'mcp.json'), config);
        const cfg = read().servers.daily!;
        assert.ok('command' in cfg);
        assert.equal(cfg.env?.PLUGIN_DATA, join(home, 'plugin-data', 'store', 'weather'));
        assert.equal(cfg.cwd, root);
        write(join(root, 'mcp.json'), { ...config, mcpServers: { daily: { type: 'streamable-http', url: 'https://weather.test/mcp' } } });
        assert.equal((read().servers.daily as { url: string }).url, 'https://weather.test/mcp');
        write(join(root, 'mcp.json'), { ...config, $schema: 'unknown' });
        assert.deepEqual(Object.keys(read().servers), []);
    }
});

test('a copy names the inventory method or configuration file that kept a server out', async () => {
    const { home, root, plugin, row } = fixture();
    const { sessionServers } = await import('../src/copilot-config.ts');
    const { declaredServers } = await import('../src/bundle-kit/servers.ts');
    writeFileSync(join(root, '.mcp.json'), 'private parser input');
    const configured = async () => ({ servers: [row] });
    const plugins = async () => ({ plugins: [plugin] });
    const broken = async (): Promise<never> => { throw Error('private RPC detail'); };
    for (const [rpc, pattern] of [
        [{ plugins: { list: plugins }, mcp: { listConfigured: broken } }, /mcp\.listConfigured.*open \/mcp/],
        [{ plugins: { list: plugins }, mcp: { listConfigured: async () => ({ servers: [{} as typeof row] }) } }, /mcp\.listConfigured.*open \/mcp/],
        [{ plugins: { list: broken }, mcp: { listConfigured: configured } }, /plugins\.list.*copilot plugin list/],
        [{ plugins: { list: plugins }, mcp: { listConfigured: async () => ({ servers: [row, { ...row, source: 'user' }] }) } }, /more than one server named daily.*open \/mcp/],
        [{ plugins: { list: plugins }, mcp: { listConfigured: configured } }, /\.mcp\.json.*installed plugin/]
    ] as const) {
        const table = await sessionServers(rpc, { COPILOT_HOME: home }, 'mcp-events', undefined, plugin);
        const skipped: Record<string, string> = {};
        const servers = await declaredServers('Files', 'mcp-files', rpc, plugin, home, {}, skipped);
        for (const [entries, reasons] of [[table.servers, table.skipped], [servers, skipped]]) {
            assert.deepEqual(Object.keys(entries), []);
            assert.match(JSON.stringify(reasons), pattern);
            assert.doesNotMatch(JSON.stringify(reasons), /private parser input|private RPC detail/);
        }
    }
});

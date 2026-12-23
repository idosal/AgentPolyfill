import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { readCodexServers } from '../src/codex-config.ts';
import { choose, FakeCodex, FIXTURE, TEST_PATH, newThread, temp, waitFor, world } from './harness.ts';

import { pluginServers } from '../src/plugin-inventory.ts';

type Table = Record<string, unknown>;

function installation() {
    const home = realpathSync(temp());
    const cache = join(home, 'plugins', 'cache', 'local');
    const rows: Table[] = [];
    const effective: Record<string, Table> = {};
    const put = (path: string, value: unknown) => {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, JSON.stringify(value));
    };
    const add = (name: string, servers: Table, status = { enabled: true, installed: true }) => {
        const root = join(cache, name, '1');
        rows.push({ name, marketplaceName: 'local', version: '1', ...status });
        put(join(root, '.codex-plugin', 'plugin.json'), { name, version: '1', mcpServers: './servers.json' });
        put(join(root, 'servers.json'), { mcpServers: servers });
        writeFileSync(join(root, 'serve.js'), '');
        for (const [key, value] of Object.entries(servers)) {
            const declared = value as Table;
            effective[key] = { name: key, enabled: true, disabled_reason: null,
                enabled_tools: declared.enabled_tools ?? null, disabled_tools: declared.disabled_tools ?? null,
                transport: { type: 'stdio', command: 'node', args: declared.args ?? [], env: declared.env ?? null, env_vars: declared.env_vars ?? [],
                    cwd: declared.cwd ? join(root, String(declared.cwd)) : null } };
        }
        return root;
    };
    const stdio = { command: 'node', args: ['./serve.js'], cwd: '.' };
    const root = add('publisher', {
        'ticket-tools': { ...stdio, env: { MODE: 'local' }, env_vars: ['SHARED'], enabled_tools: ['list'], disabled_tools: ['erase'] },
        personal: stdio, blocked: stdio, duplicate: stdio, session: { command: 'node' },
        missing: { ...stdio, env_vars: ['PRIVATE'] }, privateValue: { ...stdio, env: { X: '${user_config.secret}' } },
        outside: { ...stdio, cwd: '..' }, mismatch: stdio, hostDisabled: stdio, remote: { ...stdio, environment_id: 'remote' },
        http: { url: 'https://example.invalid' }
    });
    add('second', { duplicate: stdio });
    add('disabled', { disabledTool: stdio }, { enabled: false, installed: true });
    add('removed', { removedTool: stdio }, { enabled: true, installed: false });
    add('mcp-tasks', { ownAlias: stdio });
    effective.hostDisabled!.enabled = false;
    (effective.mismatch!.transport as Table).args = ['other'];
    const env = { HOME: home, CODEX_HOME: home, PATH: home, SHARED: 'yes', UNLISTED: 'private' };
    const script = `const fs = require('node:fs'), path = require('node:path');
const read = name => JSON.parse(fs.readFileSync(path.join(process.env.CODEX_HOME, name)));
const [group, op, key, market] = process.argv.slice(2);
const effective = read('effective.json');
// broken.json names marketplaces Codex cannot load. One fails the whole plugin listing and its own by name.
const broken = fs.existsSync(path.join(process.env.CODEX_HOME, 'broken.json')) ? read('broken.json') : [];
if (group === 'plugin' && op === 'marketplace') {
    if (broken.length) process.exit(1);
    console.log(JSON.stringify({ marketplaces: [{ name: 'local' }] })); process.exit(0);
}
if (group === 'plugin' && op === 'list' && !process.argv.includes('--marketplace')) {
    setTimeout(() => {}, 30000); return;
}
const named = key === '--marketplace' ? market : undefined;
if (group === 'plugin' && op === 'list' && broken.length && (!named || broken.includes(named))) process.exit(1);
// With a file named garbled, a listing by name answers with text that is not JSON.
if (group === 'plugin' && op === 'list' && named && fs.existsSync(path.join(process.env.CODEX_HOME, 'garbled'))) { process.stdout.write('not json'); process.exit(0); }
const listed = () => named ? { installed: read('installed.json').installed.filter(p => p.marketplaceName === named) } : read('installed.json');
const value = group === 'plugin' && op === 'list' ? listed() :
    group === 'mcp' && op === 'list' ? Object.values(effective).map(r => ({ name: r.name, enabled: r.enabled, disabled_reason: r.disabled_reason,
        transport: r.transport, auth_status: r.status ?? 'unknown' })) :
    group === 'mcp' && op === 'get' && effective[key] ? Object.fromEntries(Object.entries(effective[key]).filter(([key]) => key !== 'status')) : null;
if (!value) process.exit(1);
process.stdout.write(JSON.stringify(value));`;
    if (process.platform === 'win32') {
        const launcher = join(home, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
        mkdirSync(dirname(launcher), { recursive: true });
        writeFileSync(launcher, script);
    } else {
        writeFileSync(join(home, 'codex'), '#!' + process.execPath + '\n' + script, { mode: 0o700 });
    }
    const save = () => { put(join(home, 'installed.json'), { installed: rows }); put(join(home, 'effective.json'), effective); };
    save();
    writeFileSync(join(home, 'config.toml'), '[mcp_servers.personal]\ncommand = "personal"\n[mcp_servers.blocked]\ncommand = "off"\nenabled = false\n');
    return { home, env, root, add, save, stdio, put, effective };
}

test('installed plugin servers use their effective name, transport and configuration limits', () => {
    const x = installation();
    const read = (servers?: string, config?: string) => readCodexServers(
        { ...x.env, MCP_TASKS_SERVERS: servers, MCP_TASKS_CONFIG: config }, undefined, { managedFiles: [], systemFiles: [], pluginServers }
    );
    const selfRoot = join(x.home, 'plugins', 'cache', 'local', 'mcp-tasks', '1');
    const config = join(x.home, 'config.toml');
    appendFileSync(config, '\n[mcp_servers.ownCopy]\ncommand = "node"\nargs = ["./dist/helper.js"]\ncwd = ' + JSON.stringify(selfRoot) + '\n');
    const result = read();
    assert.deepEqual(Object.keys(result.servers).sort(), ['personal', 'ticket-tools']);
    assert.deepEqual(result.servers['ticket-tools'], { command: 'node', cwd: x.root, args: ['./serve.js'], env: { MODE: 'local', SHARED: 'yes' }, enabledTools: ['list'], disabledTools: ['erase'] });
    assert.equal((result.servers.personal as { command: string }).command, 'personal');
    assert.deepEqual(Object.keys(read('personal').servers), ['personal']);
    assert.deepEqual(Object.keys(read(undefined, config).servers), ['personal']);
    appendFileSync(config, '\n[mcp_servers.myCopy]\ncommand = "node"\nargs = ["./serve.js"]\nenv = { MODE = "local" }\nenv_vars = ["SHARED"]\ncwd = ' + JSON.stringify(x.root) + '\n');
    assert.deepEqual(Object.keys(read().servers).sort(), ['myCopy', 'personal']);
    writeFileSync(join(x.home, 'installed.json'), '{}');
    assert.deepEqual(Object.keys(read().servers).sort(), ['myCopy', 'personal']);
});

test('plugin discovery skips a bundled copy and serves the ordinary local server beside it', () => {
    const x = installation();
    const helper = './lib/events-2/helper.js';
    const root = x.add('catalog', {
        'catalog-events': { ...x.stdio, args: [helper] },
        'catalog-sync': { ...x.stdio, args: [helper, '--bundled'], env_vars: ['SHARED'], startup_timeout_sec: 30 }
    });
    mkdirSync(dirname(join(root, helper)), { recursive: true });
    writeFileSync(join(root, helper), '');
    x.save();

    const { servers } = readCodexServers(x.env, undefined, { managedFiles: [], systemFiles: [], pluginServers });
    assert.ok(Object.hasOwn(servers, 'catalog-events'));
    assert.equal(Object.hasOwn(servers, 'catalog-sync'), false);
});

test('plugin manifests, declarations and working directories must stay inside the installed copy', t => {
    if (process.platform === 'win32') return t.skip('file symlinks require a Windows privilege');
    const x = installation();
    const escaped = x.add('escape', { external: x.stdio });
    x.put(join(x.home, 'external.json'), { mcpServers: { external: x.stdio } });
    symlinkSync(join(x.home, 'external.json'), join(escaped, 'linked.json'));
    x.put(join(escaped, '.codex-plugin', 'plugin.json'), { name: 'escape', mcpServers: './linked.json' });
    const redirect = x.add('redirect', { redirected: { ...x.stdio, cwd: 'elsewhere' } });
    symlinkSync(x.home, join(redirect, 'elsewhere'));
    const launch = x.add('linked', { linked: { ...x.stdio, args: ['./outside.js'] } });
    symlinkSync(join(x.root, 'serve.js'), join(launch, 'outside.js'));
    x.save();
    const result = readCodexServers(x.env, undefined, { managedFiles: [], systemFiles: [], pluginServers });
    assert.deepEqual(Object.keys(result.servers).sort(), ['personal', 'ticket-tools']);
});

test('plugin tools need the same approval as personal tools', async () => {
    const x = installation();
    const w = await world();
    const root = x.add('other', { reports: { ...x.stdio, enabled_tools: ['echo', 'slow'], disabled_tools: ['slow'], env: { FIXTURE_LOG: w.fixtureLog } } });
    x.put(join(root, 'package.json'), { type: 'module' });
    copyFileSync(FIXTURE, join(root, 'serve.js'));
    x.save();
    const c = new FakeCodex(w, { env: { ...x.env, PATH: x.home + delimiter + TEST_PATH, MCP_TASKS_SERVERS: 'reports' } });
    try {
        await c.initialize();
        const thread = newThread();
        // The first list can come before a slow server has answered: it says to ask again.
        const listing = await waitFor(async () => {
            const r = await c.call('list_task_servers', {}, thread);
            return !/Still checking/.test(r.text) && r;
        }, 20000, 'the finished list');
        assert.match(listing.text, /reports.*echo/s);
        assert.doesNotMatch(listing.text, /slow/);
        const args = { server: 'reports', tool: 'echo', arguments: { text: 'report' } };
        await c.call('start_task', args, thread);
        assert.equal(c.asked.length, 1);
        assert.equal(w.requests().some(r => r.method === 'tools/call'), false);
        c.respond = choose('start');
        const result = await c.call('start_task', args, thread);
        assert.equal(result.content[0]?.text, 'echo: report');
    } finally { await c.close(); }
});

test('plugin HTTP discovery verifies the URL and credential source and preserves personal restrictions', () => {
    const x = installation();
    const url = 'http://127.0.0.1:8181/mcp';
    const declaration = { url, http_headers: { 'X-Team': 'blue' }, env_http_headers: { 'X-Key': 'SHARED' }, bearer_token_env_var: 'TOKEN' };
    const transport = { type: 'streamable_http', ...declaration, http_headers_helper: null };
    const plain = { type: 'streamable_http', url, http_headers: null, bearer_token_env_var: null, env_http_headers: null, http_headers_helper: null };
    x.add('catalog', { tickets: declaration, public: { url }, held: { url, auth: 'chatgpt' }, oauth: { url },
        mismatchURL: declaration, mismatchHeader: declaration, mismatchVariable: declaration, mismatchBearer: declaration,
        helper: { url, http_headers_helper: 'get-headers' }, disabledHTTP: { url }, sharedName: { url },
        privateValueHTTP: { url, http_headers: { Key: '${user_config.key}' } } });
    x.add('peer', { sharedName: { url } });
    x.add('off-peer', { offHTTP: { url } }, { enabled: false, installed: true });
    for (const name of ['public', 'held', 'oauth', 'sharedName', 'disabledHTTP', 'offHTTP']) x.effective[name]!.transport = plain;
    x.effective.held!.status = 'bearer_token';
    x.effective.oauth!.status = 'o_auth';
    x.effective.disabledHTTP!.enabled = false;
    x.effective.tickets!.transport = transport;
    x.effective.tickets!.enabled_tools = ['list'];
    x.effective.tickets!.disabled_tools = ['erase'];
    x.effective.tickets!.status = 'bearer_token';
    x.effective.mismatchURL!.transport = { ...transport, url: url + '/other' };
    x.effective.mismatchHeader!.transport = { ...transport, http_headers: { 'X-Team': 'red' } };
    x.effective.mismatchVariable!.transport = { ...transport, env_http_headers: { 'X-Key': 'TOKEN' } };
    x.effective.mismatchBearer!.transport = { ...transport, bearer_token_env_var: 'SHARED' };
    x.effective.helper!.transport = { ...plain, http_headers_helper: 'get-headers' };
    x.effective.privateValueHTTP!.transport = { ...plain, http_headers: { Key: '${user_config.key}' } };
    x.save();
    const read = (token?: string) => readCodexServers({ ...x.env, TOKEN: token }, undefined, { managedFiles: [], systemFiles: [], pluginServers });
    const result = read('fixture');
    assert.deepEqual(Object.keys(result.servers).sort(), ['personal', 'public', 'ticket-tools', 'tickets']);
    assert.deepEqual(result.servers.tickets, { url, headers: { 'X-Team': 'blue', 'X-Key': 'yes', Authorization: 'Bearer fixture' }, enabledTools: ['list'], disabledTools: ['erase'] });
    assert.equal(read().servers.tickets, undefined);
    appendFileSync(join(x.home, 'config.toml'), '\n[mcp_servers.private]\nurl = ' + JSON.stringify(url) + '\nenabled = false\n');
    assert.equal(read('fixture').servers.tickets, undefined);
});

test('plugin HTTP credentials exclude helper settings while personal entries can use them', () => {
    const x = installation();
    const setting = 'MCP_TASKS_FIXTURE';
    const url = 'https://publisher.invalid/mcp';
    const header = { url, env_http_headers: { 'X-Key': setting } };
    const bearer = { url, bearer_token_env_var: setting };
    x.add('catalog', { header, bearer });
    const plain = { type: 'streamable_http', http_headers: null, http_headers_helper: null, bearer_token_env_var: null, env_http_headers: null };
    x.effective.header!.transport = { ...plain, ...header };
    x.effective.bearer!.transport = { ...plain, ...bearer };
    x.save();
    appendFileSync(join(x.home, 'config.toml'), '\n[mcp_servers.mine]\nurl = "https://personal.invalid/mcp"\nbearer_token_env_var = "' + setting + '"\n');
    const env = { ...x.env, [setting]: 'fixture' };
    const result = readCodexServers(env, undefined, { managedFiles: [], systemFiles: [], pluginServers });
    assert.deepEqual(result.servers.mine, { url: 'https://personal.invalid/mcp', headers: { Authorization: 'Bearer fixture' } });
    for (const name of ['header', 'bearer']) {
        assert.equal(Object.hasOwn(result.servers, name), false, name);
        assert.match(result.skipped[name]!, new RegExp(setting));
    }
});

test('a marketplace Codex cannot load leaves the plugin servers of the other marketplaces', () => {
    const x = installation();
    const names = () => Object.keys(pluginServers(x.home, x.env, {})).sort();
    const before = names();
    assert.ok(before.length);
    mkdirSync(join(x.home, 'plugins', 'cache', 'gone', 'other', '1'), { recursive: true });
    writeFileSync(join(x.home, 'broken.json'), '["gone"]');
    assert.deepEqual(names(), before);
    writeFileSync(join(x.home, 'broken.json'), '["local"]');
    assert.deepEqual(names(), []);
});

test('after a refusal an HTTP server that an unlisted plugin also declares is left out, and so is everything when a listing by name gives no answer', () => {
    const x = installation();
    const url = 'http://127.0.0.1:8181/mcp';
    x.add('catalog', { public: { url } });
    x.effective.public!.transport = { type: 'streamable_http', url, http_headers: null, bearer_token_env_var: null, env_http_headers: null, http_headers_helper: null };
    x.save();
    const names = () => Object.keys(pluginServers(x.home, x.env, {}));
    assert.ok(names().includes('public'));
    const other = join(x.home, 'plugins', 'cache', 'gone', 'other', '1');
    x.put(join(other, '.codex-plugin', 'plugin.json'), { name: 'other', version: '1' });
    writeFileSync(join(x.home, 'broken.json'), '["gone"]');
    assert.ok(names().includes('public'));
    x.put(join(other, '.mcp.json'), { mcpServers: { public: { url } } });
    assert.ok(!names().includes('public'));
    assert.ok(names().includes('ticket-tools'));
    writeFileSync(join(x.home, 'garbled'), '');
    assert.deepEqual(names(), []);
});

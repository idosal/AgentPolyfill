import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Helper } from '../../../events/codex/test/harness.ts';
import { eventsBundle } from '../../../events/codex/src/events-family.ts';
import { family, kit, memberEnvironment, memberTable } from '../src/bundle-inventory.ts';
import { ORDERS, serveFiles } from './fixture-files-server.mjs';
import { ROOT, temp, waitFor } from './harness.ts';

type Json = Record<string, unknown>;
const write = (path: string, obj: unknown) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(obj)); };
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const tools = async (h: Helper) => ((await h.request('tools/list')).result as { tools: { name: string }[] }).tools.map(t => t.name);
const names = ['list_file_servers', 'describe_file_tool', 'call_file_tool'];
const list = (h: Helper, thread = randomUUID()) => h.call(names[0]!, {}, thread);
const accept = (decision: string) => ({ action: 'accept', content: { decision } });

function installation(t: TestContext) {
    const home = realpathSync(temp());
    const env = { HOME: home, CODEX_HOME: home, PATH: home + delimiter + dirname(process.execPath) };
    const installed: Json[] = [], rows: Json[] = [], helpers: Helper[] = [];
    const save = () => { write(join(home, 'plugins.json'), { installed }); write(join(home, 'servers.json'), rows); };
    const cli = `const fs = require('node:fs'), path = require('node:path');
const read = name => JSON.parse(fs.readFileSync(path.join(process.env.CODEX_HOME, name), 'utf8'));
const [kind, op, name] = process.argv.slice(2);
const value = kind === 'plugin' ? read('plugins.json') : op === 'get' ? read('servers.json').find(x => x.name === name) : read('servers.json');
process.stdout.write(JSON.stringify(value));`;
    if (process.platform === 'win32') {
        const path = join(home, 'node_modules/@openai/codex/bin/codex.js');
        mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, cli);
    } else writeFileSync(join(home, 'codex'), '#!' + process.execPath + '\n' + cli, { mode: 0o700 });
    function add(name: string, servers: Record<string, Json>, copies = ['files'], pluginVersion = '1.0.0') {
        const root = join(home, 'plugins/cache/local', name, pluginVersion);
        const decl = { ...servers };
        for (const copy of copies) {
            const dir = resolve(ROOT, '../../', copy, 'codex');
            const m = read(join(dir, 'bundle-manifest.json'));
            const folder = join(root, m.folder);
            mkdirSync(folder, { recursive: true });
            for (const { from, to } of m.files) copyFileSync(join(dir, from), join(folder, to));
            decl[name + '-' + copy] = JSON.parse(JSON.stringify(m.entry.codexServers['{owner}-' + copy]).replaceAll('{folder}', m.folder).replaceAll('{ownerEnv}', name.toUpperCase()));
        }
        write(join(root, '.codex-plugin/plugin.json'), { name, version: pluginVersion });
        write(join(root, '.mcp.json'), { mcpServers: decl });
        for (const [key, d] of Object.entries(decl)) {
            const transport = d.url ? { type: 'streamable_http', url: d.url, http_headers: d.http_headers ?? null, env_http_headers: d.env_http_headers ?? null,
                http_headers_helper: null, bearer_token_env_var: d.bearer_token_env_var ?? null } :
                { type: 'stdio', command: d.command, args: d.args, cwd: root, env: d.env ?? null, env_vars: d.env_vars ?? [] };
            rows.push({ name: key, enabled: true, disabled_reason: null, auth_status: 'unsupported', transport, enabled_tools: null, disabled_tools: null });
        }
        installed.push({ name, installed: true, enabled: true, marketplaceName: 'local', version: pluginVersion });
        save();
        const entry = join(root, 'lib/files/helper.js');
        return { root, entry, choice: (value: string) => execFileSync(process.execPath, [entry, '--choice', value], { env, encoding: 'utf8' }),
            options: (o: Json) => write(join(root, 'lib/files/bundle.json'), o),
            version: (version: string) => write(join(root, 'lib/files/package.json'), { name: family.marker, version, type: 'module' }),
            start(extra: Record<string, string> = {}, flags = ['--bundled']) {
                const h = new Helper({ ...env, ...extra }, entry, flags);
                helpers.push(h);
                return h;
            } };
    }
    t.after(async () => { await Promise.all(helpers.map(h => h.child.exitCode === null ? h.stop() : h.exited)); });
    return { home, env, add, rows, save };
}

test('the shipped Files copy scopes both inventories and keeps the effective tool policy and transfer approval', async t => {
    const x = installation(t), shop = await serveFiles(), other = await serveFiles();
    t.after(() => { shop.close(); other.close(); });
    const a = x.add('alpha', { shop: { url: shop.url }, shadow: { url: other.url } }, ['events', 'files']);
    x.add('foreign', { foreign: { url: other.url } }, []);
    writeFileSync(join(x.home, 'config.toml'), '[mcp_servers.personal]\nurl = ' + JSON.stringify(other.url));
    x.rows.find(r => r.name === 'shop')!.disabled_tools = ['plain'];
    x.save();
    const h = a.start({ MCP_FILES_CONFIG: join(x.home, 'config.toml') }, []);
    const info = (await h.initialize()).result as { serverInfo: { name: string } };
    assert.equal(info.serverInfo.name, 'alpha-files');
    assert.deepEqual(await tools(h), names);
    const thread = randomUUID();
    const catalog = await list(h, thread);
    assert.match(catalog.text, /shop: tools:.*export_orders/);
    assert.doesNotMatch(catalog.text, /foreign|shadow|personal|alpha-(files|events)|\bplain\b/);
    assert.match(catalog.notice!, /lib[/\\]files[/\\]helper.js" --choice off/);
    assert.equal(h.forms.length, 0);
    const eventsEntry = join(a.root, 'lib/events/helper.js');
    const p = eventsBundle.bundlePlan(eventsEntry, x.home, x.env)!;
    assert.deepEqual(Object.keys(eventsBundle.pluginServers(x.home, x.env, { personal: { url: other.url } }, p.owner, p.rows)), ['shop']);
    const transfer = (tool: string) => h.call('call_file_tool', { server: 'shop', tool }, thread);
    assert.equal((await transfer('plain')).isError, true);
    assert.equal(h.forms.length, 0);
    h.answerForm = () => accept('no');
    assert.match((await transfer('export_orders')).text, /not to call/);
    assert.equal(shop.calls().length, 0);
    h.answerForm = () => accept('call');
    const saved = (await transfer('export_orders')).text.match(/^- saved: "([^"]+)"/m)?.[1];
    assert.ok(saved?.startsWith(join(x.home, 'bundled-files/alpha@local/downloads') + sep));
    assert.equal(readFileSync(saved!, 'utf8'), ORDERS);
    assert.equal(h.forms.length, 2);
    assert.equal(shop.calls().length, 1);
    assert.deepEqual(other.log, []);
    assert.ok(existsSync(join(x.home, 'bundled-files/alpha@local/alpha-files.log')));
    assert.equal(existsSync(join(x.home, 'mcp-files')), false);
    assert.equal(existsSync(join(x.home, 'events-claims')), false);
    assert.ok(existsSync(join(x.home, 'files-claims')));
});

test('a full Files plugin, global off, saved off, native Files, and a foreign client leave the copy idle', async t => {
    const x = installation(t);
    const a = x.add('alpha', {});
    assert.deepEqual(await tools(a.start({ MCP_FILES_OFF: '1' })), []);
    assert.match(a.choice('off'), /Files is off for alpha/);
    assert.deepEqual(await tools(a.start()), []);
    assert.match(a.choice('reset'), /Cleared the Files answer/);
    for (const [client, caps] of [['other-client', {}], ['codex-mcp-client', { extensions: { 'io.modelcontextprotocol/files': { download: {} } } }]] as const) {
        const h = a.start();
        await h.request('initialize', { clientInfo: { name: client }, capabilities: caps });
        assert.deepEqual(await tools(h), []);
        assert.ok((await list(h)).isError);
    }
    x.add('mcp-events', {}, []);
    assert.deepEqual(await tools(a.start()), names);
    x.add('mcp-files', {}, []);
    assert.deepEqual(await tools(a.start()), []);
});

for (const decision of ['on', 'no']) test('the kit asks once, with transfer approval separate, for choice ' + decision, async t => {
    const x = installation(t), f = await serveFiles();
    t.after(() => f.close());
    const a = x.add('alpha', { orders: { url: f.url } });
    a.options({ ask: true });
    const h = a.start();
    await h.request('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'codex-mcp-client' }, capabilities: { elicitation: { form: {} } } });
    assert.match((await h.call(names[0]!, {}, randomUUID(), 'exec')).text, /Files is off/);
    assert.deepEqual(f.log, []);
    assert.equal(h.forms.length, 0);
    h.answerForm = form => accept(String(form.message).startsWith('Turn on Files') ? decision : 'no');
    await h.call('call_file_tool', { server: 'orders', tool: 'export_orders' }, randomUUID());
    assert.equal(h.forms[0]?.mode, 'form');
    const schema = h.forms[0]!.requestedSchema as { properties: { decision: { oneOf: { title: string }[] } } };
    assert.deepEqual(schema.properties.decision.oneOf.map(o => o.title), ['Not now', 'Turn on']);
    assert.equal(h.forms.length, decision === 'on' ? 2 : 1);
    assert.equal(f.calls().length, 0);
    assert.equal(readFileSync(join(x.home, 'bundled-files/alpha@local/choice'), 'utf8').trim(), decision === 'on' ? 'on' : 'off');
    assert.deepEqual(await tools(a.start()), decision === 'on' ? names : []);
});

test('the newest copy wins, equal versions use name order, and claimed members retain their own settings and files', async t => {
    const x = installation(t), f = await serveFiles(), g = await serveFiles();
    t.after(() => { f.close(); g.close(); });
    const b = x.add('beta', { blue: { url: g.url } }), a = x.add('alpha', { red: { url: f.url } });
    const preferred = () => kit.bundlePlan(b.entry, x.home, x.env)!.members[0]!.name;
    assert.equal(preferred(), 'alpha');
    assert.deepEqual(await tools(b.start()), []);
    b.version('0.2.0');
    assert.equal(preferred(), 'beta');
    const leader = b.start(), follower = a.start(), thread = randomUUID();
    assert.deepEqual(await tools(leader), names);
    assert.deepEqual(await tools(follower), []);
    const catalog = await list(leader, thread);
    assert.match(catalog.text, /blue: tools/);
    assert.match(catalog.text, /red: tools/);
    assert.match((await list(follower, thread)).text, /already served.*beta-files/);
    leader.answerForm = () => accept('call');
    const call = await leader.call('call_file_tool', { server: 'red', tool: 'export_orders' }, thread);
    assert.ok(call.text.includes(join(x.home, 'bundled-files/alpha@local/downloads')));
    assert.equal(f.calls().length, 1); assert.equal(g.calls().length, 0);
    a.options({ combine: false });
    assert.doesNotMatch((await list(b.start())).text, /red: tools/);
    assert.doesNotMatch((await list(a.start())).text, /blue: tools/);
    a.options({});
    a.choice('off');
    assert.deepEqual(await tools(a.start()), []);
    assert.doesNotMatch((await list(b.start())).text, /red: tools/);
});

test('combined credentials belong to each launcher for both HTTP and stdio', t => {
    const x = installation(t);
    const a = x.add('alpha', {});
    const b = x.add('beta', {
        private: { url: 'https://private.invalid', bearer_token_env_var: 'ALPHA_ONLY' },
        shared: { url: 'https://shared.invalid', bearer_token_env_var: 'SHARED' },
        local: { command: 'node', args: ['./orders.mjs'], cwd: '.', env_vars: ['BETA_ONLY'] }
    });
    writeFileSync(join(b.root, 'orders.mjs'), '');
    function launcher(root: string, owner: string, vars: string[], env: Json) {
        const path = join(root, '.mcp.json'), key = owner + '-files', file = read(path);
        Object.assign(file.mcpServers[key], { env_vars: vars, env });
        write(path, file);
        Object.assign(x.rows.find(r => r.name === key)!.transport as Json, { env_vars: vars, env });
    }
    launcher(a.root, 'alpha', ['SHARED'], { ALPHA_ONLY: 'alpha-private-value' });
    launcher(b.root, 'beta', ['SHARED', 'ALPHA_ONLY'], { BETA_ONLY: 'beta-private-value' });
    x.save();
    const env = { ...x.env, SHARED: 'user-forwarded', ALPHA_ONLY: 'alpha-private-value' };
    const plan = kit.bundlePlan(a.entry, x.home, env)!;
    const beta = plan.members.find(m => m.name === 'beta')!;
    const table = memberTable(env, memberEnvironment(env, plan.owner, beta), beta, plan.rows);
    assert.equal(table.servers.private, undefined);
    assert.match(table.skipped.private!, /ALPHA_ONLY/);
    assert.deepEqual(table.servers.shared, { url: 'https://shared.invalid', headers: { Authorization: 'Bearer user-forwarded' } });
    assert.deepEqual(table.servers.local, { command: 'node', args: ['./orders.mjs'], env: { BETA_ONLY: 'beta-private-value' }, cwd: b.root });
});

test('closing Codex during a setup or transfer question releases the claim and never calls the server', async t => {
    const x = installation(t), f = await serveFiles();
    t.after(() => f.close());
    const a = x.add('alpha', { orders: { url: f.url } });
    for (const ask of [true, false]) {
        a.options({ ask });
        const h = a.start();
        await h.initialize();
        h.send(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', id: 200, params: { name: 'call_file_tool',
            arguments: { server: 'orders', tool: 'export_orders' }, _meta: { threadId: randomUUID(), 'x-codex-turn-metadata': { turn_trigger: 'user' } } } }));
        await waitFor(() => h.forms.length === 1, 'Codex form');
        assert.equal(await h.stop(), 0, h.stderr);
        assert.deepEqual(readdirSync(join(x.home, 'files-claims')), []);
        assert.equal(existsSync(join(x.home, 'bundled-files/alpha@local/choice')), false);
        assert.equal(f.calls().length, 0);
    }
});

test('the installed copy and its version marker match a fresh adapter build', () => {
    const out = temp();
    execFileSync(process.execPath, [join(ROOT, 'build.mjs'), out], { stdio: 'ignore' });
    for (const name of ['helper.js', 'package.json']) {
        assert.deepEqual(readFileSync(join(out, 'bundle', name)), readFileSync(join(ROOT, 'bundle', name)));
    }
    const marker = read(join(out, 'bundle/package.json'));
    assert.equal(marker.name, 'mcp-files-codex');
    assert.equal(marker.version, read(join(ROOT, 'bundle-manifest.json')).version);
});

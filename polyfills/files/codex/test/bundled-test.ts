import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';
import { Helper } from '../../../events/codex/test/harness.ts';
import { eventsBundle } from '../../../events/codex/src/events-family.ts';
import { family, kit, memberEnvironment, memberInventory, memberTable } from '../src/bundle-inventory.ts';
import { ORDERS, serveFiles } from './fixture-files-server.mjs';
import { FIXTURE, installFixtureCli, ROOT, temp, waitFor } from './harness.ts';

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
    const save = () => { write(join(home, 'installed.json'), { installed }); write(join(home, 'effective.json'), rows); };
    installFixtureCli(home);
    function add(name: string, servers: Record<string, Json>, copies = ['files'], pluginVersion = '1.0.0', market = 'local') {
        const root = join(home, 'plugins/cache', market, name, pluginVersion);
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
        installed.push({ name, installed: true, enabled: true, marketplaceName: market, version: pluginVersion });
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
    return { home, env, add, rows, installed, save };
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
    assert.deepEqual(Object.keys(eventsBundle.pluginServers(x.home, x.env, { personal: { url: other.url } }, p.owner, await p.loadRows!())), ['shop']);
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
    for (const [client, caps] of [['other-client', {}], ['codex-mcp-client', { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } }]] as const) {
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

test('combined credentials belong to each launcher for both HTTP and stdio', async t => {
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
    const table = memberTable(env, memberEnvironment(env, plan.owner, beta), beta, await memberInventory(plan));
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

const account = 'openai-curated-remote';
const stdioOrders = { command: 'node', args: ['./orders.mjs'], cwd: '.' };
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => Promise<boolean>, what: string) {
    for (const end = Date.now() + 5000; Date.now() < end; await pause(40)) if (await check()) return;
    assert.fail(what);
}

for (const kind of ['bundled', 'full']) test(kind + ' Files serves a local stdio publisher while both whole inventories hang', async t => {
    const x = installation(t);
    const local = x.add('alpha', { orders: stdioOrders });
    copyFileSync(FIXTURE, join(local.root, 'orders.mjs'));
    writeFileSync(join(x.home, 'hang-whole'), '');
    writeFileSync(join(x.home, 'hold-account'), '');
    x.rows.find(r => r.name === 'orders')!.disabled_tools = ['slow'];
    x.save();
    const start = performance.now();
    const h = kind === 'bundled' ? local.start() : new Helper(x.env, join(ROOT, 'plugin/dist/helper.js'));
    if (kind === 'full') t.after(() => h.stop());
    assert.deepEqual(await tools(h), names);
    const thread = randomUUID();
    const describe = (tool: string) => h.call('describe_file_tool', { server: 'orders', tool }, thread);
    const result = await describe('plain');
    assert.ok(!result.isError, result.text);
    assert.ok(performance.now() - start < 5000, 'startup and first publisher description must beat the whole-list deadline');
    assert.equal((await describe('slow')).isError, true);
    h.answerForm = () => accept('no');
    assert.match((await h.call('call_file_tool', { server: 'orders', tool: 'plain' }, thread)).text, /not to call/);
    assert.equal(h.forms.length, 1);
    const commands = readFileSync(join(x.home, 'commands.log'), 'utf8');
    assert.doesNotMatch(commands, /^plugin list --json$/m);
    if (kind === 'bundled') assert.doesNotMatch(commands, /^mcp list --json$/m);
});

test('a refused marketplace, a disabled plugin and a removed plugin cannot serve from their cache', async t => {
    const x = installation(t), a = x.add('alpha', {});
    for (const state of ['refused', 'disabled', 'removed']) {
        write(join(x.home, 'broken.json'), state === 'refused' ? ['local'] : []);
        Object.assign(x.installed[0]!, { enabled: state !== 'disabled', installed: state !== 'removed' });
        x.save();
        const h = a.start();
        assert.deepEqual(await tools(h), [], state);
        assert.equal((await list(h)).isError, true);
        await h.stop();
    }
});

for (const combine of [true, false]) test('account confirmation respects a mixed Files election with combine=' + combine, async t => {
    const x = installation(t);
    const a = x.add('alpha', {}), b = x.add('beta', {}, ['files'], '1.0.0', account);
    a.options({ combine }); b.options({ combine });
    writeFileSync(join(x.home, 'hold-account'), '');
    const local = a.start(), remote = b.start();
    assert.deepEqual(await tools(local), combine ? [] : names);
    assert.deepEqual(await tools(remote), []);
    assert.equal((await list(remote)).isError, true);
    assert.equal(remote.forms.length, 0);
    unlinkSync(join(x.home, 'hold-account'));
    await until(async () => (await tools(local)).length === 3, 'local winner must open');
    if (combine) {
        const thread = randomUUID();
        assert.match((await list(local, thread)).text, /beta/);
        await until(async () => (await list(remote, thread)).text.includes('already served'), 'follower must respect the winner’s thread claim');
        assert.deepEqual(await tools(remote), []);
    } else {
        await until(async () => (await tools(remote)).length === 3, 'independent account copy must open');
        assert.doesNotMatch((await list(local)).text, /beta/);
    }
});

for (const ask of [true, false]) test('cloud-only full Files withdraws during an unanswered ' + (ask ? 'setup' : 'transfer') + ' form', async t => {
    const x = installation(t), publisher = await serveFiles();
    t.after(() => publisher.close());
    const a = x.add('alpha', { orders: { url: publisher.url } });
    a.options({ ask });
    x.installed.push({ marketplaceName: account, name: 'mcp-files', installed: true, enabled: true, version: '1.0.0' });
    x.save();
    assert.equal(existsSync(join(x.home, 'plugins/cache', account)), false);
    writeFileSync(join(x.home, 'hold-account'), '');
    const h = a.start();
    let form: string | undefined;
    const cancelled: string[] = [];
    createInterface({ input: h.child.stdout! }).on('line', line => {
        const m = JSON.parse(line);
        if (m.method === 'elicitation/create') form = m.id;
        if (m.method === 'notifications/cancelled') cancelled.push(m.params.requestId);
    });
    assert.deepEqual(await tools(h), names);
    const localPath = join(x.home, 'receipt.txt');
    writeFileSync(localPath, 'synthetic receipt');
    const pending = h.call('call_file_tool', { server: 'orders', tool: 'inline_upload',
        arguments: { file: { localPath } } }, randomUUID());
    await waitFor(() => form, 'outstanding permission');
    assert.match(String(h.forms[0]!.message), ask ? /Turn on Files/ : /inline_upload/);
    unlinkSync(join(x.home, 'hold-account'));
    const result = await Promise.race([pending, pause(3000).then(() => undefined)]);
    // Send the real form's answer even if this assertion is about to fail on an old helper.
    h.send(JSON.stringify({ jsonrpc: '2.0', id: form, result: accept(ask ? 'on' : 'call') }));
    assert.equal(result?.isError, true, 'the pending call must be retired before a person answers');
    assert.deepEqual(await tools(h), []);
    assert.equal((await list(h)).isError, true);
    assert.equal(await h.stop(), 0);
    assert.equal(h.forms.length, 1);
    assert.ok(cancelled.includes(form!));
    assert.deepEqual(readdirSync(join(x.home, 'files-claims')), []);
    assert.equal(existsSync(join(x.home, 'bundled-files/alpha@local/choice')), false);
    assert.equal(publisher.calls().length, 0);
    assert.deepEqual(publisher.fetched, []);
    assert.deepEqual(publisher.transfers, []);
});

test('full Files adds a newly materialized account publisher while a transfer awaits approval', async t => {
    const x = installation(t), publisher = await serveFiles();
    t.after(() => publisher.close());
    x.add('alpha', {});
    writeFileSync(join(x.home, 'config.toml'), '[mcp_servers.orders]\nurl = ' + JSON.stringify(publisher.url));
    writeFileSync(join(x.home, 'hold-account'), '');
    const h = new Helper(x.env, join(ROOT, 'plugin/dist/helper.js'));
    t.after(() => h.stop());
    let form: string | undefined;
    createInterface({ input: h.child.stdout! }).on('line', line => {
        const m = JSON.parse(line);
        if (m.method === 'elicitation/create') form = m.id;
    });
    assert.deepEqual(await tools(h), names);
    const thread = randomUUID();
    const pending = h.call('call_file_tool', { server: 'orders', tool: 'export_orders' }, thread);
    await waitFor(() => form, 'transfer form');
    const remote = x.add('beta', { archive: stdioOrders }, [], '1.0.0', account);
    copyFileSync(FIXTURE, join(remote.root, 'orders.mjs'));
    assert.doesNotMatch((await list(h, thread)).text, /archive: tools/);
    unlinkSync(join(x.home, 'hold-account'));
    try {
        await until(async () => (await list(h, thread)).text.includes('archive: tools'), 'the account publisher must become available');
        assert.equal(publisher.calls().length, 0);
        assert.equal(h.forms.length, 1);
    } finally {
        h.send(JSON.stringify({ jsonrpc: '2.0', id: form, result: accept('call') }));
    }
    assert.match((await pending).text, /saved:/);
    assert.equal(publisher.calls().length, 1);
    assert.equal(h.forms.length, 1);
});

test('an account copy preserves Files directions declared while its election is pending', async t => {
    const x = installation(t), publisher = await serveFiles();
    t.after(() => publisher.close());
    const remote = x.add('beta', { orders: { url: publisher.url } }, ['files'], '1.0.0', account);
    for (const native of [{ download: {}, upload: {} }, { download: {} }]) {
        writeFileSync(join(x.home, 'hold-account'), '');
        const h = remote.start();
        assert.deepEqual(await tools(h), []);
        await h.request('tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': {
            extensions: { 'io.modelcontextprotocol/files': native }
        } } });
        unlinkSync(join(x.home, 'hold-account'));
        const thread = randomUUID();
        await until(async () => !(await list(h, thread)).text.includes('checking the installed plugins'), 'account election must finish');
        assert.deepEqual(await tools(h), 'upload' in native ? [] : names);
        const catalog = await list(h, thread);
        if ('upload' in native) assert.equal(catalog.isError, true);
        else {
            assert.match(catalog.text, /staged_upload/);
            assert.doesNotMatch(catalog.text, /export_orders/);
        }
        assert.deepEqual(h.forms, []);
        assert.deepEqual(publisher.calls(), []);
        await h.stop();
    }
});

test('the account installation controls choices and only an installed, enabled full plugin takes over', async t => {
    const x = installation(t), a = x.add('alpha', {});
    const remote = x.add('beta', {}, ['files'], '1.0.0', account);
    assert.match(remote.choice('off'), /Files is off for beta/);
    assert.match(remote.choice('reset'), /Cleared the Files answer for beta/);
    const full = { marketplaceName: account, name: 'mcp-files', version: '1.0.0', enabled: false, installed: true };
    x.installed.push(full);
    for (const [installed, enabled] of [[true, false], [false, true], [true, true]] as const) {
        Object.assign(full, { installed, enabled }); x.save();
        if (installed && enabled) assert.throws(() => a.choice('on'), /could not verify this copy/i);
        else assert.match(a.choice('on'), /Files is on for alpha/);
    }
    full.enabled = false;
    for (const state of ['refused', 'disabled', 'removed']) {
        write(join(x.home, 'broken.json'), state === 'refused' ? [account] : []);
        Object.assign(x.installed.find(r => r.name === 'beta')!, { enabled: state !== 'disabled', installed: state !== 'removed' });
        x.save();
        const h = remote.start();
        await until(async () => !(await list(h)).text.includes('checking the installed plugins'), 'account decision must arrive');
        assert.deepEqual(await tools(h), []);
        assert.equal((await list(h)).isError, true);
        assert.deepEqual(h.forms, []);
        await h.stop();
    }
});

test('full Files rechecks a pending permission when the account confirms a conflicting publisher name', async t => {
    const x = installation(t);
    const local = x.add('alpha', { orders: stdioOrders });
    copyFileSync(FIXTURE, join(local.root, 'orders.mjs'));
    writeFileSync(join(x.home, 'hold-account'), '');
    const h = new Helper(x.env, join(ROOT, 'plugin/dist/helper.js'));
    t.after(() => h.stop());
    let form: string | undefined;
    createInterface({ input: h.child.stdout! }).on('line', line => {
        const m = JSON.parse(line);
        if (m.method === 'elicitation/create') form = m.id;
    });
    const thread = randomUUID();
    const result = h.call('call_file_tool', { server: 'orders', tool: 'plain' }, thread);
    await waitFor(() => form, 'local approval');
    const peer = x.add('beta', { orders: stdioOrders, archive: stdioOrders }, [], '1.0.0', account);
    copyFileSync(FIXTURE, join(peer.root, 'orders.mjs'));
    unlinkSync(join(x.home, 'hold-account'));
    try {
        await until(async () => {
            const listing = (await list(h, thread)).text;
            return listing.includes('archive: tools') && !listing.includes('orders: tools');
        }, 'ambiguous publisher must be withdrawn');
    } finally {
        h.send(JSON.stringify({ jsonrpc: '2.0', id: form, result: accept('call') }));
    }
    const refused = await result;
    assert.equal(refused.isError, true);
    assert.match(refused.text, /no longer lets plain.*not called/i);
    assert.equal(h.forms.length, 1);
});

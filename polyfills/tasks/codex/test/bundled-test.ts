import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { prepareGroup } from '../src/bundle-store.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { choose, FakeCodex, FIXTURE, idOf, newThread, ROOT, temp, waitFor, world } from './harness.ts';

type Json = Record<string, unknown>;
const json = (file: string, value: unknown) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
const sortedNames = Object.keys(DEFAULT_TOOL_NAMES).sort();

async function installation(t: TestContext, owners = ['alpha', 'beta']) {
    const w = await world();
    const home = realpathSync(w.codexHome);
    const root = (owner: string) => join(home, 'plugins/cache/local', owner, '1.0.0');
    const folder = (owner: string, family = 'tasks') => join(root(owner), 'lib', family);
    const entry = (owner: string, family = 'tasks') => join(folder(owner, family), 'helper.js');
    const rows: Json[] = [];
    const plugins = owners.map(name => ({ name, version: '1.0.0', marketplaceName: 'local', installed: true, enabled: true }));
    const cli = join(home, 'inventory.js');
    writeFileSync(cli, '#!' + process.execPath + '\n' + `const {readFileSync, appendFileSync} = require('node:fs');
const read = name => JSON.parse(readFileSync(process.env.CODEX_HOME+'/'+name));
const [kind, op, key] = process.argv.slice(2);
appendFileSync(process.env.CODEX_HOME+'/lookups', [kind, op, key].join(' ')+'\\n');
if (kind === 'queue') { appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({args:process.argv.slice(2)})+'\\n'); console.log('Queued message'); }
else if (kind === 'plugin' && op === 'marketplace') console.log(JSON.stringify({ marketplaces: read('plugins.json').installed.map(p => ({name:p.marketplaceName})) }));
else if (kind === 'plugin') console.log(JSON.stringify(read('plugins.json')));
else { if (process.env.TEST_DELAY_LOOKUP) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
const rows = read('rows.json'); console.log(JSON.stringify(op === 'list' ? rows : rows.find(r => r.name === key))); }
`, { mode: 0o700 });
    for (const owner of owners) {
        const servers: Record<string, Json> = {};
        json(join(root(owner), '.codex-plugin/plugin.json'), { name: owner, version: '1.0.0' });
        for (const family of ['tasks', 'events']) {
            const adapter = join(ROOT, '../../', family, 'codex');
            const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'));
            mkdirSync(folder(owner, family), { recursive: true });
            for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(folder(owner, family), to));
            servers[owner + '-' + family] = { command: 'node', args: ['./lib/' + family + '/helper.js', '--bundled'], cwd: '.' };
        }
        copyFileSync(FIXTURE, join(root(owner), 'jobs.mjs'));
        servers[owner] = { command: 'node', args: ['./jobs.mjs'], cwd: '.', env: { FIXTURE_LOG: join(w.dir, owner + '.log') } };
        json(join(root(owner), '.mcp.json'), { mcpServers: servers });
        for (const [name, d] of Object.entries(servers)) rows.push({ name, enabled: true, disabled_reason: null, auth_status: 'unsupported',
            enabled_tools: null, disabled_tools: ['echo'], transport: { type: 'stdio', ...d, cwd: root(owner), env_vars: [] } });
    }
    json(join(home, 'rows.json'), rows);
    const installed = (extra: Json[] = []) => json(join(home, 'plugins.json'), { installed: [...plugins, ...extra] });
    installed();
    const settings = (owner: string, values: Json) => json(join(folder(owner), 'bundle.json'), values);
    const marker = (owner: string, version: string) => json(join(folder(owner), 'package.json'), { name: 'mcp-tasks-codex', version, type: 'module' });
    const processes = new Set<FakeCodex>();
    t.after(async () => { for (const h of processes) if (h.child.exitCode === null && !h.child.signalCode) await h.close(); });
    const open = (owner: string, more: Record<string, string> = {}, family = 'tasks') => {
        const h = new FakeCodex(w, { entry: entry(owner, family), cwd: root(owner), args: ['--bundled'],
            env: { CODEX_HOME: home, MCP_TASKS_CODEX_BIN: cli, MCP_EVENTS_CODEX_BIN: cli, ...more } });
        processes.add(h);
        return h;
    };
    const choice = (owner: string, value: string) => execFileSync(process.execPath, [entry(owner), '--choice', value], {
        cwd: w.dir, env: { HOME: w.dir, CODEX_HOME: home, MCP_TASKS_CODEX_BIN: cli }, encoding: 'utf8'
    });
    return { w, home, root, rows, entry, settings, marker, choice, installed, open, plugins };
}

async function offered(h: FakeCodex) {
    await h.initialize();
    return ((await h.request('tools/list')).result as { tools: { name: string }[] }).tools.map(tool => tool.name).sort();
}
const namesIn = (text: string) => [...text.matchAll(/^- ([\w/-]+): offers Tasks/gm)].map(match => match[1]).sort();

test('a capability hint removes a redundant Codex family before discovery', async t => {
    const x = await installation(t);
    for (const owner of ['alpha', 'beta']) x.settings(owner, { skipServers: [owner] });
    for (const owner of ['alpha', 'beta']) {
        assert.deepEqual(await offered(x.open(owner)), []);
        assert.equal(existsSync(join(x.w.dir, owner + '.log')), false);
    }
    assert.equal(existsSync(join(x.home, 'lookups')), false, 'entirely excluded copies need no Codex lookup');
});

test('the installed Tasks and Events copies exclude one another, other publishers and personal servers', async t => {
    const x = await installation(t);
    x.settings('alpha', { combine: false });
    const thread = newThread();
    const h = x.open('alpha');
    assert.deepEqual(await offered(h), sortedNames);
    const catalog = await h.call('list_task_servers', {}, thread);
    assert.deepEqual(namesIn(catalog.text), ['alpha']);
    assert.doesNotMatch(catalog.text, /beta|jobs|alpha-events|alpha-tasks|echo/);
    assert.match(String(catalog.content[0]?.text), /Tasks is on for alpha.*--choice off/);
    assert.equal(h.asked.length, 0);
    assert.match((await h.call('start_task', { server: 'alpha', tool: 'echo' }, thread)).text, /disabled_tools/);
    h.respond = choose('no');
    assert.match((await h.call('start_task', { server: 'alpha', tool: 'slow' }, thread)).text, /chose not to start/);
    assert.equal(h.asked.length, 1);
    assert.doesNotMatch(readFileSync(join(x.w.dir, 'alpha.log'), 'utf8'), /"method":"tools\/call"/);
    assert.equal(existsSync(x.w.fixtureLog), false);
    assert.equal(existsSync(join(x.w.dir, 'beta.log')), false);
    const events = x.open('alpha', {}, 'events');
    await events.initialize();
    const e = await events.call('list_event_types', {}, thread);
    assert.doesNotMatch(e.text, /alpha-tasks|beta-tasks|alpha-events|beta-events/);
    assert.equal(readdirSync(join(x.home, 'tasks-claims')).length, 1);
    assert.ok(readdirSync(join(x.home, 'events-claims')).length > 0);
});

test('the enabled full Tasks plugin, global off, native Tasks and foreign clients keep the copy idle', async t => {
    const x = await installation(t, ['alpha']);
    x.installed([{ ...x.plugins[0], name: 'mcp-tasks', marketplaceName: 'elsewhere' }]);
    assert.deepEqual(await offered(x.open('alpha')), []);
    x.installed();
    assert.deepEqual(await offered(x.open('alpha', { MCP_TASKS_OFF: '1' })), []);
    const foreign = x.open('alpha');
    await foreign.request('initialize', { clientInfo: { name: 'other' } });
    assert.deepEqual((await foreign.request('tools/list')).result, { tools: [] });
    const native = x.open('alpha');
    await native.request('server/discover', { _meta: { 'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/tasks': {} } } } });
    assert.deepEqual(await offered(native), []);
    assert.equal(existsSync(join(x.home, 'tasks-claims')), false);
});

test('a saved off removes its owner from the elected copy and from its own tools', async t => {
    const x = await installation(t);
    assert.match(x.choice('beta', 'off'), /off for beta/);
    const h = x.open('alpha');
    assert.deepEqual(await offered(h), sortedNames);
    assert.deepEqual(namesIn((await h.call('list_task_servers', {}, newThread())).text), ['alpha']);
    assert.deepEqual(await offered(x.open('beta')), []);
    assert.match(x.choice('beta', 'reset'), /Cleared the Tasks answer/);
    assert.equal(existsSync(join(x.home, 'bundled-tasks/beta@local/choice')), false);
});

for (const answer of ['no', 'on']) test('publisher permission ' + answer + ' is saved separately from the task approval', async t => {
    const x = await installation(t, ['alpha']);
    x.settings('alpha', { ask: true });
    const h = x.open('alpha');
    assert.deepEqual(await offered(h), sortedNames);
    const thread = newThread();
    const args = { server: 'alpha', tool: 'long' };
    assert.match((await h.call('start_task', args, thread, { trigger: 'exec' })).text, /Tasks is off/);
    assert.equal(h.asked.length, 0);
    h.respond = params => choose(String(params.message).startsWith('Turn on Tasks') ? answer : 'no')();
    const result = await h.call('start_task', args, thread);
    assert.match(result.text, answer === 'no' ? /Tasks is off/ : /chose not to start/);
    const schema = h.asked[0]?.requestedSchema as { properties: { decision: { enumNames: string[] } } };
    assert.deepEqual(schema.properties.decision.enumNames, ['Not now', 'Turn on']);
    assert.equal(h.asked.length, answer === 'no' ? 1 : 2);
    assert.equal(readFileSync(join(x.home, 'bundled-tasks/alpha@local/choice'), 'utf8'), answer === 'no' ? 'off\n' : 'on\n');
    if (answer === 'no') assert.equal(existsSync(join(x.w.dir, 'alpha.log')), false);
    else assert.match(String(h.asked[1]?.message), /alpha-tasks calls this tool itself/);
});

test('version then name elect a single tool set, and a successor opens the same handle', async t => {
    const x = await installation(t);
    const thread = newThread();
    const a = x.open('alpha'), b = x.open('beta');
    assert.deepEqual(await offered(a), sortedNames);
    assert.deepEqual(await offered(b), []);
    assert.deepEqual(namesIn((await a.call('list_task_servers', {}, thread)).text), ['alpha', 'beta']);
    assert.match((await b.call('list_tasks', {}, thread)).text, /already served.*alpha-tasks/);
    a.respond = choose('start');
    const result = await a.call('start_task', { server: 'alpha', tool: 'slow' }, thread);
    const handle = idOf(result.text);
    assert.ok(handle, result.text);
    await waitFor(() => x.w.wakes().some(wake => wake.args.some(arg => arg.includes('mcp__alpha_tasks.get_task_result ' + handle))));
    await a.close();
    await b.close();
    x.marker('beta', '0.2.0');
    const successor = x.open('beta');
    assert.deepEqual(await offered(successor), sortedNames);
    assert.deepEqual(await offered(x.open('alpha')), []);
    const finished = await successor.call('get_task_result', { task: handle }, thread);
    assert.match(finished.text, /completed/);
    assert.equal(finished.isError, false);
    assert.equal((await successor.call('get_task', { task: handle }, newThread())).isError, true);
    assert.ok(existsSync(join(x.home, 'bundled-tasks/combined/threads', thread, 'tasks.json')));
    assert.equal(existsSync(join(x.home, 'mcp-tasks')), false);
});

test('a newer joining copy resumes an unfinished HTTP task and wakes with its own tool name', async t => {
    const x = await installation(t);
    const remote = await world({ http: true, fixtureEnv: { FIXTURE_TASK_MS: '2500' } });
    const url = /url = "([^"]+)"/.exec(readFileSync(join(remote.codexHome, 'config.toml'), 'utf8'))![1]!;
    const declaration = join(x.root('alpha'), '.mcp.json');
    const mcp = JSON.parse(readFileSync(declaration, 'utf8'));
    mcp.mcpServers.remote = { url };
    json(declaration, mcp);
    x.rows.push({ name: 'remote', enabled: true, disabled_reason: null, enabled_tools: null, disabled_tools: null, auth_status: 'unknown',
        transport: { type: 'streamable_http', url, bearer_token_env_var: null, http_headers: null, env_http_headers: null, http_headers_helper: null } });
    json(join(x.home, 'rows.json'), x.rows);
    x.plugins[1]!.enabled = false;
    x.installed();
    const thread = newThread();
    const first = x.open('alpha');
    await offered(first);
    first.respond = choose('start');
    const task = idOf((await first.call('start_task', { server: 'remote', tool: 'slow' }, thread)).text);
    assert.ok(task);
    await first.close();
    assert.equal(x.w.wakes().length, 0);
    x.plugins[1]!.enabled = true;
    x.installed();
    x.marker('beta', '1.0.0');
    const second = x.open('beta');
    await offered(second);
    assert.ok((await second.call('list_tasks', {}, thread)).text.includes(task));
    await waitFor(() => x.w.wakes().some(w => w.args.some(arg => arg.includes('mcp__beta_tasks.get_task_result ' + task))));
    const result = await second.call('get_task_result', { task }, thread);
    assert.match(result.text, /completed/);
    assert.ok(result.content.some(block => block.type === 'text'));
    assert.equal(remote.requests().filter(req => req.method === 'tools/call').length, 1);
});

test('combine false isolates stores and pollers in the same session', async t => {
    const x = await installation(t);
    x.settings('beta', { combine: false });
    const a = x.open('alpha'), b = x.open('beta');
    const thread = newThread();
    for (const h of [a, b]) assert.deepEqual(await offered(h), sortedNames);
    assert.deepEqual(namesIn((await a.call('list_task_servers', {}, thread)).text), ['alpha']);
    assert.deepEqual(namesIn((await b.call('list_task_servers', {}, thread)).text), ['beta']);
    b.respond = choose('start');
    const start = await b.call('start_task', { server: 'beta', tool: 'long' }, thread);
    const task = idOf(start.text);
    assert.ok(task);
    assert.equal((await a.call('get_task', { task }, thread)).isError, true);
    assert.ok(existsSync(join(x.home, 'bundled-tasks/beta@local/threads', thread, 'tasks.json')));
});

test('independent claims in one thread keep both pollers working and rejoin without exposing a disabled publisher', async t => {
    const x = await installation(t);
    x.settings('beta', { ask: true });
    const a = x.open('alpha'), b = x.open('beta');
    const thread = newThread();
    await offered(a);
    await offered(b);
    a.respond = choose('start');
    b.respond = form => choose(String(form.message).startsWith('Turn on Tasks') ? 'on' : 'start')();
    const first = idOf((await a.call('start_task', { server: 'alpha', tool: 'slow' }, thread)).text);
    const second = idOf((await b.call('start_task', { server: 'beta', tool: 'slow' }, thread)).text);
    assert.ok(first && second);
    await waitFor(() => x.w.wakes().length === 2);
    assert.equal((await b.call('get_task_result', { task: first }, thread)).isError, true);
    await a.close();
    await b.close();

    x.marker('beta', '0.2.0');
    const leader = x.open('beta');
    await offered(leader);
    for (const task of [first, second]) assert.match((await leader.call('get_task_result', { task }, thread)).text, /completed/);
    await leader.close();
    x.choice('beta', 'off');
    const alone = x.open('alpha');
    await offered(alone);
    assert.equal((await alone.call('get_task_result', { task: second }, thread)).isError, true);
    assert.ok(!(await alone.call('list_tasks', {}, thread)).text.includes(second));
    assert.match((await alone.call('get_task_result', { task: first }, thread)).text, /completed/);
    await alone.close();
    x.choice('beta', 'on');
    const restored = x.open('beta');
    await offered(restored);
    assert.match((await restored.call('get_task_result', { task: second }, thread)).text, /completed/);
});

test('a peer uses its private launcher variable and cannot borrow a literal from the leader', async t => {
    const x = await installation(t);
    for (const [owner, env, env_vars] of [['alpha', { ONLY_ALPHA: 'alpha-private-value' }, []], ['beta', { ONLY_BETA: 'beta-private-value' }, ['ONLY_ALPHA', 'UNRELATED']]] as const) {
        const path = join(x.root(owner), '.mcp.json');
        const mcp = JSON.parse(readFileSync(path, 'utf8'));
        const launcher = owner + '-tasks';
        Object.assign(mcp.mcpServers[launcher], { env, env_vars });
        Object.assign(x.rows.find(r => r.name === launcher)!.transport as Json, { env, env_vars });
        if (owner === 'beta') {
            const row = x.rows.find(r => r.name === owner)!;
            mcp.mcpServers.borrowed = { ...mcp.mcpServers.beta, env_vars: ['ONLY_ALPHA'] };
            x.rows.push({ ...row, name: 'borrowed', transport: { ...row.transport as Json, env_vars: ['ONLY_ALPHA'] } });
            mcp.mcpServers.ambient = { ...mcp.mcpServers.beta, env_vars: ['UNRELATED'] };
            x.rows.push({ ...row, name: 'ambient', transport: { ...row.transport as Json, env_vars: ['UNRELATED'] } });
            mcp.mcpServers.beta.env_vars = ['ONLY_BETA'];
            (row.transport as Json).env_vars = ['ONLY_BETA'];
        }
        json(path, mcp);
    }
    json(join(x.home, 'rows.json'), x.rows);
    const h = x.open('alpha', { ONLY_ALPHA: 'alpha-private-value', UNRELATED: 'ambient-secret' });
    await offered(h);
    const catalog = await h.call('list_task_servers', {}, newThread());
    assert.deepEqual(namesIn(catalog.text), ['alpha', 'beta']);
    assert.doesNotMatch(catalog.text, /borrowed|ambient/);
});

test('cancelling a modern publisher form leaves the choice unset and starts no server', async t => {
    const x = await installation(t, ['alpha']);
    x.settings('alpha', { ask: true });
    const h = x.open('alpha');
    await h.request('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'codex-mcp-client' }, capabilities: { elicitation: { form: {} } } });
    h.respond = () => new Promise(() => {});
    const result = h.call('list_task_servers', {}, newThread());
    await waitFor(() => h.asked[0]);
    const form = h.asked[0]!;
    assert.equal(form.mode, 'form');
    const schema = form.requestedSchema as { properties: { decision: { oneOf: { title: string }[] } } };
    assert.deepEqual(schema.properties.decision.oneOf.map(c => c.title), ['Not now', 'Turn on']);
    h.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } }) + '\n');
    assert.equal((await result).isError, true);
    assert.equal(existsSync(join(x.home, 'bundled-tasks/alpha@local/choice')), false);
    assert.equal(existsSync(join(x.w.dir, 'alpha.log')), false);
});

test('a successor finishes an interrupted store transfer before using the group', async () => {
    const home = temp(), thread = newThread();
    const members = ['alpha@local'];
    const sources = { jobs: { owner: members[0]!, name: 'jobs' } };
    const base = await prepareGroup(home, thread, 'combined', members, sources);
    const dir = join(base, 'threads', thread);
    const index = JSON.parse(readFileSync(join(dir, 'routing/publishers.json'), 'utf8'));
    const tasks = { tasks: [{ id: 't-123456', server: 'jobs', outcome: 'open' }], wakes: [] };
    json(join(dir, 'routing/transfer.json'), { stores: { combined: tasks }, index });
    await prepareGroup(home, thread, 'combined', members, sources);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'tasks.json'), 'utf8')), tasks);
    assert.equal(existsSync(join(dir, 'routing/transfer.json')), false);
});

test('the adapter build reproduces the installed Tasks copy and marker', () => {
    const out = temp();
    execFileSync(process.execPath, [join(ROOT, 'build.mjs'), out, join(out, 'bundle')], { stdio: 'ignore' });
    for (const name of ['helper.js', 'package.json']) assert.deepEqual(readFileSync(join(out, 'bundle', name)), readFileSync(join(ROOT, 'bundle', name)));
});

test('session hooks recover pending tasks once without calling the tool again or probing idle sessions', async t => {
    const x = await installation(t, ['alpha']);
    const thread = newThread();
    const log = join(x.w.dir, 'alpha.log');
    const first = x.open('alpha');
    await offered(first);
    await first.call('tasks_session_start', {}, newThread());
    assert.equal(existsSync(log), false);
    first.respond = choose('start');
    const result = await first.call('start_task', {server:'alpha', tool:'long'}, thread);
    assert.ok(idOf(result.text), result.text);
    await first.close();
    const next = x.open('alpha');
    await offered(next);
    const requests = () => readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line).method);
    const before = requests().length;
    await Promise.all([1,2].map(() => next.call('tasks_session_start', {}, thread, {trigger:null})));
    await waitFor(() => requests().slice(before).includes('tasks/get'));
    assert.equal(requests().filter(m => m === 'tools/call').length, 1);
    assert.equal(requests().slice(before).filter(m => m === 'tools/list').length, 1);
    assert.equal(next.asked.length, 0);
});

test('publisher skips only declared non-Tasks servers within a combined group', async t => {
    const x = await installation(t);
    x.settings('beta', {skipServers:['beta']});
    const h = x.open('alpha');
    await offered(h);
    assert.deepEqual(namesIn((await h.call('list_task_servers', {}, newThread())).text), ['alpha']);
    assert.equal(existsSync(join(x.w.dir, 'beta.log')), false);
});

// The combined entry is opt-in. Each test has its own installed plugin, CLI,
// server log, choices and state. The other publisher stays separately elected.
async function pairedInstallation(t: TestContext) {
    const x = await installation(t);
    const bin = join(x.home, 'codex');
    copyFileSync(join(x.home, 'inventory.js'), bin);
    const root = x.root('alpha');
    const mcp = join(root, '.mcp.json');
    const doc = JSON.parse(readFileSync(mcp, 'utf8'));
    const dir = join(root, 'lib/files');
    mkdirSync(dir, { recursive: true });
    for (const file of ['helper.js', 'package.json']) copyFileSync(join(ROOT, '../../files/codex/bundle', file), join(dir, file));
    const hash = createHash('sha256').update(readFileSync(join(dir, 'helper.js'))).digest('hex');
    const launch = { AGENTPOLYFILL_PAIR: 'tasks-files', AGENTPOLYFILL_FILES_SHA256: hash };
    Object.assign(doc.mcpServers['alpha-tasks'], { env: launch, env_vars: ['CODEX_HOME'] });
    delete doc.mcpServers.alpha.env;
    const jobs = join(root, 'jobs.mjs');
    writeFileSync(jobs, readFileSync(jobs, 'utf8').replace('process.env.FIXTURE_LOG', JSON.stringify(join(x.w.dir, 'alpha.log')))
        .replace('c.extensions = { [EXT]: {} }', "c.extensions = { [EXT]: {}, 'io.modelcontextprotocol/files': {} }"));
    json(mcp, doc);
    for (const row of x.rows) if (row.name === 'alpha' || row.name === 'alpha-tasks') {
        row.transport = { type: 'stdio', env_vars: [], ...doc.mcpServers[row.name], cwd: root };
    }
    json(join(x.home, 'rows.json'), x.rows);
    const start = (more = {}) => x.open('alpha', { PATH: x.home + delimiter + dirname(process.execPath), MCP_TASKS_CODEX_BIN: bin, ...launch, ...more });
    return { ...x, start, doc, mcp };
}

test('a paired launcher scopes calls to one owner and checks effective tool rules once per thread', async t => {
    const x = await pairedInstallation(t);
    const h = x.start();
    assert.deepEqual(await offered(h), [...sortedNames, 'list_file_servers', 'describe_file_tool', 'call_file_tool'].sort());
    const lookups = () => readFileSync(join(x.home, 'lookups'), 'utf8').split('\n');
    assert.equal(lookups().filter(line => line === 'plugin list --json').length, 2); // local + account
    assert.equal(existsSync(join(x.w.dir, 'alpha.log')), false);
    const thread = newThread();
    const catalog = await h.call('list_task_servers', {}, thread);
    assert.deepEqual(namesIn(catalog.text), ['alpha']);
    assert.doesNotMatch(catalog.text, /echo|beta/);
    await h.call('list_task_servers', {}, thread);
    assert.equal(lookups().filter(line => line === 'mcp get alpha').length, 1);
    const fileArgs = { server: 'alpha', tool: 'long' };
    const description = await h.call('describe_file_tool', fileArgs, thread);
    assert.equal(description.isError, false, description.text);
    const row = x.rows.find(r => r.name === 'alpha')!;
    row.disabled_tools = ['echo', 'long'];
    json(join(x.home, 'rows.json'), x.rows);
    const second = await h.call('list_task_servers', {}, newThread());
    assert.doesNotMatch(second.text, /\blong\b/);
    assert.equal((await h.call('describe_file_tool', fileArgs, newThread())).isError, true);
    assert.equal(lookups().filter(line => line === 'mcp get alpha').length, 4); // two independent checks per family
    assert.equal((await h.call('call_file_tool', { server: 'beta', tool: 'long', arguments: {} }, thread)).isError, true);
    assert.equal((await h.call('start_task', { server: 'beta', tool: 'long', arguments: {} }, thread)).isError, true);
    assert.equal((await h.call('constructor', {}, thread)).isError, true);
    assert.equal(existsSync(join(x.w.dir, 'beta.log')), false);
    assert.doesNotMatch(readFileSync(join(x.w.dir, 'alpha.log'), 'utf8'), /"method":"tools\/call"/);
    assert.deepEqual(h.asked, []);
});

test('a paired launcher withdraws each native family independently, including a late capability', async t => {
    const x = await pairedInstallation(t);
    const h = x.start();
    await h.request('server/discover', { _meta: { 'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/tasks': {} } } } });
    assert.deepEqual(await offered(h), ['call_file_tool', 'describe_file_tool', 'list_file_servers']);
    const native = { extensions: { 'io.modelcontextprotocol/files': { upload: {}, download: {} } } };
    const later = await h.request('tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': native } });
    assert.deepEqual(later.result, { tools: [] });
    assert.equal((await h.call('list_file_servers', {}, newThread())).isError, true);
    const next = x.start();
    await next.initialize(native);
    const list = (await next.request('tools/list')).result as { tools: { name: string }[] };
    assert.deepEqual(list.tools.map(tool => tool.name).sort(), sortedNames);
    assert.equal(existsSync(join(x.w.dir, 'alpha.log')), false);
});

test('a paired launcher refuses scope drift and keeps each family’s off switch independent', async t => {
    const x = await pairedInstallation(t);
    assert.deepEqual(await offered(x.start({ MCP_FILES_OFF: '1' })), sortedNames);
    assert.deepEqual(await offered(x.start({ MCP_TASKS_OFF: '1' })), ['call_file_tool', 'describe_file_tool', 'list_file_servers']);
    for (const other of [{ extra: x.doc.mcpServers.alpha }, { alpha: { ...x.doc.mcpServers.alpha, env_vars: ['SECRET'] } }]) {
        json(x.mcp, { mcpServers: { ...x.doc.mcpServers, ...other } });
        assert.deepEqual(await offered(x.start()), []);
    }
    assert.equal(existsSync(join(x.w.dir, 'alpha.log')), false);
});

test('a paired launcher correlates concurrent forms even when replies arrive in reverse order', async t => {
    const x = await pairedInstallation(t);
    const h = x.start(), thread = newThread();
    await offered(h);
    let finish: ((decision: Json) => void) | undefined;
    h.respond = () => new Promise(resolve => { finish = resolve; });
    const pending = h.call('start_task', { server: 'alpha', tool: 'long', arguments: { text: 'task-only' } }, thread);
    await waitFor(() => finish);
    const calls = () => readFileSync(join(x.w.dir, 'alpha.log'), 'utf8').trim().split('\n')
        .map(line => JSON.parse(line)).filter(row => row.method === 'tools/call');
    try {
        h.respond = choose('no');
        const file = await h.call('call_file_tool', { server: 'alpha', tool: 'slow', arguments: { text: 'file-only' } }, thread);
        assert.match(file.text, /chose not to call/);
        assert.equal(h.asked.length, 2);
        assert.doesNotMatch(JSON.stringify(h.asked[0]), /file-only/);
        assert.doesNotMatch(JSON.stringify(h.asked[1]), /task-only/);
        assert.deepEqual(calls(), []);
    } finally {
        finish!(choose('start')());
    }
    const task = idOf((await pending).text);
    assert.deepEqual(calls().map(row => row.params.name), ['long']);
    await h.call('cancel_task', { task }, thread);
});

test('paired discovery joins only concurrent Codex lookups for the same thread', async t => {
    const x = await pairedInstallation(t);
    const h = x.start({ TEST_DELAY_LOOKUP: '1' });
    await offered(h);
    const list = (a: string, b: string) => Promise.all([h.call('list_task_servers', {}, a), h.call('list_file_servers', {}, b)]);
    const count = () => readFileSync(join(x.home, 'lookups'), 'utf8').split('\n').filter(line => line === 'mcp get alpha').length;
    const thread = newThread();
    for (const result of await list(thread, thread)) assert.match(result.text, /alpha/);
    assert.equal(count(), 1);
    await list(newThread(), newThread());
    assert.equal(count(), 3);
});

test('changing paired launchers preserves the task handle without another tools/call', async t => {
    const x = await pairedInstallation(t);
    const thread = newThread();
    const h = x.start();
    await offered(h);
    h.respond = choose('start');
    const task = idOf((await h.call('start_task', { server: 'alpha', tool: 'slow' }, thread)).text);
    assert.ok(task);
    await waitFor(() => x.w.wakes().length === 1);
    await h.close();
    const row = x.rows.find(r => r.name === 'alpha-tasks')!;
    const saved = row.transport;
    const single = structuredClone(x.doc);
    delete single.mcpServers['alpha-tasks'].env;
    delete single.mcpServers['alpha-tasks'].env_vars;
    row.transport = { type: 'stdio', env_vars: [], ...single.mcpServers['alpha-tasks'], cwd: x.root('alpha') };
    json(x.mcp, single);
    json(join(x.home, 'rows.json'), x.rows);
    const separate = x.open('alpha');
    await offered(separate);
    assert.match((await separate.call('get_task_result', { task }, thread)).text, /completed/);
    await separate.close();
    row.transport = saved;
    json(x.mcp, x.doc);
    json(join(x.home, 'rows.json'), x.rows);
    const upstream = x.rows.find(r => r.name === 'alpha')!;
    const prior = upstream.disabled_tools;
    upstream.disabled_tools = ['echo', 'slow'];
    json(join(x.home, 'rows.json'), x.rows);
    const restricted = x.start();
    await offered(restricted);
    assert.ok(!(await restricted.call('list_tasks', {}, thread)).text.includes(task));
    await restricted.close();
    upstream.disabled_tools = prior;
    json(join(x.home, 'rows.json'), x.rows);
    const again = x.start();
    await offered(again);
    assert.match((await again.call('get_task_result', { task }, thread)).text, /completed/);
    assert.equal((readFileSync(join(x.w.dir, 'alpha.log'), 'utf8').match(/"method":"tools\/call"/g) ?? []).length, 1);
});

for (const [name, decision] of [['start_task', 'start'], ['call_file_tool', 'call']] as const) {
    test('paired ' + name + ' checks Codex again when policy changes during approval', async t => {
        const x = await pairedInstallation(t);
        const h = x.start();
        await offered(h);
        h.respond = () => {
            x.rows.find(row => row.name === 'alpha')!.disabled_tools = ['slow'];
            json(join(x.home, 'rows.json'), x.rows);
            return choose(decision)();
        };
        const result = await h.call(name, { server: 'alpha', tool: 'slow', arguments: { text: 'review' } }, newThread());
        assert.match(result.text, /configuration changed/);
        assert.doesNotMatch(readFileSync(join(x.w.dir, 'alpha.log'), 'utf8'), /"method":"tools\/call"/);
    });
}

test('paired Tasks stays usable without loading Files and refuses a replaced sibling at first use', async t => {
    const x = await pairedInstallation(t);
    const h = x.start();
    assert.ok((await offered(h)).includes('list_file_servers'));
    const file = join(x.root('alpha'), 'lib/files/helper.js');
    writeFileSync(file, 'throw Error("replaced")');
    const thread = newThread();
    assert.deepEqual(namesIn((await h.call('list_task_servers', {}, thread)).text), ['alpha']);
    const reply = await h.request('tools/call', { name: 'list_file_servers', arguments: {}, _meta: { threadId: thread } });
    assert.ok(reply.error || (reply.result as { isError?: boolean })?.isError);
    assert.equal(readFileSync(join(x.w.dir, 'alpha.log'), 'utf8').split('"method":"server/discover"').length - 1, 1);
    assert.deepEqual(h.asked, []);
});

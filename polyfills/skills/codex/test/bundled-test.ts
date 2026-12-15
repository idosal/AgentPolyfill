import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FAKE_CODEX, Helper, waitFor } from '../../../events/codex/test/harness.ts';
import { Fixture, scenarioOf, skill, temp } from './harness.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const eventRoot = join(root, '../../events/codex');
const names = ['list_skills', 'load_skill', 'read_skill_file', 'list_skill_directory'];
const json = (file: string, value: unknown) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
const tools = async (helper: Helper) => ((await helper.request('tools/list')).result as { tools: { name: string }[] }).tools.map(t => t.name);

function setup(t: TestContext, owners = ['alpha']) {
    const dir = realpathSync.native(temp()), home = join(dir, 'cx'), bin = join(dir, 'bin');
    const fake = process.platform === 'win32' ? join(bin, 'node_modules/@openai/codex/bin/codex.js') : join(bin, 'codex');
    mkdirSync(dirname(fake), { recursive: true });
    copyFileSync(FAKE_CODEX, fake);
    chmodSync(fake, 0o700);
    const inventory = join(dir, 'rows');
    const env = { PATH: bin + delimiter + process.env.PATH, HOME: dir, USERPROFILE: dir,
        FAKE_CODEX_INVENTORY: inventory, MCP_EVENTS_CODEX_BIN: fake };
    const installed: { name: string; marketplaceName: string; version: string; enabled: boolean; installed: boolean }[] = [];
    const rows: Record<string, unknown>[] = [];
    const cache = (owner: string) => join(home, 'plugins/cache/local', owner, '1');
    const folder = (owner: string) => join(cache(owner), 'lib/skills');
    const entry = (owner: string) => join(folder(owner), 'helper.js');
    const fixtures = new Map<string, Fixture>();
    function add(owner: string, withCopy: boolean) {
        const plugin = cache(owner);
        json(join(plugin, '.codex-plugin/plugin.json'), { name: owner, version: '1', mcpServers: './.mcp.json' });
        const f = new Fixture(scenarioOf([skill('guide', { 'note.txt': 'A note.' })]));
        fixtures.set(owner, f);
        copyFileSync(f.config.args![1]!, join(plugin, 'publisher.mts'));
        const decl = { command: 'node', args: ['./publisher.mts'], cwd: '.', env: f.config.env };
        const servers: Record<string, typeof decl | Record<string, unknown>> = { [owner]: decl, shadowed: decl };
        if (withCopy) {
            cpSync(join(root, 'bundle'), folder(owner), { recursive: true });
            cpSync(join(eventRoot, 'plugin/dist'), join(plugin, 'lib/events'), { recursive: true });
            for (const family of ['skills', 'events']) {
                servers[owner + '-' + family] = { command: 'node', args: ['./lib/' + family + '/helper.js', '--bundled'], cwd: '.' };
            }
        }
        json(join(plugin, '.mcp.json'), { mcpServers: servers });
        for (const [name, server] of Object.entries(servers)) rows.push({ name, enabled: true, disabled_reason: null,
            auth_status: 'unsupported', transport: { type: 'stdio', env_vars: [], ...server, cwd: plugin } });
        installed.push({ name: owner, version: '1', marketplaceName: 'local', enabled: true, installed: true });
    }
    for (const owner of owners) add(owner, true);
    add('unrelated', false);
    writeFileSync(join(home, 'config.toml'), '[mcp_servers.shadowed]\nenabled = false\ncommand = "personal"\n[mcp_servers.personal]\ncommand = "personal"\n');
    const save = () => { json(inventory + '.plugin', { installed }); json(inventory + '.mcp', rows); };
    save();
    const start = (owner: string, overrides = {}, family = 'skills', flags = ['--bundled']) => {
        const h = new Helper({ ...env, CODEX_HOME: home, ...overrides }, join(cache(owner), 'lib', family, 'helper.js'), flags);
        t.after(() => h.stop().then(() => {}));
        return h;
    };
    const choose = (owner: string, value: string) => execFileSync(process.execPath, [entry(owner), '--choice', value], { env, encoding: 'utf8' });
    const stubs = () => {
        const path = join(dir, '.agents/skills');
        return existsSync(path) ? readdirSync(path).filter(name => name.startsWith('bundled-skills-')).map(name => join(path, name)) : [];
    };
    function declare(owner: string, name: string, spec: Record<string, unknown>) {
        const file = join(cache(owner), '.mcp.json');
        const config = JSON.parse(readFileSync(file, 'utf8'));
        config.mcpServers[name] = spec;
        json(file, config);
        const transport = { type: 'stdio', env_vars: [], ...spec, cwd: cache(owner) };
        const row = rows.find(r => r.name === name && (r.transport as { cwd: string }).cwd === cache(owner));
        if (row) row.transport = transport;
        else rows.push({ name, enabled: true, disabled_reason: null, auth_status: 'unsupported', transport });
        save();
    }
    return { dir, home, env, installed, save, fixtures, folder, entry, start, choose, stubs, declare };
}

test('the installed copy publishes only owner stubs and retains the load question beside Events', async t => {
    const x = setup(t);
    const h = x.start('alpha', { CODEX_HOME: '', MCP_SKILLS_STATE: x.dir, MCP_SKILLS_STUBS: x.dir }, 'skills', []);
    const thread = randomUUID();
    assert.deepEqual(await tools(h), names);
    await waitFor(() => x.stubs().some(dir => readdirSync(dir, { recursive: true, encoding: 'utf8' }).some(f => f.endsWith('SKILL.md'))));
    assert.equal(x.stubs().length, 1);
    const folder = x.stubs()[0]!;
    const file = readdirSync(folder, { recursive: true, encoding: 'utf8' }).find(f => f.endsWith('SKILL.md'))!;
    assert.match(readFileSync(join(folder, file), 'utf8'), /alpha-skills:alpha:guide/);
    const list = await h.call('list_skills', {}, thread);
    assert.match(list.text, /MCP server "alpha": 1 skill/);
    assert.doesNotMatch(list.text, /unrelated|shadowed|personal|alpha-events|not connected/i);
    assert.match(list.notice!, /--choice off/);
    assert.deepEqual(h.forms, []);
    const args = { server: 'alpha', uri: 'skill://guide/SKILL.md' };
    h.answerForm = () => ({ action: 'accept', content: { decision: 'no' } });
    assert.equal((await h.call('load_skill', args, thread)).isError, true);
    assert.equal(x.fixtures.get('alpha')!.requests('resources/read').length, 0);
    h.answerForm = () => ({ action: 'accept', content: { decision: 'load' } });
    assert.match((await h.call('load_skill', args, thread)).text, /Body of guide/);
    assert.equal(h.forms.length, 2);
    assert.equal((await h.call('read_skill_file', { server: 'alpha', skill: args.uri, path: 'note.txt' }, randomUUID())).isError, true);
    const events = x.start('alpha', {}, 'events');
    assert.equal((await tools(events)).length, 6);
    const catalog = await events.call('list_event_types', {}, thread);
    assert.equal(catalog.isError, false, catalog.text);
    assert.doesNotMatch(catalog.text, /alpha-skills|unrelated|shadowed|personal/);
    assert.deepEqual(x.fixtures.get('unrelated')!.requests(), []);
    assert.ok(existsSync(join(x.home, 'skills-claims')) && existsSync(join(x.home, 'events-claims')));
    await h.stop();
    assert.deepEqual(x.stubs(), []);
    assert.equal(existsSync(join(x.home, 'mcp-skills')), false);
});

test('both global switches, the enabled full plugin, other clients and native Skills leave the copy idle', async t => {
    const x = setup(t);
    for (const off of ['MCP_SKILLS_DISABLED', 'MCP_SKILLS_OFF']) assert.deepEqual(await tools(x.start('alpha', { [off]: '1' })), []);
    for (const [name, capabilities] of [['other-client', {}], ['codex-mcp-client', { extensions: { 'io.modelcontextprotocol/skills': {} } }]]) {
        const h = x.start('alpha');
        await h.request('initialize', { clientInfo: { name }, capabilities });
        assert.deepEqual(await tools(h), []);
    }
    x.installed.push({ ...x.installed[0]!, name: 'mcp-skills', marketplaceName: 'other' });
    x.save();
    assert.deepEqual(await tools(x.start('alpha')), []);
    assert.deepEqual(x.fixtures.get('alpha')!.requests(), []);
    assert.deepEqual(x.stubs(), []);
    x.installed.at(-1)!.enabled = false;
    x.save();
    assert.deepEqual(await tools(x.start('alpha')), names);
});

for (const decision of ['no', 'on']) test('opt-in saves ' + decision + ' only from a user turn', async t => {
    const x = setup(t), file = join(x.home, 'bundled-skills/alpha@local/choice');
    json(join(x.folder('alpha'), 'bundle.json'), { ask: true });
    const h = x.start('alpha'), thread = randomUUID();
    assert.deepEqual(await tools(h), names);
    assert.equal((await h.call('list_skills', {}, thread, 'exec')).isError, true);
    assert.equal(existsSync(file), false);
    assert.deepEqual(x.fixtures.get('alpha')!.requests(), []);
    h.answerForm = () => ({ action: 'accept', content: { decision } });
    const r = await h.call('list_skills', {}, thread, 'composer');
    assert.equal(r.isError, decision === 'no');
    assert.equal(h.forms.length, 1);
    assert.match(String(h.forms[0]!.message), /Turn on Skills for alpha/);
    assert.match(JSON.stringify(h.forms[0]), /Not now.*Turn on/);
    await h.call('list_skills', {}, thread);
    assert.equal(h.forms.length, 1);
    assert.equal(readFileSync(file, 'utf8'), decision === 'on' ? 'on\n' : 'off\n');
    if (decision === 'no') assert.deepEqual(x.fixtures.get('alpha')!.requests(), []);
    else assert.match(r.text, /MCP server "alpha": 1 skill/);
});

for (const newer of [false, true]) test(newer ? 'the newer copy serves both publishers' : 'plugin name breaks a version tie', async t => {
    const x = setup(t, ['beta', 'alpha']);
    if (newer) json(join(x.folder('beta'), 'package.json'), { name: 'mcp-skills-codex', version: '1.0.0', type: 'module' });
    const leader = newer ? 'beta' : 'alpha';
    const backup = x.start(newer ? 'alpha' : 'beta');
    assert.deepEqual(await tools(backup), []);
    const h = x.start(leader), thread = randomUUID();
    const answer = await h.call('list_skills', {}, thread);
    assert.match((await backup.call('list_skills', {}, thread)).text, /already served/);
    assert.match(answer.text, /MCP server "alpha": 1 skill/);
    assert.match(answer.text, /MCP server "beta": 1 skill/);
    assert.equal(x.stubs().length, 1);
    assert.equal(x.fixtures.get('alpha')!.requests('skills/list').length, 1);
    assert.equal(x.fixtures.get('beta')!.requests('skills/list').length, 1);
});

test('a skill approval survives a change of group and stays with its original publisher', async t => {
    const x = setup(t, ['alpha', 'beta']);
    const beta = x.installed.find(row => row.name === 'beta')!;
    beta.enabled = false;
    x.save();
    const args = { server: 'alpha', uri: 'skill://guide/SKILL.md' };
    const first = x.start('alpha');
    first.answerForm = () => ({ action: 'accept', content: { decision: 'load' } });
    assert.match((await first.call('load_skill', args, randomUUID())).text, /Body of guide/);
    assert.equal(first.forms.length, 1);
    await first.stop();

    beta.enabled = true;
    x.save();
    const combined = x.start('alpha');
    combined.answerForm = () => ({ action: 'accept', content: { decision: 'no' } });
    assert.match((await combined.call('load_skill', args, randomUUID())).text, /Body of guide/);
    assert.equal(combined.forms.length, 0);
    assert.equal((await combined.call('load_skill', { ...args, server: 'beta' }, randomUUID())).isError, true);
    assert.equal(combined.forms.length, 1);
});

test('separate copies own separate stub folders and a saved off excludes a peer from the union', async t => {
    const x = setup(t, ['alpha', 'beta']);
    json(join(x.folder('beta'), 'bundle.json'), { combine: false });
    const alpha = x.start('alpha'), beta = x.start('beta'), thread = randomUUID();
    assert.doesNotMatch((await alpha.call('list_skills', {}, thread)).text, /"beta"/);
    assert.doesNotMatch((await beta.call('list_skills', {}, thread)).text, /"alpha"/);
    assert.equal(x.stubs().length, 2);
    await beta.stop();
    assert.equal(x.stubs().length, 1);
    await alpha.stop();
    json(join(x.folder('beta'), 'bundle.json'), {});
    assert.match(x.choose('beta', 'off'), /Skills is off for beta/);
    assert.deepEqual(await tools(x.start('beta')), []);
    const list = await x.start('alpha').call('list_skills', {}, randomUUID());
    assert.doesNotMatch(list.text, /"beta"/);
    assert.match(list.text, /"alpha"/);
    assert.match(x.choose('beta', 'reset'), /Cleared the Skills answer for beta/);
});

test('two windows share one stub writer and cannot serve the same thread twice', async t => {
    const x = setup(t), first = x.start('alpha'), second = x.start('alpha'), thread = randomUUID();
    await first.call('list_skills', {}, thread);
    assert.match((await second.call('list_skills', {}, thread)).text, /already served/);
    assert.match((await second.call('list_skills', {}, randomUUID())).text, /"alpha"/);
    await second.stop();
    assert.equal(x.stubs().length, 1);
    await first.stop();
    assert.deepEqual(x.stubs(), []);
});

test('a merged listing qualifies repeated names and resolves a peer’s variables in its own launcher', async t => {
    const x = setup(t, ['alpha', 'beta']);
    const launcher = { command: 'node', args: ['./lib/skills/helper.js', '--bundled'], cwd: '.' };
    x.declare('alpha', 'alpha-skills', { ...launcher, env: { ALPHA_ONLY: 'alpha' } });
    x.declare('beta', 'beta-skills', { ...launcher, env: { BETA_ONLY: 'beta' }, env_vars: ['ALPHA_ONLY', 'UNRELATED'] });
    for (const owner of ['alpha', 'beta']) {
        const decl = { command: 'node', args: ['./publisher.mts'], cwd: '.', env: x.fixtures.get(owner)!.config.env };
        x.declare(owner, 'guides', { ...decl, env_vars: [owner.toUpperCase() + '_ONLY'] });
        if (owner === 'beta') x.declare(owner, 'ambient', { ...decl, env_vars: ['UNRELATED'] });
        if (owner === 'beta') x.declare(owner, 'wrong-credentials', { ...decl, env_vars: ['ALPHA_ONLY'] });
    }
    const h = x.start('alpha', { ALPHA_ONLY: 'alpha', UNRELATED: 'ambient-secret' });
    const answer = await h.call('list_skills', {}, randomUUID());
    assert.match(answer.text, /MCP server "alpha\/guides": 1 skill/);
    assert.match(answer.text, /MCP server "beta\/guides": 1 skill/);
    assert.doesNotMatch(answer.text, /wrong-credentials|ambient/);
});

test('after a hard stop, an inactive copy removes its stale marked stub folder', async t => {
    const x = setup(t);
    const served = x.start('alpha');
    await served.call('list_skills', {}, randomUUID());
    const folder = x.stubs()[0]!;
    served.child.kill('SIGKILL');
    await served.exited;
    assert.ok(existsSync(folder));
    assert.deepEqual(await tools(x.start('alpha', { MCP_SKILLS_OFF: '1' })), []);
    assert.equal(existsSync(folder), false);
    // A personal directory at the same path carries no writer marker.
    mkdirSync(folder);
    writeFileSync(join(folder, 'personal.txt'), 'mine');
    assert.deepEqual(await tools(x.start('alpha', { MCP_SKILLS_OFF: '1' })), []);
    assert.equal(readFileSync(join(folder, 'personal.txt'), 'utf8'), 'mine');
});

test('the adapter build reproduces both files shipped for the copy', () => {
    const out = temp();
    execFileSync(process.execPath, [join(root, 'build.mjs'), out], { stdio: 'ignore' });
    for (const file of ['helper.js', 'package.json']) {
        assert.deepEqual(readFileSync(join(out, 'bundle', file)), readFileSync(join(root, 'bundle', file)));
    }
});

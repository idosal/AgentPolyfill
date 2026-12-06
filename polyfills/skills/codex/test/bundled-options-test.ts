import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { DEFAULT_IDENTITY, skillsOff, type Identity } from '../../core/src/identity.ts';
import type { Listed } from '../../core/src/skills.ts';
import { mergeServerTables, type TableMember } from '../../core/src/upstream.ts';
import { App } from '../src/app.ts';
import { serve, TOOLS } from '../src/mcp.ts';
import { Store } from '../src/store.ts';
import { removeStubFolder, renderStub, stubNames, stubPath, stubRootOf, syncStubs } from '../src/stubs.ts';
import { Fixture, scenarioOf, skill, temp } from './harness.ts';

const identity: Identity = {
    pluginName: 'garden-skills', serverTitle: 'Garden skills', clientName: 'garden-client',
    skillPrefix: 'garden-guides', stubFolder: 'garden-stubs', stateFolder: 'garden-state',
    approvalsFile: 'allowed.json', serversFile: 'known.json', settingsFile: 'config.json', logFile: 'garden.log',
    listSkills: 'garden_list', loadSkill: 'garden_load', readSkillFile: 'garden_read',
    listSkillDirectory: 'garden_directory', serverDescription: 'The publisher listed by Garden.'
};
const item: Listed = {
    label: 'garden/docs', entry: { uri: 'skill://guide/SKILL.md', frontmatter: { name: 'guide', description: 'A guide.' }, resources: 'dynamic' },
    fetchedAt: 0, ttlMs: 0
};
const listing = { listed: new Map([[item.label, [item]]]), keep: new Set<string>() };
const empty = { listed: new Map<string, Listed[]>(), keep: new Set<string>() };

test('the full adapter keeps its exact public names and filenames', () => {
    assert.deepEqual(DEFAULT_IDENTITY, {
        pluginName: 'mcp-skills', serverTitle: 'MCP Skills (polyfill)', clientName: 'mcp-skills-codex',
        skillPrefix: 'mcp-skills', stubFolder: 'mcp-skills-served', stateFolder: 'mcp-skills',
        approvalsFile: 'approvals.json', serversFile: 'servers.json', settingsFile: 'settings.json', logFile: 'mcp-skills.log',
        listSkills: 'list_skills', loadSkill: 'load_skill', readSkillFile: 'read_skill_file', listSkillDirectory: 'list_skill_directory',
        serverDescription: "The MCP server that serves the skill, by its name in the user's Codex config."
    });
    const home = temp();
    assert.equal(stubRootOf(home), join(home, '.agents', 'skills', 'mcp-skills-served'));
    assert.equal(Store.inHome(home).dir, join(home, 'mcp-skills'));
    assert.deepEqual(TOOLS.map(t => t.name), ['list_skills', 'load_skill', 'read_skill_file', 'list_skill_directory']);
    const local = { ...item, label: 'docs' };
    const name = stubNames([local]).get(local)!;
    assert.equal(name, 'mcp-skills:docs:guide');
    // The full adapter's serialized tool definitions and complete SKILL.md, including whitespace.
    const digest = (text: string) => createHash('sha256').update(text).digest('hex');
    assert.equal(digest(JSON.stringify(TOOLS)), '440dcbab5e5bd17a034232b3609373f278ddc9886ddef9817af1d9c25ae3d090');
    assert.equal(digest(renderStub(local, name)), '6789aa04b6c4f363a64dfe0745f130cbf07956a055a879200938c83e42571f7b');
});

test('each stub sync prunes only its own folder, including qualified server names', () => {
    const home = temp(), full = stubRootOf(home), copy = stubRootOf(home, identity);
    const path = (root: string) => stubPath(root, item.label, item.entry.uri);
    syncStubs(full, listing);
    syncStubs(copy, listing, { identity, canWrite: true });
    assert.ok(readFileSync(path(full), 'utf8').includes('mcp-skills:garden/docs:guide'));
    const text = readFileSync(path(copy), 'utf8');
    assert.ok(text.includes('garden-guides:garden/docs:guide'));
    assert.ok(text.includes('the `garden_load` tool of the `garden-skills` MCP server'));
    assert.ok(text.includes('with `garden_read`'));
    assert.ok(!readdirSync(copy).includes('garden'));
    syncStubs(copy, empty, { identity, canWrite: true });
    assert.ok(existsSync(path(full)) && !existsSync(path(copy)));
    syncStubs(copy, listing, { identity, canWrite: true });
    syncStubs(full, empty);
    assert.ok(existsSync(path(copy)) && !existsSync(path(full)));
});

test('a writer without the claim creates nothing and preserves the current listing', () => {
    const home = temp(), root = stubRootOf(home, identity);
    assert.deepEqual(syncStubs(root, listing, { canWrite: false }), { written: 0, removed: 0, omitted: 0 });
    assert.deepEqual(readdirSync(home), []);
    let leader = true;
    const options = { identity, canWrite: () => leader };
    syncStubs(root, listing, options);
    leader = false;
    syncStubs(root, empty, options);
    assert.equal(removeStubFolder(root, options.canWrite), false);
    assert.ok(existsSync(stubPath(root, item.label, item.entry.uri)));
});

test('removal recognizes only a folder the writer created, including after a restart', () => {
    const home = temp(), ours = join(home, 'ours'), mine = join(home, 'mine');
    mkdirSync(mine);
    writeFileSync(join(mine, 'notes'), 'keep');
    syncStubs(mine, empty);
    assert.equal(removeStubFolder(mine), false, 'sync never adopts an existing folder');
    syncStubs(ours, listing);
    const marker = readdirSync(ours).find(name => name.startsWith('.'))!;
    writeFileSync(join(mine, marker), 'different tool');
    assert.equal(removeStubFolder(mine), false);
    fs.copyFileSync(join(ours, marker), join(mine, marker));
    assert.equal(removeStubFolder(mine), false, 'a copied marker does not adopt another directory');
    if (process.platform !== 'win32') {
        const linked = join(home, 'linked');
        symlinkSync(ours, linked);
        assert.equal(removeStubFolder(linked), false);
        const other = join(home, 'other');
        mkdirSync(other);
        symlinkSync(join(ours, marker), join(other, marker));
        assert.equal(removeStubFolder(other), false);
    }
    assert.equal(removeStubFolder(ours), true);
    assert.equal(removeStubFolder(ours), false);
    assert.equal(existsSync(ours), false);
    assert.equal(readFileSync(join(mine, 'notes'), 'utf8'), 'keep');
});

test('either global off switch accepts exactly 1', () => {
    for (const key of ['MCP_SKILLS_DISABLED', 'MCP_SKILLS_OFF']) {
        assert.equal(skillsOff({ [key]: '1' }), true);
        for (const value of ['', '0', 'true', ' 1']) assert.equal(skillsOff({ [key]: value }), false);
    }
    assert.equal(skillsOff({ MCP_SKILLS_DISABLED: '0', MCP_SKILLS_OFF: '1' }), true);
    assert.equal(skillsOff({}), false);
});

test('combined tables retain each owner, including skipped declarations and literal slashes', () => {
    const a = { command: 'one' }, b = { command: 'two' };
    const members: TableMember[] = [
        { owner: 'a', table: { servers: { docs: a, 'only/one': a, constructor: a }, skipped: { down: 'offline' } } },
        { owner: 'b', table: { servers: { docs: b, down: b }, skipped: {} } }
    ];
    const { table, sourceOf } = mergeServerTables(members);
    assert.deepEqual({ ...table.servers }, { 'a/docs': a, 'only/one': a, constructor: a, 'b/docs': b, 'b/down': b });
    assert.deepEqual({ ...table.skipped }, { 'a/down': 'offline' });
    for (const [presented, owner, name] of [['a/docs', 'a', 'docs'], ['b/docs', 'b', 'docs'], ['a/down', 'a', 'down'], ['only/one', 'a', 'only/one']]) {
        assert.deepEqual(sourceOf(presented), { owner, name });
    }
    assert.equal(sourceOf('docs'), undefined);
    assert.equal(sourceOf('__proto__'), undefined);
    assert.throws(() => mergeServerTables([...members, { owner: 'c', table: { servers: { 'a/docs': a }, skipped: {} } }]), /Ambiguous/);
});

test('the app serves the explicit table and propagates one identity through MCP, approvals and stubs', async t => {
    const home = temp(), guide = skill('guide', { 'ref.md': 'Garden reference' });
    const declared = new Fixture(scenarioOf([guide])), personal = new Fixture(scenarioOf([skill('private')]));
    const config = join(home, 'config.toml'), cfg = personal.config;
    writeFileSync(config, `[mcp_servers.personal]\ncommand = ${JSON.stringify(cfg.command)}\nargs = ${JSON.stringify(cfg.args)}\nenv = { FIXTURE_SCENARIO = ${JSON.stringify(personal.scenarioPath)}, FIXTURE_LOG = ${JSON.stringify(personal.logPath)} }\n`);
    const oldHome = process.env.CODEX_HOME;
    process.env.CODEX_HOME = home;
    const reads = t.mock.method(fs, 'readFileSync');
    syncBuiltinESMExports();
    t.after(() => {
        if (oldHome === undefined) delete process.env.CODEX_HOME;
        else process.env.CODEX_HOME = oldHome;
        reads.mock.restore();
        syncBuiltinESMExports();
    });
    const app = new App({ table: { servers: { declared: declared.config }, skipped: {} }, stateHome: home, stubHome: home, identity, canWriteStubs: true });
    t.after(() => app.stop());
    await app.start();
    assert.deepEqual([...app.conns.keys()], ['declared']);
    assert.deepEqual(personal.requests(), []);
    const input = new PassThrough(), output = new PassThrough();
    const { done } = serve({ app, input, output });
    input.end('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
    await done;
    const [init, list] = output.read().toString().trim().split('\n').map((line: string) => JSON.parse(line).result);
    assert.equal(init.serverInfo.name, identity.pluginName);
    assert.equal(init.serverInfo.title, identity.serverTitle);
    assert.match(init.instructions, /garden-guides:<server>:<name>/);
    assert.doesNotMatch(JSON.stringify([init, list]), /mcp-skills|list_skills|load_skill|read_skill_file|list_skill_directory/);
    assert.deepEqual(list.tools.map((tool: { name: string }) => tool.name), [identity.listSkills, identity.loadSkill, identity.readSkillFile, identity.listSkillDirectory]);
    assert.equal(list.tools[1].inputSchema.properties.server.description, identity.serverDescription);
    const ask = async () => ({ decision: 'load' as const });
    const call = (name: string, args: Record<string, string>) => app.call(name, args, { ask });
    assert.match((await call(identity.listSkills, {})).text, /garden-skills's garden_load/);
    assert.ok((await call('load_skill', {})).isError);
    assert.match((await call(identity.loadSkill, { server: 'declared', uri: guide.uri })).text, /garden-skills's garden_read/);
    assert.match((await call(identity.readSkillFile, { server: 'declared', skill: guide.uri, path: 'ref.md' })).text, /Garden reference/);
    assert.match((await call(identity.listSkillDirectory, { server: 'declared', skill: guide.uri })).text, /ref.md/);
    const hello = declared.requests('skills/list')[0]!.params._meta as Record<string, { name: string }>;
    assert.equal(hello['io.modelcontextprotocol/clientInfo'].name, identity.clientName);
    const state = join(home, identity.stateFolder);
    assert.deepEqual(readdirSync(state).sort(), ['allowed.json', 'known.json']);
    writeFileSync(join(state, identity.settingsFile), '{"off":true}');
    assert.equal(Store.inHome(home, identity).settings().off, true);
    assert.ok(existsSync(stubPath(stubRootOf(home, identity), 'declared', guide.uri)));
    const follower = new App({ table: { servers: {}, skipped: {} }, stateHome: home, stubHome: home, identity, canWriteStubs: false });
    await follower.start();
    follower.standDown('another copy serves');
    await follower.stop();
    assert.ok(existsSync(stubPath(stubRootOf(home, identity), 'declared', guide.uri)));
    app.standDown('copy disabled');
    assert.equal(existsSync(stubRootOf(home, identity)), false);
    assert.ok(!reads.mock.calls.some(call => call.arguments[0] === config), 'no read of the host config');
});

test('the presented skill ID also governs a direct load when a qualified name is shortened', async t => {
    const guide = skill('guide'), f = new Fixture(scenarioOf([guide]));
    const label = 'a-long-owner-name-for-this-plugin/a-long-declared-server-name';
    const rules: { name: string; enabled: boolean }[] = [];
    const home = temp();
    const app = new App({ table: { servers: { [label]: f.config }, skipped: {} }, stateHome: home, stubHome: home,
        identity, canWriteStubs: true, skillRules: () => rules });
    t.after(() => app.stop());
    await app.start();
    const listed = app.catalog.listed(label);
    const name = stubNames(listed, identity).get(listed[0]!)!;
    assert.equal(name.length, 64);
    const longPrefix = 'a'.repeat(60);
    const one = stubNames([item], { skillPrefix: longPrefix + '-north' }).get(item);
    const two = stubNames([item], { skillPrefix: longPrefix + '-south' }).get(item);
    assert.notEqual(one, two);
    assert.ok(readFileSync(stubPath(stubRootOf(home, identity), label, guide.uri), 'utf8').includes(JSON.stringify(name)));
    rules.push({ name, enabled: false });
    assert.deepEqual(app.offered, []);
    const answer = await app.call(identity.loadSkill, { server: label, uri: guide.uri }, { ask: async () => assert.fail('disabled skill asked to load') });
    assert.ok(answer.isError);
    assert.match(answer.text, /turned off the skill/);
    assert.deepEqual(f.requests('resources/read'), []);
});

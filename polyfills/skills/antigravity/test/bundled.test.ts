import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { skill, scenarioOf } from '../../core/test-fixtures/harness.ts';
import { kit } from '../src/bundled.ts';
// @ts-expect-error Also run directly with the installed Antigravity CLI.
import { adapter, attended, client, gate, hook, install, json, lifecycle, tools, write } from './bundle-fixture.mjs';

function rig(t: TestContext) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-skills-copies-')));
    t.after(() => rmSync(home, { force: true, recursive: true }));
    const config = join(home, '.gemini/config'), bin = join(home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/inventory"\n', { mode: 0o700 });
    const env = { HOME: home, PATH: bin + ':' + process.env.PATH };
    const rows: object[] = [];
    const add = (name: string, families = ['skills']) => {
        const row = install(join(config, 'plugins', name), name, families, scenarioOf([skill(name, { 'notes.txt': 'Supporting notes.' })]));
        rows.push(row); write(join(home, 'inventory'), rows);
        return row;
    };
    const choice = (entry: string, value: string) => execFileSync(process.execPath, [entry, '--choice', value], { env, encoding: 'utf8' });
    return { home, config, env, add, choice };
}

test('the manifest, marker, eager names and native gates agree', () => {
    const m = json(join(adapter, 'bundle-manifest.json')), entry = m.entry.json;
    const server = entry['mcp_config.json'].mcpServers.sk;
    assert.equal(m.folder, 'lib/skills');
    assert.deepEqual(server.args, ['${PLUGIN_ROOT}/{folder}/server.mjs', '--agentpolyfill-skills-bundle']);
    assert.equal(json(join(adapter, 'version.json')).name, 'mcp-skills-antigravity');
    const group = entry['hooks.json'][kit.hookGroup('{owner}')];
    assert.deepEqual(Object.keys(server.tools), [...tools, 'enable']);
    for (const name of [...tools, 'enable']) {
        assert.deepEqual(server.tools[name], { eager: true });
        assert.match('mcp_acme_sk_' + name, new RegExp('^' + group.PreToolUse[0].matcher.replace('{owner}', 'acme') + '$'));
    }
    assert.deepEqual(group.PreToolUse[0].hooks[0].command.$shell.slice(-2), ['--hook', 'gate']);
    for (const [event, mode] of [['SessionStart', 'start'], ['PreInvocation', 'pre-invocation'], ['Stop', 'stop']])
        assert.deepEqual(group[event][0].command.$shell.slice(-2), ['--hook', mode]);
});

test('the startup question is optional, defaults off when declined, and can be accepted once', async t => {
    const w = rig(t), a = w.add('alpha'), id = randomUUID();
    const view = (attended = true) => kit.bundleView(a.entry, attended, w.env)!;
    assert.ok(view().self.permitted); assert.equal(view().self.ask, false);
    write(join(dirname(a.entry), 'bundle.json'), { ask: true });
    assert.deepEqual(lifecycle(a, w.env, 'SessionStart', id), {});
    const quiet = await client(a, w.env, 'sk', 'cli');
    try { assert.deepEqual(await quiet.tools(), []); } finally { await quiet.close(); }
    const terminal = attended(w.env), offer = () => gate(a, terminal, id, 'enable', {});
    const c = await client(a, terminal, 'sk', 'cli');
    try {
        assert.deepEqual(await c.tools(), ['enable']);
        assert.match(JSON.stringify(lifecycle(a, terminal, 'SessionStart', id)), /mcp_alpha_sk_enable/);
        const declined = offer();
        assert.match(declined.reason, /Not now.*Turn on/); assert.equal(declined.decision, 'force_ask');
        assert.equal(view().self.permitted, false);
        assert.deepEqual(lifecycle(a, terminal, 'SessionStart', id), {});
        assert.deepEqual(lifecycle(a, terminal, 'Stop', id), {});
        assert.equal((await c.request('tools/call', { name: 'enable', arguments: declined.overwrite })).isError, true);
        w.choice(a.entry, 'reset');
        const approved = offer(); assert.equal(approved.decision, 'force_ask');
        const enable = () => c.request('tools/call', { name: 'enable', arguments: approved.overwrite });
        assert.equal((await enable()).isError, false);
        assert.equal((await enable()).isError, true);
        assert.deepEqual(await c.tools(), tools);
    } finally { await c.close(); }
    assert.ok(view().self.permitted); assert.equal(view(false).self.permitted, false);
    w.choice(a.entry, 'off'); assert.equal(view().self.permitted, false);
});

test('Skills respects both global switch names and its own full installation beside Events', async t => {
    const w = rig(t), a = w.add('alpha', ['events', 'skills']);
    const file = join(w.home, '.gemini/agentpolyfill/mcp-skills/settings.json');
    for (const key of ['MCP_SKILLS_OFF', 'MCP_SKILLS_DISABLED']) {
        assert.equal(kit.bundleView(a.entry, true, { ...w.env, [key]: '1' }), undefined);
        write(file, { [key]: '1' }); assert.equal(kit.bundleView(a.entry, true, w.env), undefined); rmSync(file);
    }
    w.add('mcp-events', []); assert.ok(kit.bundleView(a.entry, true, w.env));
    w.add('mcp-skills', []); assert.equal(kit.bundleView(a.entry, true, w.env), undefined);
    const c = await client(a, w.env, 'sk');
    try { assert.deepEqual(await c.tools(), []); } finally { await c.close(); }
});

for (const tie of [false, true]) test('the leader serves the union by ' + (tie ? 'plugin name' : 'version') + ' and private copies serve alone', async t => {
    const w = rig(t), a = w.add('alpha'), b = w.add('beta'), c = w.add('gamma'), d = w.add('delta');
    const v = join(dirname(b.entry), 'version.json');
    if (!tie) write(v, { ...json(v), version: '2.0.0' });
    write(join(dirname(c.entry), 'bundle.json'), { combine: false });
    w.choice(d.entry, 'off');
    const lead = tie ? a : b;
    const leader = await client(lead, w.env, 'sk');
    try {
        assert.deepEqual(await leader.tools(), tools);
        const follower = await client(tie ? b : a, w.env, 'sk');
        try { assert.deepEqual(await follower.tools(), []); } finally { await follower.close(); }
        const listing = await leader.call('list_skills', {}, randomUUID());
        for (const owner of ['alpha', 'beta']) assert.ok(listing.includes('"' + owner + '/docs"'), listing);
        assert.doesNotMatch(listing, /gamma|delta/);
        const solo = await client(c, w.env, 'sk');
        try {
            const only = await solo.call('list_skills', {}, randomUUID());
            assert.match(only, /MCP server "docs".*1 skills/); assert.match(only, /skill:\/\/gamma/);
            assert.doesNotMatch(only, /alpha|beta|delta/);
        } finally { await solo.close(); }
    } finally { await leader.close(); }
});

test('the installed gate binds skill loads, held reads, workspace takeover and stub cleanup', async t => {
    const w = rig(t), a = w.add('alpha', ['events', 'skills']), id = randomUUID(), other = randomUUID();
    w.add('plain', []);
    write(join(w.config, 'mcp_config.json'), { mcpServers: { personal: { command: 'never-run' } } });
    const skills = await client(a, w.env, 'sk', 'cli'), call = (name: string, args: object) =>
        skills.request('tools/call', { name, arguments: args });
    const root = join(w.config, 'skills'); write(join(root, 'personal/SKILL.md'), 'personal');
    try {
        assert.deepEqual(await skills.tools(), tools);
        const listing = await skills.call('list_skills', {}, id);
        assert.match(listing, /MCP server "docs": 1 skills/);
        assert.doesNotMatch(listing, /personal|plain|No Skills extension|alpha_ev|alpha_sk/);
        const events = await client(a, w.env);
        try {
            assert.equal((await events.tools()).length, 6);
            const listed = await events.call('list_event_types', {}, id);
            assert.doesNotMatch(listed, /alpha_sk|alpha_ev/);
        } finally { await events.close(); }
        const stub = readdirSync(root).find(n => n.startsWith('skills-copy-'))!;
        assert.match(readFileSync(join(root, stub, 'SKILL.md'), 'utf8'), /MCP server `alpha_sk`/);
        const args = { server: 'docs', uri: 'skill://alpha/SKILL.md' };
        const requests = () => readFileSync(join(a.path, 'requests.jsonl'), 'utf8');
        assert.equal((await call('load_skill', args)).isError, true);
        const card = () => gate(a, w.env, id, 'load_skill', args);
        const declined = card(); assert.equal(declined.decision, 'force_ask');
        assert.deepEqual(lifecycle(a, w.env, 'PreInvocation', id), {});
        assert.equal((await call('load_skill', { ...args, ...declined.overwrite })).isError, true);
        assert.doesNotMatch(requests(), /resources\/read/);
        const changed = card(), file = join(a.path, 'scenario.json'), initial = json(file);
        const altered = json(file); altered.listed[0].frontmatter.description = 'Changed metadata'; write(file, altered);
        assert.equal((await call('load_skill', { ...args, ...changed.overwrite })).isError, true);
        assert.doesNotMatch(requests(), /resources\/read/); write(file, initial);
        const grant = card(); assert.equal(grant.decision, 'force_ask');
        const loaded = await call('load_skill', { ...args, ...grant.overwrite });
        assert.equal(loaded.isError, false, loaded.content[0].text); assert.match(loaded.content[0].text, /Body of alpha/);
        assert.match(loaded.content[0].text, /alpha_sk's read_skill_file/);
        assert.equal((await call('load_skill', { ...args, ...grant.overwrite })).isError, true);
        assert.equal(card().decision, 'allow');
        const read = { server: 'docs', skill: args.uri, path: 'notes.txt' };
        assert.match(await skills.call('read_skill_file', read, id), /Supporting notes/);
        assert.equal((await call('read_skill_file', { ...read, ...gate(a, w.env, other, 'read_skill_file', read).overwrite })).isError, true);
        const resource = (ServerName: string) => hook(a.path, w.env, 'PreToolUse', { conversationId: id,
            toolCall: { name: 'read_resource', args: { ServerName, Uri: 'resource://note' } } });
        assert.equal(resource('alpha_docs').decision, 'allow'); assert.equal(resource('plain_docs').decision, 'force_ask');
        const full = join(a.path, '.agents/plugins/full/plugin.json');
        const issued = card(); write(full, { name: 'mcp-skills' });
        assert.deepEqual(card(), { decision: 'allow' });
        assert.equal((await call('load_skill', { ...args, ...issued.overwrite })).isError, true);
        rmSync(full);
        const config = join(a.path, 'mcp_config.json'), declarations = json(config);
        const beforeMove = card();
        declarations.mcpServers.docs.env.REVISION = 'v2'; write(config, declarations);
        assert.equal((await call('load_skill', { ...args, ...beforeMove.overwrite })).isError, true);
        assert.equal(card().decision, 'force_ask');
        w.choice(a.entry, 'off'); assert.deepEqual(await skills.tools(), []);
        const until = Date.now() + 10000;
        while (existsSync(join(root, stub)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 100));
        assert.ok(!existsSync(join(root, stub)), 'the writer removes its folders while the disabled transport is still open');
    } finally { await skills.close(); }
    assert.deepEqual(readdirSync(root), ['personal']);
    assert.ok(!existsSync(join(w.home, '.gemini/agentpolyfill/mcp-skills/approvals.json')));
});

test('only the group writer changes marked stub folders across concurrent transports', async t => {
    const w = rig(t), a = w.add('alpha'), root = join(w.config, 'skills');
    const first = await client(a, w.env, 'sk');
    let personal: string;
    try {
        await first.call('list_skills', {}, randomUUID());
        const stub = readdirSync(root)[0]!;
        personal = stub.slice(0, -16) + '1111111111111111';
        write(join(root, personal, 'SKILL.md'), 'personal skill');
        const file = join(root, stub, 'SKILL.md');
        writeFileSync(file, 'writer sentinel');
        const second = await client(a, w.env, 'sk');
        try {
            assert.match(await second.call('list_skills', {}, randomUUID()), /skill:\/\/alpha/);
            assert.equal(readFileSync(file, 'utf8'), 'writer sentinel');
        } finally { await second.close(); }
        assert.equal(readFileSync(file, 'utf8'), 'writer sentinel');
    } finally { await first.close(); }
    assert.deepEqual(readdirSync(root), [personal!]);
});

test('Skills explains an unlisted server in list_skills', async t => {
    const w = rig(t), row = w.add('alpha');
    write(join(w.home, 'inventory'), [{ ...row, mcpServers: ['sk'] }]);
    const skills = await client(row, w.env, 'sk');
    try {
        assert.deepEqual(await skills.tools(), tools);
        const list = await skills.call('list_skills', {}, randomUUID());
        assert.match(list, /Antigravity did not confirm alpha_docs in both inventories/);
        assert.doesNotMatch(list, /skill:\/\/alpha/);
    } finally { await skills.close(); }
});

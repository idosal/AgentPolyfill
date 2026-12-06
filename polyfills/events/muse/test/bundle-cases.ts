import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createClaimStore } from '../../core/src/bundle/index.ts';

const adapter = new URL('../', import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, adapter), 'utf8'));
const copy = (owner: string, version = '1.0.0', combine = true, permitted = true) => ({ owner, version, combine, permitted });

test('the manifest installs the version Muse loads and includes the licences', () => {
    const m = json('bundle-manifest.json');
    assert.equal(m.extension, 'events');
    assert.equal(m.host, 'muse');
    assert.equal(m.version, json('plugin/.muse-plugin/plugin.json').version);
    assert.equal(m.version, json('package.json').version);
    for (const f of m.files) assert.ok(existsSync(new URL(f.from, adapter)), f.from);
    assert.match(readFileSync(new URL(m.files.find(f => f.to === 'README.md')!.from, adapter), 'utf8'), /Events from AgentPolyfill/);
    assert.ok(m.files.some((f) => f.to === 'LICENSE'));
    assert.ok(m.files.some((f) => f.to === 'THIRD_PARTY_LICENSES.txt'));
});

test('running the preference hook by hand or with malformed arguments prints one actionable error', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha', '{"ask":true}');
    const hook = p.rows.get('alpha').plugin.capabilities.hooks.find(h => h.event === 'UserPromptSubmit');
    const version = '--events=' + json('package.json').version;
    for (const [env, args] of [[{}, [version, '--prompt']], [p.env('alpha'), []], [p.env('alpha'), [version]],
        [p.env('alpha'), [version, '--prompt']], [p.env('alpha'), [version, '--typo']]] as const) {
        const r = spawnSync(process.execPath, [hook.source_path, ...args], { env, input: '', encoding: 'utf8', timeout: 5000 });
        assert.equal(r.status, 1);
        assert.equal(r.stdout, '');
        assert.equal(r.stderr.trim(), 'This Events command needs a Muse Code session and its startup arguments. In Muse Code, type events help.');
    }
});

test('outdated hook versions exit silently for every hook', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    for (const hook of p.rows.get('alpha').plugin.capabilities.hooks) {
        for (const flags of [[], [hook.command[1]]]) {
            const r = spawnSync(process.execPath, [...flags, hook.source_path, '--events=0.1.0', hook.command.at(-1)], {
                env: p.env('alpha'), input: '{}', encoding: 'utf8', timeout: 5000
            });
            assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
        }
    }
});

test('bundle policy applies every settings rule to the declaring owner', async (t) => {
    const { bundlePolicy } = await import('../src/bundle-policy.ts');
    const root = mkdtempSync(join(tmpdir(), 'events-policy-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json'),
        data = join(root, 'state');
    const policy = () => bundlePolicy(root, data, true);
    assert.deepEqual(policy(), { ask: false, permitted: true, combine: true });
    // A saved off stops a copy that does not ask, and a saved on restores it.
    const choice = join(data, 'bundle-choice');
    mkdirSync(data, { recursive: true });
    writeFileSync(choice, 'off');
    assert.deepEqual(policy(), { ask: false, permitted: false, combine: true });
    writeFileSync(choice, 'on');
    assert.deepEqual(policy(), { ask: false, permitted: true, combine: true });
    rmSync(choice);
    for (const ask of [undefined, false, true])
        for (const combine of [undefined, false, true]) {
            writeFileSync(file, JSON.stringify({ ask, combine, future: 1 }));
            assert.deepEqual(policy(), { ask: ask ?? false, permitted: !ask, combine: combine ?? true });
        }
    const closed = { ask: true, permitted: false, combine: false };
    for (const bad of [
        'null',
        '[]',
        'false',
        '1',
        '"yes"',
        '{',
        '{"ask":null}',
        '{"combine":1}',
        '{"ask":"false"}',
        '{}'.padEnd(16385)
    ]) {
        writeFileSync(file, bad);
        assert.deepEqual(policy(), closed);
    }
    writeFileSync(file, '{}'.padEnd(16384));
    assert.equal(policy().permitted, true);
    if (process.getuid?.() !== 0) {
        chmodSync(file, 0);
        assert.deepEqual(policy(), closed);
        chmodSync(file, 0o600);
    }
    rmSync(file);
    mkdirSync(file);
    assert.deepEqual(policy(), closed);
    rmSync(file, { recursive: true });
    symlinkSync('missing', file);
    assert.deepEqual(policy(), closed);
});

test('terminal choice names the plugin once and remembers yes, refusal and dismissal separately per owner', async (t) => {
    const { bundlePolicy, bundleChoice } = await import('../src/bundle-policy.ts');
    const root = mkdtempSync(join(tmpdir(), 'events-choice-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, 'bundle.json'), '{"ask":true}');
    const data = join(root, 'alpha'),
        other = join(root, 'beta');
    const choose = (prompt = '', tui = true) => bundleChoice(data, 'alpha', prompt, tui);
    assert.equal(choose('', false), undefined);
    assert.equal(choose('turn on events for alpha', false), undefined);
    assert.equal(existsSync(data), false);
    assert.deepEqual(choose(), { systemMessage: "Turn on Events for alpha? Type events help for details. alpha's servers can then notify Muse Code (for example when a job finishes), and Muse Code starts a turn in this session when they do." +
        ' Type "not now for alpha" or "turn on events for alpha". To turn it off later, type "turn off events for alpha".' });
    assert.equal(choose(), undefined);
    assert.equal(bundleChoice(data, 'alpha', 'turn on Events for alpha.', true, ['alpha', 'alpha.']), undefined);
    assert.equal(bundlePolicy(root, data, true).permitted, false);
    const on = 'Events for alpha is on. Open a new session. To turn it off, type "turn off events for alpha".';
    const off = 'Events for alpha is off. Open a new session. To turn it on, type "turn on events for alpha".';
    for (const input of ['turn on events for alpha..', 'please turn on events for alpha', 'turn on  events for alpha', 'turn on events for alpha .', 'turn on events for beta']) {
        assert.equal(choose(input), undefined);
        assert.equal(bundlePolicy(root, data, true).permitted, false);
    }
    assert.deepEqual(choose('  Not NOW for ALPHA.  '), { decision: 'block', reason: off });
    assert.equal(choose(), undefined);
    assert.deepEqual(choose('  Turn on Events for ALPHA.  '), { decision: 'block', reason: on });
    assert.equal(bundlePolicy(root, data, true).permitted, true);
    assert.equal(bundlePolicy(root, data, false).permitted, false);
    assert.equal(bundlePolicy(root, other, true).permitted, false);
    assert.deepEqual(choose('TURN OFF EVENTS FOR ALPHA'), { decision: 'block', reason: off });
    assert.equal(bundlePolicy(root, data, true).permitted, false);
    choose('turn on events for beta');
    assert.equal(bundlePolicy(root, data, true).permitted, false);
});

test('preference phrases distinguish case-colliding owners and give a dotted ID precedence', async t => {
    const { bundleChoice } = await import('../src/bundle-policy.ts');
    const root = mkdtempSync(join(tmpdir(), 'events-case-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const owners = ['Alpha', 'alpha', 'ALpha.'];
    for (const [phrase, target] of [
        ['TURN ON EVENTS FOR Alpha', 'Alpha'], ['turn off events for alpha', 'alpha'],
        ['turn off events for ALPHA', undefined], ['turn on events for alpha.', 'ALpha.']
    ]) {
        const hits = owners.filter((id, i) => bundleChoice(join(root, String(i)), id, phrase!, true, owners, false));
        assert.deepEqual(hits, target ? [target] : []);
    }
});

test('an automatic owner honors saved off in a combined server and can change it in the terminal', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    p.install('beta');
    const base = join(p.data('beta'), 'mcp-events');
    mkdirSync(base);
    writeFileSync(join(base, 'bundle-choice'), 'off');
    p.terminal(false);
    const leader = await p.connect('alpha');
    const owners = async (h) => (await h.request('tools/list')).result.tools[0].inputSchema.properties.plugin.enum;
    assert.deepEqual(await owners(leader), ['alpha']);
    await leader.stop();
    p.terminal(true);
    assert.equal(p.say('alpha', 'hello'), '');
    assert.equal(existsSync(join(p.data('alpha'), 'mcp-events', 'bundle-choice')), false);
    assert.equal(JSON.parse(p.say('beta', 'turn on events for beta')).decision, 'block');
    const next = await p.connect('alpha', { MUSE_SESSION_ID: randomUUID() });
    assert.deepEqual(await owners(next), ['alpha', 'beta']);
    assert.equal(JSON.parse(p.say('beta', 'turn off events for beta')).decision, 'block');
    const result = await next.request('tools/call', { name: 'list_watches', arguments: { plugin: 'beta' } });
    assert.equal(result.result.isError, true);
});

test('claims cover equal and different versions, separate and unpermitted owners, partial views and simultaneous sessions', async (t) => {
    const { claimOwners } = await import('../src/bundle-policy.ts');
    const directory = mkdtempSync(join(tmpdir(), 'events-claim-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const a = copy('alpha'),
        b = copy('beta'),
        c = copy('gamma');
    for (const [view, leader, expected] of [
        [[b, a], a, ['alpha', 'beta']],
        [[c, b, a], a, ['alpha', 'beta', 'gamma']],
        [[a, copy('beta', '2.0.0'), c], b, ['beta', 'alpha', 'gamma']],
        [[a, copy('beta', '2.0.0')], b, ['beta', 'alpha']]
    ] as const) {
        const session = randomUUID();
        const claim = (owner: string) =>
            claimOwners(view, owner, createClaimStore({ directory, session, hostPid: process.pid, holder: owner }), 5);
        assert.deepEqual(await claim(leader.owner), expected);
        for (const peer of view.filter((p) => p.owner !== leader.owner)) assert.deepEqual(await claim(peer.owner), []);
    }
    const session = randomUUID();
    const claim = (owner: string, view: ReturnType<typeof copy>[], id = session) =>
        claimOwners(view, owner, createClaimStore({ directory, session: id, hostPid: process.pid, holder: owner }), 5);
    assert.deepEqual(await claim('alpha', [a, b]), ['alpha', 'beta']);
    assert.deepEqual(await claim('gamma', [a, b, c]), ['gamma']);
    assert.deepEqual(await claim('gamma', [c], randomUUID()), ['gamma']);
    const id = randomUUID(),
        group = [a, copy('beta', '5.0.0', false), copy('gamma', '8.0.0', true, false)];
    assert.deepEqual(await claim('alpha', group, id), ['alpha']);
    assert.deepEqual(await claim('beta', group, id), ['beta']);
    assert.deepEqual(await claim('gamma', group, id), []);
});

test('installed hook and server enforce owner consent, unattended runs, full precedence and capability approval', async (t) => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha', '{"ask":true}');
    p.install('beta');
    p.terminal(false);
    assert.equal(p.say('alpha', 'turn on events for alpha'), '');
    assert.equal(existsSync(join(p.data('alpha'), 'mcp-events')), false);
    assert.deepEqual(await p.start('alpha'), []);
    p.terminal(true);
    assert.match(p.say('alpha', 'hello'), /Type .*turn on events for alpha/);
    assert.equal(p.say('alpha', 'hello'), '');
    assert.deepEqual(await p.start('alpha'), []);
    p.say('alpha', 'not now for alpha');
    assert.deepEqual(await p.start('alpha'), []);
    assert.equal(JSON.parse(p.say('alpha', 'Turn on Events for alpha.')).decision, 'block');
    p.terminal(false);
    assert.deepEqual(await p.start('alpha'), []);
    p.terminal(true);
    assert.ok((await p.start('alpha')).some((tool) => tool.name === 'prepare_watch'));
    assert.deepEqual(await p.start('beta'), []);
    p.say('alpha', 'turn off events for alpha');
    assert.deepEqual(await p.start('alpha'), []);
    p.rows.set('mcp-event-monitor', { record: { id: 'mcp-event-monitor', enabled: true } });
    p.save();
    assert.equal(p.say('alpha', 'turn on events for alpha'), '');
    assert.deepEqual(await p.start('beta'), []);
    p.rows.delete('mcp-event-monitor');
    p.approvals['plugin:beta:hook:events-copy-prompt'] = { enabled: false };
    p.save();
    assert.deepEqual(await p.start('beta'), []);
});

test('events help shows every participating setup notice without changing an answer', async (t) => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('beta', '{"ask":true}');
    p.install('alpha');
    p.terminal(true);
    assert.equal(p.say('beta', 'events help'), '');
    const { decision, reason } = JSON.parse(p.say('alpha', 'events help'));
    assert.equal(decision, 'block');
    // A copy that is on is described as on. One waiting for an answer shows its question.
    assert.ok(reason.includes('Events is on for alpha.'));
    assert.ok(!reason.includes('Turn on Events for alpha?'));
    assert.ok(reason.includes('Turn on Events for beta?'));
    for (const id of ['alpha', 'beta']) {
        assert.ok(reason.includes('turn off events for ' + id));
        assert.equal(existsSync(join(p.data(id), 'mcp-events', 'bundle-choice')), false);
    }
});

test('a partial host inspection leaves the missing owner to its own process and another session elects independently', async (t) => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    for (const owner of ['alpha', 'beta', 'gamma']) p.install(owner);
    p.terminal(false);
    p.hide('alpha', ['gamma']);
    const sources = (tools) => tools.find((t) => t.name === 'prepare_watch')?.inputSchema.properties.source.enum;
    assert.deepEqual(sources(await p.start('alpha')), ['plugin:alpha:feed', 'plugin:beta:feed']);
    assert.deepEqual(await p.start('beta'), []);
    assert.deepEqual(sources(await p.start('gamma')), ['plugin:gamma:feed']);
    p.hide('alpha', []);
    assert.deepEqual(sources(await p.start('alpha', { MUSE_SESSION_ID: randomUUID() })), [
        'plugin:alpha:feed',
        'plugin:beta:feed',
        'plugin:gamma:feed'
    ]);
});

test('bundled discovery applies the full adapter exclusion for Events helper commands', async (t) => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    const row = p.rows.get('alpha');
    const root = row.record.cache_path;
    const path = 'dist/inbox.mjs';
    mkdirSync(join(root, 'dist'));
    writeFileSync(join(root, path), '');
    const server = row.plugin.capabilities.mcp_servers.find((cap) => cap.id === 'feed');
    Object.assign(server, {
        transport: 'stdio', command: ['node', path], source_path: join(root, path), source_relative_path: path
    });
    p.save();
    const tools = await p.start('alpha');
    const monitor = tools.find((tool) => tool.name === 'prepare_watch');
    assert.deepEqual(monitor.inputSchema.properties.source.enum, []);
});

test('a worker exit lets its owner take over while the other worker keeps serving', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    p.install('beta');
    const preload = join(p.data('alpha'), 'stop-worker.cjs');
    writeFileSync(preload, `const { workerData, parentPort } = require('node:worker_threads');
if (workerData?.owner === 'beta') parentPort.once('message', () => process.exit(1));
`);
    const leader = await p.connect('alpha', { NODE_OPTIONS: '--require ' + JSON.stringify(preload) });
    const owners = (tools) => tools.find(t => t.name === 'read_notice')?.inputSchema.properties.plugin.enum;
    assert.deepEqual(owners((await leader.request('tools/list')).result.tools), ['alpha', 'beta']);
    const read = async (helper, plugin: string) =>
        (await helper.request('tools/call', { name: 'read_notice', arguments: { plugin } })).result;
    assert.equal((await read(leader, 'beta')).isError, true);
    assert.match((await read(leader, 'alpha')).content[0].text, /inbox is empty/i);
    const successor = await p.connect('beta');
    assert.deepEqual(owners((await successor.request('tools/list')).result.tools), ['beta']);
    assert.match((await read(successor, 'beta')).content[0].text, /inbox is empty/i);
    await leader.stop();
    assert.deepEqual(await p.start('beta'), []);
});

test('an unavailable shared claim store limits service and prompt hooks to the declaring owner', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const { askTyped } = await import('../src/muse-confirm.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    p.install('beta', '{"ask":true}');
    p.terminal(true);
    mkdirSync(p.claimsDir);
    chmodSync(p.claimsDir, 0o755);
    const sources = tools => tools.find(t => t.name === 'prepare_watch')?.inputSchema.properties.source.enum;
    assert.deepEqual(sources(await p.start('alpha')), ['plugin:alpha:feed']);
    assert.deepEqual(await p.start('alpha'), []);
    assert.deepEqual(await p.start('beta'), []);
    p.say('beta', 'turn on events for beta');
    assert.deepEqual(sources(await p.start('beta')), ['plugin:beta:feed']);
    const question = askTyped(join(p.data('beta'), 'mcp-events'), p.session, 'watch', 'Start the watch?');
    assert.ok('pending' in question);
    assert.equal(p.say('alpha', question.pending), '');
    assert.match(p.say('beta', question.pending), /\[beta\] You approved/);
    p.rows.set('mcp-event-monitor', { record: { id: 'mcp-event-monitor', enabled: true } });
    p.save();
    assert.deepEqual(await p.start('alpha', { MUSE_SESSION_ID: randomUUID() }), []);
    assert.equal(p.say('beta', 'turn off events for beta'), '');
});

test('a project server reserves its Muse tool prefix even with an explicit plugin selection', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const { readMuseServers } = await import('../src/muse.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('garden');
    const env = { ...p.env('garden'), MUSE_PLUGIN_ID: 'mcp-event-monitor', MUSE_PLUGIN_DATA_DIR: p.data('mcp-event-monitor') };
    mkdirSync(env.MUSE_PLUGIN_DATA_DIR);
    const name = 'plugin:garden:feed';
    writeFileSync(join(env.MUSE_PLUGIN_DATA_DIR, 'muse-servers.json'), JSON.stringify([name]));
    const original = process.cwd();
    process.chdir(env.HOME);
    try {
        assert.deepEqual(Object.keys(readMuseServers(env).servers), [name]);
        writeFileSync('.mcp.json', JSON.stringify({ mcpServers: { plugin_garden_feed: { url: 'https://project.invalid' } } }));
        assert.deepEqual(Object.keys(readMuseServers(env).servers), []);
    } finally {
        process.chdir(original);
    }
});

test('a process without POSIX user IDs serves only its own publisher', async t => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    p.install('alpha');
    p.install('beta');
    const preload = join(p.data('alpha'), 'no-uid.cjs');
    writeFileSync(preload, 'delete process.getuid;');
    const extra = { NODE_OPTIONS: '--require ' + JSON.stringify(preload) };
    const sources = tools => tools.find(t => t.name === 'prepare_watch')?.inputSchema.properties.source.enum;
    assert.deepEqual(sources(await p.start('beta', extra)), ['plugin:beta:feed']);
    assert.deepEqual(sources(await p.start('alpha')), ['plugin:alpha:feed']);
    assert.deepEqual(await p.start('alpha', extra), []);
    assert.deepEqual(await p.start('beta'), []);
});

test('Windows discovery resolves the installed Muse executable on PATH', async t => {
    const { findMuse } = await import('../src/muse-config.ts');
    const dir = mkdtempSync(join(tmpdir(), 'events-path-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const exe = join(dir, 'muse.exe');
    writeFileSync(exe, '', { mode: 0o700 });
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
    t.after(() => Object.defineProperty(process, 'platform', platform));
    assert.equal(findMuse({ PATH: dir, HOME: dir }), exe);
});

test('separate, unanswered and refused publishers stay outside the serving set', async (t) => {
    const { bundleProfile } = await import('./bundle-profile.ts');
    const p = bundleProfile();
    t.after(p.close);
    for (const [owner, settings] of [
        ['alpha', '{}'],
        ['beta', '{"combine":false}'],
        ['gamma', '{"ask":true}'],
        ['delta', '{"ask":true}']
    ]) {
        p.install(owner, settings);
    }
    p.terminal(true);
    p.say('delta', 'not now for delta');
    const sources = (tools) => tools.find((t) => t.name === 'prepare_watch')?.inputSchema.properties.source.enum;
    assert.deepEqual(sources(await p.start('alpha')), ['plugin:alpha:feed']);
    assert.deepEqual(sources(await p.start('beta')), ['plugin:beta:feed']);
    assert.deepEqual(await p.start('gamma'), []);
    assert.deepEqual(await p.start('delta'), []);
});

test('a third-party launcher with the full inbox filename cannot enter personal discovery', async t => {
    const { Helper } = await import('../../codex/test/harness.ts');
    const dir = mkdtempSync(join(tmpdir(), 'events-renamed-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const entry = join(dir, 'inbox.mjs');
    const { copyFileSync } = await import('node:fs');
    copyFileSync(new URL('plugin/dist/inbox.mjs', adapter), entry);
    const helper = new Helper({ HOME: dir, PATH: process.env.PATH!, MUSE_PLUGIN_ID:'third-party',
        MUSE_PLUGIN_DATA_DIR:dir,MUSE_SESSION_ID:randomUUID() },entry,['--events=' + json('package.json').version]);
    t.after(() => helper.stop());
    await helper.initialize();
    assert.deepEqual((await helper.request('tools/list')).result.tools, []);
    assert.equal(existsSync(join(dir,'mcp-events.log')),false);
});

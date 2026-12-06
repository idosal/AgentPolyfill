import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
    assert.ok(m.files.some((f) => f.to === 'LICENSE'));
    assert.ok(m.files.some((f) => f.to === 'THIRD_PARTY_LICENSES.txt'));
});

test('bundle policy applies every settings rule to the declaring owner', async (t) => {
    const { bundlePolicy } = await import('../src/bundle-policy.ts');
    const root = mkdtempSync(join(tmpdir(), 'events-policy-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json'),
        data = join(root, 'state');
    const policy = () => bundlePolicy(root, data, true);
    assert.deepEqual(policy(), { ask: false, permitted: true, combine: true });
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
    assert.match(choose()!, /alpha.*[Ee]vents|[Ee]vents.*alpha/);
    assert.equal(choose(), undefined);
    assert.equal(bundlePolicy(root, data, true).permitted, false);
    choose('not now for alpha');
    assert.equal(choose(), undefined);
    choose('turn on events for alpha');
    assert.equal(bundlePolicy(root, data, true).permitted, true);
    assert.equal(bundlePolicy(root, data, false).permitted, false);
    assert.equal(bundlePolicy(root, other, true).permitted, false);
    choose('turn off events for alpha');
    assert.equal(bundlePolicy(root, data, true).permitted, false);
    choose('turn on events for beta');
    assert.equal(bundlePolicy(root, data, true).permitted, false);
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
    p.say('alpha', 'turn on events for alpha');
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

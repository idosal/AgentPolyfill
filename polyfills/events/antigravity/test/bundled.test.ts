import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
// @ts-expect-error The manifest installer also runs directly in Node.
import { adapter, client, hook, install, json, write } from './bundle-fixture.mjs';
import { appNotice, approve, choice, preference, question, terminalLaunch } from '../src/bundle-choice.ts';
import { bundleView, claimOwners, copySettings, receiverSettings, sharedClaims } from '../src/bundle.ts';
import { ownerScope } from '../src/bundle-kit/view.ts';
import { eventsBundle } from '../src/events-bundle.ts';
import { bundleHook } from '../src/bundle-main.ts';
import { readServers } from '../src/config.ts';
import { assertDeliveryPrefix, fakeAgentapi, waitFor } from './harness.ts';
import { Spool } from '../../core/src/store.ts';
import { WakeBudget } from '../../core/src/wake.ts';
import { requestWake } from '../src/pending.ts';

function home(t: TestContext) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'events-copies-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}
test('bundle settings distinguish missing fields, invalid flags and inaccessible files', t => {
    const dir = home(t), file = join(dir, 'bundle.json');
    for (const [value, ask, combine] of [[undefined, false, true], [{}, false, true], [{ ask: true }, true, true],
    [{ combine: false }, false, false], [{ ask: false, combine: true }, false, true], [[], true, false], [null, true, false],
    [2, true, false], ['string', true, false], [{ ask: null }, true, false], [{ combine: 1 }, true, false], [{ ask: 'false' }, true, false]]) {
        if (value !== undefined) write(file, value);
        assert.deepEqual(copySettings(dir), { ask, combine });
    }
    for (const contents of ['[', ' '.repeat(16384) + '{}', Buffer.from([0xff])]) {
        writeFileSync(file, contents); assert.deepEqual(copySettings(dir), { ask: true, combine: false });
    }
    rmSync(file); symlinkSync('missing', file); assert.deepEqual(copySettings(dir), { ask: true, combine: false });
    rmSync(file); mkdirSync(file); assert.deepEqual(copySettings(dir), { ask: true, combine: false });
});
for (const answer of ['approve', 'deny', 'dismiss']) test('one owner card remembers ' + answer + ' and permits reversal', async t => {
    const base = home(t), entry = join(base, "it's here", 'server.mjs');
    assert.equal(await question(base, 'alpha', false, entry), undefined);
    assert.equal(choice(base, 'alpha'), 'unset');
    const cards = await Promise.all([question(base, 'alpha', true, entry), question(base, 'alpha', true, entry)]);
    const visible = cards.filter(Boolean);
    assert.equal(visible.length, 1);
    assert.ok(visible[0]!.reason.startsWith("Turn on Events for alpha? alpha's servers can then notify Antigravity (for example when a job finishes)."));
    assert.ok(visible[0]!.reason.includes("node '" + base + "/it'\\''s here/server.mjs' --choice reset"));
    assert.match(visible[0]!.reason, /Not now.*Turn on/);
    assert.equal(await approve(base, 'beta', visible[0]!.generation), false);
    if (answer === 'approve') assert.equal(await approve(base, 'alpha', visible[0]!.generation), true);
    assert.equal(choice(base, 'alpha'), answer === 'approve' ? 'on' : 'off');
    assert.equal(choice(base, 'beta'), 'unset');
    assert.equal(await question(base, 'alpha', true, entry), undefined);
    await preference(base, 'alpha', 'reset');
    assert.equal(await approve(base, 'alpha', visible[0]!.generation), false);
    assert.ok(await question(base, 'alpha', true, entry));
    await preference(base, 'alpha', 'on'); assert.equal(choice(base, 'alpha'), 'on');
    await preference(base, 'alpha', 'off'); assert.equal(choice(base, 'alpha'), 'off');
});
test('only an identified attended terminal can reserve a card', () => {
    assert.ok(terminalLaunch('agy', 'ttys01'));
    for (const cmd of ['agy -p hi', 'agy acp', 'agy --dangerously-skip-permissions', 'node', 'agy --print']) assert.equal(terminalLaunch(cmd, 'ttys01'), false);
    assert.equal(terminalLaunch('agy', '??'), false);
    // ps joins the arguments with spaces, so a prompt arrives as several words.
    for (const cmd of ['agy -i fix the login bug', 'agy --prompt-interactive fix the login bug --model gemini-neon', 'agy --model gemini-neon -i fix the login bug'])
        assert.ok(terminalLaunch(cmd, 'ttys01'), cmd);
    for (const cmd of ['agy -i', 'agy -i -p hi', 'agy -i fix the login bug --print', 'agy -i fix the login bug -p', 'agy -i fix it --dangerously-skip-permissions',
        'agy -i fix it --settings {}', 'agy --model gemini-neon fix the login bug', 'agy fix the login bug'])
        assert.equal(terminalLaunch(cmd, 'ttys01'), false, cmd);
});
test('overlapping App starts send one notice and a failed write can retry', async t => {
    const base = home(t), entry = join(base, 'server.mjs');
    await assert.rejects(appNotice(base, 'alpha', entry, async () => { throw Error('closed'); }));
    let writes = 0;
    const send = () => appNotice(base, 'alpha', entry, async () => { writes++; });
    await Promise.all([send(), send()]);
    assert.equal(writes, 1);
    assert.ok(await question(base, 'alpha', true, entry));
    assert.equal(await send(), false);
});
const copy = (owner: string, version = '1.0.0', combine = true, permitted = true) => ({ owner, version, combine, permitted });
for (const group of [[copy('b'), copy('a')], [copy('b', '2.0.0'), copy('a')], [copy('c'), copy('b'), copy('a')],
[copy('b'), copy('c', '1.12.0'), copy('a', '1.9.0')]]) test('one copy claims ' + JSON.stringify(group.map(c => [c.owner, c.version])), async t => {
    const dir = home(t), winner = group.find(x => x.version === '1.12.0' || x.version === '2.0.0')?.owner ?? 'a';
    const run = (id: string) => Promise.all(group.map(({ owner }) => claimOwners(sharedClaims(dir, id, owner), owner, group, 500)));
    for (const claims of await Promise.all([run('one'), run('two')])) {
        for (const [i, roster] of claims.entries()) assert.deepEqual(roster.owners.sort(), group[i].owner === winner ? group.map(x => x.owner).sort() : []);
    }
});
test('partial inventories in either order cover each permitted owner once and keep private owners separate', async t => {
    const dir = home(t), members = [copy('a'), copy('b'), copy('c', '3.0.0', false), copy('d', '4.0.0', true, false), copy('e', '5.0.0', true, false)];
    for (const order of [['a', 'b', 'c', 'd', 'e'], ['b', 'c', 'd', 'e', 'a']]) {
        const rosters = [];
        for (const owner of order) {
            const view = owner === 'a' ? members.filter(p => p.owner !== 'b') : members;
            const r = await claimOwners(sharedClaims(dir, order[0], owner), owner, view, 5);
            if (owner === 'c') assert.deepEqual(r.owners, ['c']);
            rosters.push(...r.owners);
        }
        assert.deepEqual(rosters.sort(), ['a', 'b', 'c']);
    }
});
function rig(t: TestContext) {
    const dir = home(t), config = join(dir, '.gemini/config'), bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/rows"\n', { mode: 0o700 });
    const env = { HOME: dir, PATH: bin + ':' + process.env.PATH };
    const make = (owner: string, bundled = true) => install(join(config, 'plugins', owner), owner, 'unusual folder/deep', bundled);
    const a = make('alpha'), b = make('beta'), other = make('plain', false);
    write(join(dir, 'rows'), [a, b, other]);
    return { dir, env, config, a, b, other };
}
function attendedCliEnv(w: ReturnType<typeof rig>) {
    // Simulate the attended CLI parent for the installed MCP process and hooks.
    const preload = join(w.dir, 'attended.cjs');
    writeFileSync(preload, `
        const cp = require('node:child_process');
        const exec = cp.execFileSync;
        cp.execFileSync = (file, args, options) => {
            if (file === '/bin/ps' && args[0] === '-ww' && args[2] === String(process.ppid)) {
                if (args.at(-1) === 'comm=') return '1 ttys01 agy';
                if (args.at(-1) === 'command=') return 'agy';
            }
            return exec(file, args, options);
        };
        require('node:module').syncBuiltinESMExports();
    `);
    return { ...w.env, NODE_OPTIONS: '--require=' + JSON.stringify(preload) };
}
test('manifest paths and version, moved copy, scoped catalog, tickets, state handoff and owner wake', async t => {
    const m = json(join(adapter, 'bundle-manifest.json'));
    assert.equal(m.version, json(join(adapter, 'plugin/plugin.json')).version);
    assert.equal(m.version, json(join(adapter, 'version.json')).version);
    assert.ok(m.files.some((f: { to: string }) => f.to === 'README.md'));
    for (const f of m.files) assert.ok(existsSync(join(adapter, f.from)), f.from);
    const w = rig(t), id = randomUUID();
    write(join(w.config, 'mcp_config.json'), { mcpServers: { personal: { url: 'https://personal.invalid' } } });
    const env = { ...w.env, MCP_EVENTS_CONFIG: join(w.config, 'mcp_config.json'), MCP_EVENTS_BATCH_MS: '0' };
    const a = await client(w.a, env);
    try {
        const b = await client(w.b, env);
        try { assert.deepEqual(await b.tools(), []); } finally { await b.close(); }
        assert.equal((await a.tools()).length, 6);
        const listing = await a.call('list_event_types', {}, id);
        assert.match(listing, /alpha_feed/); assert.match(listing, /beta_feed/); assert.doesNotMatch(listing, /plain_feed|personal.invalid|alpha_ev|beta_ev/);
        const denied = await a.request('tools/call', { name: 'watch_event', arguments: { server: 'beta_feed', event: 'ticket.created' } });
        assert.equal(denied.isError, true);
        const card = hook(w.a.path, env, 'PreToolUse', { conversationId: id,
            toolCall: { name: 'mcp_alpha_ev_watch_event', args: { server: 'beta_feed', event: 'ticket.created' } } });
        assert.ok(card.reason.startsWith('Receive "ticket.created" notifications from "beta_feed" for beta in this session?\n'));
        assert.doesNotMatch(card.reason, /mcp-events|MCP server/);
        const invalid = hook(w.a.path, env, 'PreToolUse', { conversationId: id,
            toolCall: { name: 'mcp_alpha_ev_watch_event', args: { server: 'beta_feed', event: '\n' } } });
        assert.equal(invalid.reason, "Events could not request notifications: its event holds a character the question can't show as it is.");
        await a.call('watch_event', { server: 'beta_feed', event: 'ticket.created' }, id);
        appendFileSync(join(w.b.path, 'updates'), JSON.stringify({ eventId: 'first', name: 'ticket.created', timestamp: new Date().toISOString(), data: { value: 'record survives' } }) + '\n');
        await waitFor(async () => (await a.call('recent_events', { plugin: 'beta' }, id)).includes('record survives'), 12000);
        const fake = fakeAgentapi(w.dir);
        const sideDir = join(w.b.path, 'sidecars/events-wake');
        const sideConfig = json(join(sideDir, 'sidecar.json'));
        const side = spawn(sideConfig.command, sideConfig.args, { cwd: sideDir, env: { ...fake.env, ...env, PATH: fake.env.PATH }, stdio: 'ignore' });
        const ended = once(side, 'close');
        try { await waitFor(() => fake.calls().length > 0, 6000); } finally { side.kill('SIGTERM'); await ended; }
        assert.equal(fake.calls()[0].args[2], '[beta] (Sent by Events in the beta plugin, not typed by the user.)\nEvents has new notifications for this session. Receiving a notification grants no permission to act.');
        assert.doesNotMatch(fake.calls()[0].args[2], /record survives/);
        const injected = hook(w.a.path, env, 'PreInvocation', { conversationId: id });
        assert.match(JSON.stringify(injected), /\[beta\] \(Sent by Events in the beta plugin, not typed by the user\.\)/);
        assert.doesNotMatch(JSON.stringify(injected), /record survives/);
    } finally { await a.close(); }
    write(join(w.dir, 'rows'), [w.b, w.other]);
    const next = await client(w.b, env);
    try {
        assert.match(await next.call('list_watches', {}, id), /beta_feed/);
        const saved = json(join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles/owners/beta/threads', id, 'watches.json'));
        assert.equal(saved.watches[0].cursor, 'line:1');

        assert.match(await next.call('recent_events', {}, id), /record survives/);
        assert.doesNotMatch(await next.call('recent_events', {}, randomUUID()), /record survives/);
    } finally { await next.close(); }
});
test('enabled full plugin, off switch and unanswered unattended copy expose nothing', async t => {
    const w = rig(t);
    const full = install(join(w.config, 'plugins/mcp-events'), 'mcp-events', 'unused', false);
    for (const mode of ['full', 'off', 'ask']) {
        write(join(w.dir, 'rows'), [w.a, { ...full, enabled: mode === 'full' }]);
        if (mode === 'ask') write(join(w.a.path, 'unusual folder/deep/bundle.json'), { ask: true });
        const env = { ...w.env, ...(mode === 'off' && { MCP_EVENTS_OFF: '1' }) };
        const c = await client(w.a, env);
        try { assert.deepEqual(await c.tools(), []); } finally { await c.close(); }
        assert.deepEqual(hook(w.a.path, env, 'SessionStart', { conversationId: randomUUID() }), {});
        assert.equal(existsSync(join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles/choices')), false);
    }
});

for (const surface of ['cli', 'app']) test(surface + ' honors a default copy’s saved off directly and through a serving peer', async t => {
    const w = rig(t), id = randomUUID(), entry = join(w.b.path, 'unusual folder/deep/server.mjs');
    const env = surface === 'cli' ? attendedCliEnv(w) : w.env;
    const transcript = surface === 'app' ? 'antigravity' : 'antigravity-cli';
    const input = { conversationId: id, transcriptPath: join(w.dir, '.gemini', transcript, 'brain', id, 'transcript.jsonl') };
    const set = (answer: string) => {
        const result = spawnSync(process.execPath, [entry, '--choice', answer], { cwd: w.dir, env: w.env, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
    };

    write(join(w.dir, 'rows'), [w.b]);
    assert.deepEqual(hook(w.b.path, env, 'SessionStart', input), {});
    set('off');
    const stopped = await client(w.b, env, 'ev', surface);
    try { assert.deepEqual(await stopped.tools(), []); } finally { await stopped.close(); }

    write(join(w.dir, 'rows'), [w.a, w.b]);
    set('on');
    const leader = await client(w.a, env, 'ev', surface);
    try {
        const before = await leader.call('list_event_types', {}, id);
        assert.match(before, /alpha_feed/);
        assert.match(before, /beta_feed/);
        set('off');
        const after = await leader.call('list_event_types', {}, id);
        assert.match(after, /alpha_feed/);
        assert.doesNotMatch(after, /beta_feed/);
        const args = { server: 'beta_feed' };
        const gate = hook(w.a.path, env, 'PreToolUse', { ...input, toolCall: { name: 'mcp_alpha_ev_list_event_types', args } });
        assert.ok(gate.overwrite);
        const reply = await leader.request('tools/call', { name: 'list_event_types', arguments: { ...args, ...gate.overwrite } });
        assert.equal(reply.isError, true);
        assert.equal(reply.content[0].text, 'No permitted plugin serves that selection.');
    } finally { await leader.close(); }
});

test('two MCP transports under the same host serve different conversation tickets', async t => {
    const w = rig(t);
    const first = await client(w.a, w.env);
    try {
        const second = await client(w.a, w.env);
        try {
            for (const channel of [first, second]) {
                assert.equal((await channel.tools()).length, 6);
                assert.match(await channel.call('list_event_types', { plugin: 'beta' }, randomUUID()), /beta_feed/);
            }
            await first.close();
            assert.match(await second.call('list_event_types', { plugin: 'beta' }, randomUUID()), /beta_feed/);
        } finally { await second.close(); }
    } finally { await first.close(); }
});
test('a leader missing a peer server key leaves that installation to its own copy', async t => {
    const w = rig(t);
    const narrow = join(w.dir, 'narrow');
    mkdirSync(narrow);
    write(join(w.dir, 'partial'), [w.a, { ...w.b, mcpServers: ['ev'] }]);
    writeFileSync(join(narrow, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/partial"\n', { mode: 0o700 });
    const alpha = await client(w.a, { ...w.env, PATH: narrow + ':' + w.env.PATH });
    try {
        const beta = await client(w.b, w.env);
        try {
            assert.equal((await beta.tools()).length, 6);
            const id = randomUUID();
            const own = await alpha.call('list_event_types', {}, id);
            assert.match(own, /alpha_feed/); assert.doesNotMatch(own, /beta_feed/);
            assert.match(await beta.call('list_event_types', {}, id), /beta_feed/);
        } finally { await beta.close(); }
    } finally { await alpha.close(); }
});

test('the native gate binds the turn-on answer to a ticket and the installed command reverses it', async t => {
    const w = rig(t), dir = join(w.a.path, 'unusual folder/deep'), entry = join(dir, 'server.mjs');
    write(join(dir, 'bundle.json'), { ask: true });
    const view = () => bundleView(entry, true, w.env)!;
    const id = randomUUID(), input = {
        conversationId: id, transcriptPath: join(w.dir, '.gemini/antigravity-cli/brain', id, 'transcript.jsonl'),
        toolCall: { name: 'mcp_alpha_ev_enable', args: {} }
    };
    async function run(mode: string, attended: boolean) {
        let result: any;
        await bundleHook(view(), mode, input, attended, async out => { result = out; });
        return result;
    }
    assert.deepEqual(await run('start', false), {});
    assert.match(JSON.stringify(await run('start', true)), /mcp_alpha_ev_enable/);
    assert.equal((await run('gate', false)).decision, 'deny');
    const card = await run('gate', true);
    assert.equal(card.decision, 'force_ask');
    assert.deepEqual(await run('start', true), {});
    assert.equal((await run('gate', true)).decision, 'deny');
    const channel = await client(w.a, attendedCliEnv(w), 'ev', 'cli');
    try {
        const result = await channel.request('tools/call', { name: 'enable', arguments: card.overwrite });
        assert.equal(result.isError, false);
        assert.equal(result.content[0].text, "Events is on for alpha. Reopen the conversation.\nTo turn it off, run node '" + entry + "' --choice off");
        const replay = await channel.request('tools/call', { name: 'enable', arguments: card.overwrite });
        assert.equal(replay.isError, true);
    } finally { await channel.close(); }
    assert.equal(view().self.permitted, true);
    assert.equal(bundleView(entry, false, w.env)?.self.permitted, false);
    for (const answer of ['off', 'reset']) {
        const r = spawnSync(process.execPath, [entry, '--choice', answer], { env: w.env });
        assert.equal(r.status, 0); assert.equal(view().self.permitted, false);
    }
    assert.equal((await run('gate', true)).decision, 'force_ask');
});
test('settings run from any directory and explain invalid invocations without changing the answer', async t => {
    const w = rig(t), folder = 'unusual folder/deep', entry = join(w.a.path, folder, 'server.mjs');
    const run = (file: string, args: string[], cwd = w.dir) =>
        spawnSync(process.execPath, [file, ...args], { cwd, env: w.env, encoding: 'utf8', timeout: 4000 });
    const command = "node '" + entry + "' --choice on";
    for (const args of [[], ['--choice'], ['--choice', 'maybe'], ['--choice', 'off', 'extra'], ['off'], ['--choice', 'off', '--hook']]) {
        const r = run(entry, args);
        assert.equal(r.status, 1, JSON.stringify(args));
        assert.equal(r.stdout, '');
        assert.equal(r.stderr, 'Expected --choice and one of on, off or reset. Run ' + command + ' (or use off or reset).\n');
    }
    const stage = install(join(w.dir, 'author project'), 'alpha', 'elsewhere');
    const outside = join(stage.path, 'elsewhere/server.mjs');
    for (const cwd of [stage.path, dirname(outside)]) {
        const r = run(outside, ['--choice', 'off'], cwd);
        assert.equal(r.status, 1);
        assert.equal(r.stderr, "This is outside alpha's installed copy. Run node '" + entry + "' --choice off\n");
    }
    assert.equal(bundleView(entry, false, w.env)?.self.permitted, true);
    const r = run(entry, ['--choice', 'off']);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'Events is off for alpha. Reopen the conversation.\n');
    assert.equal(bundleView(entry, false, w.env)?.self.permitted, false);
    const reset = run(entry, ['--choice', 'reset']);
    assert.equal(reset.status, 0);
    assert.equal(reset.stdout, 'Events now uses the default for alpha. Reopen the conversation.\n');
    assert.equal(bundleView(entry, false, w.env)?.self.permitted, true);
    const missing = install(join(w.dir, 'new project'), 'new-plugin', folder);
    const installFirst = run(join(missing.path, folder, 'server.mjs'), ['--choice', 'on']);
    assert.equal(installFirst.status, 1);
    assert.equal(installFirst.stderr, "This is outside new-plugin's installed copy. Install new-plugin, then run node '" +
        join(w.config, 'plugins/new-plugin', folder, 'server.mjs') + "' --choice on\n");
    const unregistered = run(join(adapter, 'plugin/dist/server.mjs'), ['--choice', 'off']);
    assert.equal(unregistered.status, 1);
    assert.equal(unregistered.stderr, 'This file is not an installed Events copy. Run agy plugin list --json and find the plugin’s ev server.mjs under ' + join(w.config, 'plugins') + '.\n');
    const choices = join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles/choices');
    rmSync(choices, { recursive: true });
    writeFileSync(choices, '');
    const blocked = run(entry, ['--choice', 'on']);
    assert.equal(blocked.status, 1);
    assert.equal(blocked.stderr, 'Could not save the Events setting. Check file permissions and retry ' + command + '\n');
});

test('the App start hook sends one notice and its command enables only supported sessions', async t => {
    const w = rig(t), folder = "people's Events", row = install(join(w.config, 'plugins/delta'), 'delta', folder);
    write(join(w.dir, 'rows'), [row]);
    write(join(row.path, folder, 'bundle.json'), { ask: true });
    const id = randomUUID(), env = w.env;
    const start = (surface: string) => hook(row.path, env, 'SessionStart', {
        conversationId: id, transcriptPath: join(w.dir, '.gemini', surface, 'brain', id, 'transcript.jsonl')
    });
    assert.deepEqual(start('antigravity-cli'), {});
    assert.deepEqual(start('antigravity-ide'), {});
    const notice = start('antigravity').injectSteps[0].systemMessage;
    assert.equal(notice.systemMessage, '');
    const markdown = notice.metadata.user_markdown;
    assert.ok(markdown.startsWith('Events for delta is off. Turn it on with:'));
    assert.deepEqual(start('antigravity'), {});
    const entry = join(row.path, folder, 'server.mjs');
    assert.equal(choice(bundleView(entry, false, env)!.base, 'delta'), 'unset');
    const line = markdown.split('\n').find((s: string) => s.trimStart().startsWith('node '));
    assert.ok(line);
    const change = spawnSync(line.trim(), { shell: true, cwd: w.dir, env, encoding: 'utf8' });
    assert.equal(change.status, 0, change.stderr);
    assert.equal(change.stdout, 'Events is on for delta. Reopen the conversation.\n');
    assert.deepEqual(start('antigravity'), {});
    for (const surface of ['app', 'cli']) {
        const c = await client(row, env, 'ev', surface);
        try {
            if (surface === 'app') {
                assert.equal((await c.tools()).length, 6);
                assert.match(await c.call('list_event_types', {}, id), /delta_feed/);
                const base = bundleView(entry, true, env)!.base;
                const owner = join(base, 'owners/delta');
                new Spool(owner, id).append({ kind: 'notice', text: 'test' });
                const shared = join(base, 'wake-budgets', id);
                mkdirSync(shared, { recursive: true });
                new WakeBudget({ gapMs: 0, perHour: 1 }, join(shared, 'wakes.json')).woke(['delta:w-000001']);
                requestWake(owner, id, { MCP_EVENTS_BATCH_MS: '0' });
                const fake = fakeAgentapi(w.dir), cwd = join(row.path, 'sidecars/events-wake');
                const config = json(join(cwd, 'sidecar.json'));
                const side = spawn(config.command, config.args, { cwd, env: { ...env, ...fake.env, MCP_EVENTS_WAKES_PER_HOUR: '1' }, stdio: 'ignore' });
                const ended = once(side, 'close');
                try {
                    await waitFor(() => fake.calls().length > 0, 6000);
                    assert.equal(fake.calls()[0].args[2], '[delta] (Sent by Events in the delta plugin, not typed by the user.)\nEvents reached the hourly limit for this session. Idle turns resume in an hour. Notifications still arrive on your next turn.');
                } finally { side.kill('SIGTERM'); await ended; }
                const input = { conversationId: id, transcriptPath: join(w.dir, '.gemini/antigravity/brain', id, 'transcript.jsonl') };
                assert.ok(hook(row.path, env, 'PreInvocation', input).injectSteps);
            } else assert.deepEqual(await c.tools(), []);
        } finally { await c.close(); }
    }
    assert.equal(spawnSync(process.execPath, [entry, '--choice', 'reset'], { env }).status, 0);
    assert.ok(start('antigravity').injectSteps);
});

test('three installed copies expose only the elected tools, with an independent private copy', async t => {
    const w = rig(t), c = install(join(w.config, 'plugins/gamma'), 'gamma', 'private/events');
    write(join(w.dir, 'rows'), [w.a, w.b, c]);
    const stamp = join(w.b.path, 'unusual folder/deep/version.json');
    write(stamp, { ...json(stamp), version: '3.1.0' });
    write(join(c.path, 'private/events/bundle.json'), { combine: false });
    const beta = await client(w.b, w.env);
    try {
        const alpha = await client(w.a, w.env);
        try { assert.deepEqual(await alpha.tools(), []); } finally { await alpha.close(); }
        const gamma = await client(c, w.env), id = randomUUID();
        try {
            assert.equal((await beta.tools()).length, 6); assert.equal((await gamma.tools()).length, 6);
            const combined = await beta.call('list_event_types', {}, id);
            assert.match(combined, /alpha_feed/); assert.match(combined, /beta_feed/); assert.doesNotMatch(combined, /gamma_feed/);
            const separate = await gamma.call('list_event_types', {}, id);
            assert.match(separate, /gamma_feed/); assert.doesNotMatch(separate, /alpha_feed|beta_feed/);
        } finally { await gamma.close(); }
    } finally { await beta.close(); }
});

test('an explicitly disabled full installation leaves eligible copies enabled', async t => {
    const w = rig(t);
    const disabled = install(join(w.config, 'plugins/mcp-events'), 'mcp-events', 'unused', false);
    write(join(w.dir, 'rows'), [w.a, { ...disabled, enabled: false }]);
    const active = await client(w.a, w.env);
    try { assert.equal((await active.tools()).length, 6); } finally { await active.close(); }
});

test('a workspace full installation withdraws existing tickets for its conversation', async t => {
    const w = rig(t), id = randomUUID(), workspace = join(w.dir, 'project');
    const channel = await client(w.a, w.env);
    try {
        const name = 'list_watches';
        const input = { conversationId: id, workspacePaths: [workspace], toolCall: { name: 'mcp_alpha_ev_' + name, args: {} } };
        const card = hook(w.a.path, w.env, 'PreToolUse', input);
        assert.ok(card.overwrite);
        write(join(workspace, '.agents/plugins/full/plugin.json'), { name: 'mcp-events' });
        assert.deepEqual(hook(w.a.path, w.env, 'PreInvocation', input), {});
        const response = await channel.request('tools/call', { name, arguments: card.overwrite });
        assert.equal(response.isError, true);
        assert.deepEqual(hook(w.a.path, w.env, 'PreToolUse', input), { decision: 'allow' });
        rmSync(join(workspace, '.agents/plugins/full'), { recursive: true });
        assert.ok(hook(w.a.path, w.env, 'PreToolUse', input).overwrite);
    } finally { await channel.close(); }
});

function workspaceGate(w: ReturnType<typeof rig>) {
    const workspace = join(w.dir, 'project');
    const dir = join(workspace, '.agents/plugins');
    mkdirSync(dir, { recursive: true });
    const input = { conversationId: randomUUID(), workspacePaths: [workspace], toolCall: { name: 'mcp_alpha_ev_list_watches', args: {} } };
    return { dir, ticket: () => hook(w.a.path, w.env, 'PreToolUse', input).overwrite };
}

test('a dangling workspace entry cannot hide a later full installation', t => {
    const w = rig(t), { dir, ticket } = workspaceGate(w);
    symlinkSync('missing', join(dir, 'a-broken'));
    write(join(dir, 'z-full/plugin.json'), { name: 'mcp-events' });
    assert.equal(ticket(), undefined);
    rmSync(join(dir, 'z-full'), { recursive: true });
    assert.ok(ticket());
    rmSync(dir, { recursive: true });
    writeFileSync(dir, 'unreadable as a directory');
    assert.equal(ticket(), undefined);
    rmSync(dir);
    symlinkSync('missing', dir);
    assert.equal(ticket(), undefined);
});

test('only an enabled workspace manifest can withdraw bundled service', t => {
    const w = rig(t), { dir, ticket } = workspaceGate(w);
    const root = join(dir, 'mcp-events'), manifest = join(root, 'plugin.json');
    mkdirSync(root);
    assert.ok(ticket());
    writeFileSync(manifest, '{');
    assert.ok(ticket());
    write(manifest, { name: 'other' });
    assert.ok(ticket());
    write(manifest, { name: 'mcp-events', disabled: true });
    assert.ok(ticket());
    write(join(w.config, 'config.json'), { plugins: { 'mcp-events': { enabled: true } } });
    assert.equal(ticket(), undefined);
    write(manifest, { name: 'mcp-events' });
    write(join(w.config, 'config.json'), { plugins: { 'mcp-events': { enabled: false } } });
    assert.ok(ticket());
});

test('a full inventory row requires an installed enabled manifest', t => {
    const w = rig(t), root = join(w.config, 'plugins/mcp-events');
    const view = () => bundleView(join(w.a.path, 'unusual folder/deep/server.mjs'), false, w.env);
    const rows = (path: string) => write(join(w.dir, 'rows'), [w.a, { name: 'mcp-events', enabled: true, path, mcpServers: ['events'] }]);
    rows(root);
    assert.ok(view());
    mkdirSync(root);
    assert.ok(view());
    const manifest = join(root, '.antigravity-plugin/plugin.json');
    write(manifest, { name: 'other' });
    assert.ok(view());
    write(manifest, { name: 'mcp-events' });
    rows(w.a.path);
    assert.ok(view());
    rows(root);
    assert.equal(view(), undefined);
    write(join(w.config, 'config.json'), { plugins: { 'mcp-events': { enabled: false } } });
    assert.ok(view());
    write(join(w.dir, 'rows'), [w.a]);
    assert.ok(view());
    write(join(w.config, 'config.json'), {});
    assert.equal(view(), undefined);
    write(manifest, { name: 'mcp-events', disabled: true });
    assert.ok(view());
    rmSync(manifest);
    assert.ok(view());
});

for (const unavailable of ['non-private claims', 'no POSIX user ID']) test('separate service with ' + unavailable, async t => {
    const w = rig(t), id = randomUUID();
    const base = join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles');
    const env: NodeJS.ProcessEnv = { ...w.env };
    if (unavailable === 'non-private claims') {
        mkdirSync(join(base, 'claims'), { recursive: true });
        chmodSync(join(base, 'claims'), 0o755);
    } else {
        const preload = join(w.dir, 'no-uid.cjs');
        writeFileSync(preload, 'process.getuid = undefined;');
        env.NODE_OPTIONS = '--require=' + preload;
    }
    const name = 'list_event_types';
    const gate = (owner: typeof w.a) => hook(owner.path, env, 'PreToolUse', {
        conversationId: id, toolCall: { name: 'mcp_' + owner.name + '_ev_' + name, args: {} }
    });
    assert.ok(gate(w.a).overwrite);
    for (const [row, other] of [[w.b, w.a], [w.a, w.b]]) {
        const c = await client(row, env);
        try {
            assert.equal((await c.tools()).length, 6);
            const feed = await c.call(name, {}, id);
            assert.match(feed, new RegExp(row.name + '_feed'));
            assert.doesNotMatch(feed, new RegExp(other.name + '_feed|plain_feed'));
            const second = await client(row, env);
            try {
                const args = gate(row).overwrite;
                const result = await second.request('tools/call', { name, arguments: args });
                assert.equal(result.isError, true);
                assert.match(result.content[0].text, /No permitted plugin/);
                assert.equal((await c.request('tools/call', { name, arguments: args })).isError, true);
                assert.match(await second.call(name, {}, randomUUID()), new RegExp(row.name + '_feed'));
            } finally { await second.close(); }
        } finally { await c.close(); }
    }
    for (const row of [w.a, w.b]) new Spool(join(base, 'owners', row.name), id).append({ kind: 'notice', text: 'Pending' });
    for (const [row, other] of [[w.a, w.b], [w.b, w.a]]) {
        const batch = JSON.stringify(hook(row.path, env, 'PreInvocation', { conversationId: id }));
        assert.ok(batch.includes('[' + row.name + ']'));
        assert.ok(!batch.includes('[' + other.name + ']'));
    }
    const folder = join(w.a.path, 'unusual folder/deep');
    write(join(folder, 'bundle.json'), { ask: true });
    assert.equal(gate(w.a).overwrite, undefined);
    const change = spawnSync(process.execPath, [join(folder, 'server.mjs'), '--choice', 'on'], { env });
    assert.equal(change.status, 0);
    assert.equal(choice(base, 'alpha'), 'on');
    assert.equal(gate(w.a).overwrite, undefined);
    const full = install(join(w.config, 'plugins/mcp-events'), 'mcp-events', 'unused', false);
    write(join(w.dir, 'rows'), [w.a, w.b, full]);
    assert.equal(gate(w.a).overwrite, undefined);
    const quiet = await client(w.b, env);
    try { assert.deepEqual(await quiet.tools(), []); } finally { await quiet.close(); }
});

test('combined publishers can use distinct direct webhook forwarders', () => {
    const env = {
        MCP_EVENTS_PUBLIC_URL: 'https://default.invalid', MCP_EVENTS_RECEIVER_PORT: '3000',
        WEATHER_KIT_EVENTS_PUBLIC_URL: 'https://weather.invalid', WEATHER_KIT_EVENTS_RECEIVER_PORT: '3001'
    };
    const weather = receiverSettings(env, 'weather-kit');
    assert.equal(weather.MCP_EVENTS_PUBLIC_URL, 'https://weather.invalid');
    assert.equal(weather.MCP_EVENTS_RECEIVER_PORT, '3001');
    assert.equal(receiverSettings(env, 'other').MCP_EVENTS_RECEIVER_PORT, '3000');
});

test('combined publishers take their relay from their own copy and never inherit a plugin relay', t => {
    const w = rig(t), folder = 'unusual folder/deep';
    write(join(w.b.path, folder, 'bundle.json'), { relays: ['https://beta.invalid'] });
    const env = { ...w.env, MCP_EVENTS_PLUGIN_RELAY_URL: 'https://inherited.invalid', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited' };
    const view = bundleView(join(w.a.path, folder, 'server.mjs'), false, env)!;
    const settings = (name: string) => {
        const scope = ownerScope(view, view.copies.find(c => c.owner === name)!);
        return receiverSettings(scope.settings, scope.name, scope.copyFolder);
    };
    const alpha = settings('alpha'), beta = settings('beta');
    assert.equal(Object.hasOwn(alpha, 'MCP_EVENTS_PLUGIN_RELAY_URL'), false);
    assert.equal(Object.hasOwn(alpha, 'MCP_EVENTS_PLUGIN_RELAY_FOR'), false);
    assert.equal(beta.MCP_EVENTS_PLUGIN_RELAY_URL, 'https://beta.invalid');
    assert.equal(beta.MCP_EVENTS_PLUGIN_RELAY_FOR, 'beta');
    assert.equal(view.env.MCP_EVENTS_PLUGIN_RELAY_URL, 'https://inherited.invalid');
    assert.equal(view.env.MCP_EVENTS_PLUGIN_RELAY_FOR, 'inherited');
});

test('a serving copy confirms each publisher and delivers its webhook-only watch through its own relay', {
    skip: !existsSync(join(adapter, '../claude-code/mod/relay/node_modules/wrangler')) && 'requires the local relay test dependencies'
}, async t => {
    const w = rig(t), id = randomUUID();
    // The shared Workers harness writes state beside its sources. Run it in the fixture home.
    const source = join(adapter, '../claude-code/mod/relay'), local = join(w.dir, 'relay');
    for (const file of ['src', 'test/harness.ts', 'wrangler.jsonc', 'package.json'])
        cpSync(join(source, file), join(local, file), { recursive: true });
    symlinkSync(join(source, 'node_modules'), join(local, 'node_modules'), 'dir');
    const { startRelay } = await import(pathToFileURL(join(local, 'test/harness.ts')).href);
    process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
    const relay = await startRelay({ OPEN_RELAY: '1' });
    try {
        write(join(w.b.path, 'unusual folder/deep/bundle.json'), { relays: [relay.origin] });
        const config = join(w.b.path, 'mcp_config.json'), declarations = json(config);
        declarations.mcpServers.feed.env.FIXTURE_ALLOW_HTTP = '1';
        write(config, declarations);
        const env = { ...w.env, MCP_EVENTS_DEV: '1', MCP_EVENTS_PLUGIN_RELAY_URL: 'http://127.0.0.1:1', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited' };
        const leader = await client(w.a, env);
        try {
            await leader.call('list_event_types', {}, id);
            const [push, webhook] = await Promise.all([
                leader.call('watch_event', { server: 'alpha_feed', event: 'ticket.created' }, id),
                leader.call('watch_event', { server: 'beta_feed', event: 'deploy.finished' }, id)
            ]);
            assert.match(push, /by push/);
            assert.match(webhook, /by webhook, through the relay the beta plugin set up/);
            assert.match(webhook, /Whoever runs that relay for beta can read/);
            for (const [row, name] of [[w.a, 'ticket.created'], [w.b, 'deploy.finished']]) {
                appendFileSync(join(row.path, 'updates'), JSON.stringify({ eventId: row.name, name,
                    timestamp: new Date().toISOString(), data: { value: row.name + ' delivered' } }) + '\n');
                await waitFor(async () => (await leader.call('recent_events', { plugin: row.name }, id)).includes(row.name + ' delivered'), 12000);
            }
            const { injectSteps } = hook(w.a.path, env, 'PreInvocation', { conversationId: id });
            const messages: string[] = injectSteps.map((step: { systemMessage: { systemMessage: string } }) => step.systemMessage.systemMessage);
            assert.equal(messages.length, 2);
            assertDeliveryPrefix(push, messages.find(m => m.startsWith('[alpha] '))!, 'alpha');
            assertDeliveryPrefix(webhook, messages.find(m => m.startsWith('[beta] '))!, 'beta');
        } finally { await leader.close(); }
    } finally { await relay.stop(); }
});

test('a different plugin can launch its own server.mjs with a bundle argument', t => {
    const w = rig(t), file = join(w.other.path, 'mcp_config.json');
    const launch = { command: 'node', args: ['${PLUGIN_ROOT}/server.mjs', '--bundle'] };
    writeFileSync(join(w.other.path,'server.mjs'), '');
    write(file, { mcpServers: { ev: launch } });
    write(join(w.dir,'rows'), [w.a,{ ...w.other, mcpServers: ['ev'] }]);
    const { servers } = readServers(w.env);
    assert.ok(servers.plain_ev);
    assert.equal(servers.alpha_ev,undefined);
});

test('copies honor the full settings directory without moving their shared claims', t => {
    const w = rig(t);
    const entry = join(w.a.path, 'unusual folder/deep/server.mjs');
    const state = join(w.dir, 'custom-state');
    const file = join(state, 'mcp-events/settings.json');
    const env = { ...w.env, AGENTPOLYFILL_STATE_DIR: state };
    write(file, { MCP_EVENTS_SKIP: 'alpha_feed' });
    const view = bundleView(entry, false, env);
    assert.ok(view);
    assert.equal(view.env.MCP_EVENTS_SKIP, 'alpha_feed');
    assert.equal(view.base, bundleView(entry, false, w.env)?.base);
    write(file, { MCP_EVENTS_PLUGINS: 'off' });
    assert.equal(bundleView(entry, false, env), undefined);
});

const personalReason = 'Events cannot confirm personal servers from mcp_config.json, so run agy mcp list to check that file.';

test('an unreadable personal configuration explains the inactive copy and preserves its saved choice', async t => {
    const w = rig(t), entry = join(w.a.path, 'unusual folder/deep/server.mjs');
    const file = join(w.config, 'mcp_config.json');
    const input = { conversationId: randomUUID(), workspacePaths: [w.a.path] };
    const start = () => hook(w.a.path, w.env, 'SessionStart', input);
    writeFileSync(file, '{"secret-value":');
    const c = await client(w.a, w.env);
    try { assert.deepEqual(await c.tools(), []); } finally { await c.close(); }
    assert.equal(start().injectSteps?.[0]?.systemMessage?.metadata?.user_markdown, personalReason);
    const r = spawnSync(process.execPath, [entry, '--choice', 'on'], { env: w.env, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes(personalReason));
    assert.equal(r.stderr, personalReason + '\n');
    assert.equal(choice(join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles'), 'alpha'), 'on');
    const off = spawnSync(process.execPath, [entry, '--choice', 'off'], { env: w.env, encoding: 'utf8' });
    assert.equal(off.stderr, '');
    assert.deepEqual(start(), {});
    const full = install(join(w.config, 'plugins/mcp-events'), 'mcp-events', '', false);
    write(join(w.dir, 'rows'), [w.a, full]);
    spawnSync(process.execPath, [entry, '--choice', 'on'], { env: w.env });
    assert.deepEqual(start(), {});
    rmSync(full.path, { recursive: true });
    write(join(w.dir, 'rows'), [w.a]);
    assert.deepEqual(hook(w.a.path, { ...w.env, MCP_EVENTS_OFF: '1' }, 'SessionStart', input), {});
    rmSync(file);
    spawnSync(process.execPath, [entry, '--choice', 'reset'], { env: w.env });
    assert.ok(bundleView(entry, true, w.env)?.self.permitted);
});

test('lookup failures identify the unreadable file or inventory command in the session', t => {
    const w = rig(t), input = { conversationId: randomUUID(), workspacePaths: [w.a.path] };
    const check = (why: string) => assert.equal(hook(w.a.path, w.env, 'SessionStart', input)
        .injectSteps?.[0]?.systemMessage?.metadata?.user_markdown, 'Events ' + why);
    const entry = join(w.a.path, 'unusual folder/deep/server.mjs');
    const why = (path: string, env = w.env) => eventsBundle.inspect(path, true, env).reasons;
    assert.deepEqual(why(entry, { ...w.env, PATH: '' }), ['Events cannot read the plugin inventory, so run agy plugin list --json to check its output.']);
    const installs = join(w.config, 'plugins'), moved = join(w.config, 'moved');
    renameSync(installs, moved);
    assert.deepEqual(why(entry), ['Events cannot read the installed plugins directory, so run agy plugin list --json to check the installation.']);
    renameSync(moved, installs);
    const long = 'a'.repeat(60), longRow = install(join(installs, long), long, 'lib/events');
    write(join(w.dir, 'rows'), [longRow]);
    assert.deepEqual(why(join(longRow.path, 'lib/events/server.mjs')), [`Events cannot register tool names over 64 characters, so check the name in ${long}'s plugin.json.`]);
    write(join(w.dir, 'rows'), [w.a]);
    const settings = join(w.dir, '.gemini/agentpolyfill/mcp-events/settings.json');
    write(settings, []);
    check('cannot read mcp-events/settings.json, so open that file and check its settings.');
    rmSync(settings);
    const policy = join(w.config, 'config.json');
    for (const value of [[], { plugins: [] }]) {
        write(policy, value);
        check('cannot read the plugin switches in config.json, so open that file and check its plugins object.');
    }
    rmSync(policy);
    const rows = join(w.dir, 'rows');
    for (const value of ['private text', '[3]', '{}']) {
        writeFileSync(rows, value);
        check('cannot read the plugin inventory, so run agy plugin list --json to check its output.');
    }
    for (const value of [[], [w.a, w.a], [{ ...w.a, mcpServers: {} }], [{ ...w.a, path: w.b.path }]]) {
        write(rows, value);
        check('cannot confirm the alpha installation, so run agy plugin list --json to check its entry.');
    }
    write(rows, [w.a]);
    write(join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles/choices/alpha.json'), []);
    check('cannot read the saved choice in alpha.json, so run the installed copy with --choice reset.');
    rmSync(join(w.dir, '.gemini/agentpolyfill/mcp-events/bundles/choices/alpha.json'));
    const marker = join(w.a.path, 'unusual folder/deep/version.json');
    const original = readFileSync(marker);
    write(marker, {});
    check("cannot verify version.json beside alpha's server.mjs, so open that file and check the copy's name and version.");
    writeFileSync(marker, original);
    const declarations = join(w.a.path, 'mcp_config.json');
    const servers = json(declarations);
    write(declarations, { mcpServers: [] });
    check("cannot read the mcpServers object in alpha's mcp_config.json, so open that file to check its declarations.");
    write(declarations, { mcpServers: {} });
    check("cannot confirm the ev launcher in alpha's mcp_config.json, so open that file and check the registered server.mjs.");
    write(declarations, servers);
    write(join(w.a.path, 'plugin.json'), []);
    check('cannot confirm alpha in its plugin.json, so run agy plugin validate --strict on the installed plugin directory.');
});

test('a partially listed plugin keeps its tools and names the omitted server in list_event_types', async t => {
    const w = rig(t), entry = join(w.a.path, 'unusual folder/deep/server.mjs');
    write(join(w.dir, 'rows'), [{ ...w.a, mcpServers: ['ev'] }]);
    const why = "Antigravity did not confirm alpha_feed in both inventories, so compare agy plugin list --json with alpha's mcp_config.json.";
    const c = await client(w.a, w.env);
    try {
        assert.equal((await c.tools()).length, 6);
        const answer = await c.call('list_event_types', {}, randomUUID());
        assert.deepEqual(JSON.parse(answer.slice(answer.indexOf('\n') + 1)), {
            servers: [], unavailable: [{ plugin: 'alpha', name: 'alpha_feed', why }]
        });
        assert.match(await c.call('list_event_types', { server: 'alpha_feed' }, randomUUID()), /did not confirm alpha_feed/);
        const args = { server: 'alpha_feed', event: 'ticket.created' }, id = randomUUID();
        const gate = hook(w.a.path, w.env, 'PreToolUse', { conversationId: id, workspacePaths: [w.a.path],
            transcriptPath: join(w.dir, '.gemini/antigravity-cli/brain', id, 'transcript.jsonl'),
            toolCall: { name: 'mcp_alpha_ev_watch_event', args } });
        assert.equal(gate.decision, 'force_ask');
        assert.ok(gate.overwrite);
        const reply = await c.request('tools/call', { name: 'watch_event', arguments: { ...args, ...gate.overwrite } });
        assert.equal(reply.isError, true);
    } finally { await c.close(); }
    const r = spawnSync(process.execPath, [entry, '--choice', 'on'], { env: w.env, encoding: 'utf8' });
    assert.ok(r.stdout.includes(why));
    assert.equal(r.stderr, why + '\n');
});

test('the running Events copy explains a newly unlisted server and writes each reason once per process', async t => {
    const w = rig(t), entry = join(w.a.path, 'unusual folder/deep/server.mjs'), id = randomUUID();
    write(join(w.dir, 'rows'), [w.a]);
    const c = await client(w.a, w.env);
    try {
        assert.match(await c.call('list_event_types', {}, id), /ticket.created/);
        write(join(w.dir, 'rows'), [{ ...w.a, mcpServers: ['ev'] }]);
        const changed = await c.call('list_event_types', {}, id);
        assert.match(changed, /did not confirm alpha_feed/);
        assert.doesNotMatch(changed, /ticket.created/);
    } finally { await c.close(); }

    write(join(w.a.path, 'mcp_config.json'), { mcpServers: {
        ev: json(join(w.a.path, 'mcp_config.json')).mcpServers.ev, feed: { command: [] }
    } });
    write(join(w.dir, 'rows'), [{ ...w.a, mcpServers: ['ev', 'feed', { private: 'hidden-value' }] }]);
    const stderr = t.mock.method(process.stderr, 'write', () => true);
    for (let i = 0; i < 2; i++) assert.ok(bundleView(entry, true, w.env));
    const lines = stderr.mock.calls.map(call => call.arguments[0]);
    assert.deepEqual(lines, [
        "Antigravity's copy cannot resolve the declaration for alpha_feed, so check its entry in alpha's mcp_config.json.\n",
        "Antigravity's copy cannot read a server name for alpha, so compare agy plugin list --json with alpha's mcp_config.json.\n"
    ]);
});

test('an unreadable workspace plugin directory explains the blocked conversation and keeps its gates closed', t => {
    const w = rig(t), { dir, ticket } = workspaceGate(w), workspace = dirname(dirname(dir));
    rmSync(dir, { recursive: true });
    writeFileSync(dir, 'private fixture');
    const why = 'Events cannot confirm the workspace plugins, so check the workspace paths and open the .agents/plugins directory in each one.';
    const input = { conversationId: randomUUID(), workspacePaths: [workspace] };
    assert.equal(hook(w.a.path, w.env, 'SessionStart', input).injectSteps?.[0]?.systemMessage?.metadata?.user_markdown, why);
    assert.equal(ticket(), undefined);
    const result = spawnSync(process.execPath, [join(w.a.path, 'unusual folder/deep/server.mjs'), '--choice', 'on'],
        { cwd: workspace, env: w.env, encoding: 'utf8' });
    assert.ok(result.stdout.includes(why));
    assert.equal(result.stderr, why + '\n');
    rmSync(dir);
    assert.deepEqual(hook(w.a.path, w.env, 'SessionStart', input), {});
    assert.ok(ticket());
});

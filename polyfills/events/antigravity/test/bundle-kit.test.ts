import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
// @ts-expect-error The same fixture installs the Events manifest and drives the host regression.
import { adapter, client, hook, install, json, write } from './bundle-fixture.mjs';
import { eventsBundleFlag, eventsFamily, eventsServerKey } from '../src/events-family.ts';
import { eventsBundle } from '../src/events-bundle.ts';
import { family, files, flag, service } from './fixtures/files-copy.ts';

let compiled: string;
before(() => {
    compiled = mkdtempSync(join(tmpdir(), 'agy-files-build-'));
    execFileSync(join(adapter, '../codex/node_modules/.bin/esbuild'), [
        'test/fixtures/files-copy.ts', '--bundle', '--format=esm', '--platform=node',
        '--outfile=' + join(compiled, 'server.mjs'), '--metafile=' + join(compiled, 'inputs.json'), '--log-level=error'
    ], { cwd: adapter });
    const inputs: Record<string, { imports: { path: string }[] }> = json(join(compiled, 'inputs.json')).inputs;
    const kit = Object.entries(inputs).filter(([path]) => path.startsWith('src/bundle-kit/'));
    assert.ok(kit.length);
    for (const [, input] of kit) for (const dependency of input.imports)
        assert.match(dependency.path, /^(?:node:|src\/bundle-kit\/|\.\.\/core\/src\/bundle\/)/);
});
after(() => rmSync(compiled, { recursive: true, force: true }));

function rig(t: TestContext) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-two-families-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const config = join(home, '.gemini/config'), state = join(home, '.gemini/agentpolyfill'), bin = join(home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/rows"\n', { mode: 0o700 });
    const env = { HOME: home, PATH: bin + ':' + process.env.PATH };
    const copy = (name: string, version = '1.0.0', folder = family.names.copy) => {
        const row = install(join(config, 'plugins', name), name, 'lib/events');
        const dir = join(row.path, folder), entry = join(dir, 'server.mjs');
        mkdirSync(dir, { recursive: true });
        copyFileSync(join(compiled, 'server.mjs'), entry);
        write(join(dir, family.names.version), { name: family.marker, version });
        const file = join(row.path, 'mcp_config.json'), declarations = json(file);
        declarations.mcpServers.fi = { command: 'node', args: ['${PLUGIN_ROOT}/' + folder + '/server.mjs', flag] };
        write(file, declarations);
        const hooks = join(row.path, 'hooks.json');
        write(hooks, { ...json(hooks), [files.hookGroup(name)]: {
            PreToolUse: [{ matcher: 'mcp_' + name + '_fi_(list_servers|enable)', hooks: [
                { type: 'command', command: `node "./${folder}/server.mjs" ${flag} --hook gate` }
            ] }]
        } });
        return { ...row, dir, entry, mcpServers: Object.keys(declarations.mcpServers) };
    };
    const rows = (...plugins: object[]) => write(join(home, 'rows'), plugins);
    const change = (entry: string, answer: string) => execFileSync(process.execPath, [entry, '--choice', answer], { env, encoding: 'utf8' });
    return { home, config, state, env, copy, rows, change };
}

test('Files discovers its registered path and marker and stands down only for its own enabled full plugin', t => {
    const w = rig(t), a = w.copy('alpha', '2.5.0', 'moved/copy');
    w.rows(a);
    const view = () => files.bundleView(a.entry, true, w.env);
    const events = () => eventsBundle.bundleView(join(a.path, 'lib/events/server.mjs'), true, w.env);
    assert.equal(view()?.self.version, '2.5.0');
    assert.equal(view()?.self.ask, true);
    assert.equal(view()?.self.permitted, false);
    const marker = join(a.dir, family.names.version);
    write(marker, { name: 'mcp-events-antigravity', version: '2.5.0' });
    assert.equal(view(), undefined);
    assert.ok(events());
    write(marker, { name: family.marker, version: '2.5.0' });
    const fullEvents = install(join(w.config, 'plugins/mcp-events'), 'mcp-events', '', false);
    w.rows(a, fullEvents);
    assert.ok(view()); assert.equal(events(), undefined);
    const fullFiles = install(join(w.config, 'plugins/mcp-files'), 'mcp-files', '', false);
    w.rows(a, fullEvents, fullFiles);
    assert.equal(view(), undefined);
    write(join(w.config, 'config.json'), { plugins: { 'mcp-events': { enabled: false } } });
    assert.ok(events()); assert.equal(view(), undefined);
});

test('Files reads its own global switch and aliases in the environment and settings, including redirected settings', t => {
    const w = rig(t), a = w.copy('alpha');
    w.rows(a);
    const entry = join(a.path, 'lib/events/server.mjs');
    const env = { ...w.env, AGENTPOLYFILL_STATE_DIR: join(w.home, 'override') };
    for (const key of [family.off, ...family.offAliases!]) {
        assert.equal(files.bundleView(a.entry, true, { ...env, [key]: '1' }), undefined);
        assert.ok(eventsBundle.bundleView(entry, true, { ...env, [key]: '1' }));
        for (const root of [w.state, env.AGENTPOLYFILL_STATE_DIR]) {
            const file = join(root, family.names.settings);
            write(file, { [key]: '1' });
            assert.equal(files.bundleView(a.entry, true, env), undefined);
            assert.ok(eventsBundle.bundleView(entry, true, env));
            rmSync(file);
        }
    }
    write(join(w.state, 'mcp-events/settings.json'), { MCP_EVENTS_OFF: '1' });
    assert.ok(files.bundleView(a.entry, true, { ...env, MCP_EVENTS_OFF: '1' }));
    assert.equal(eventsBundle.bundleView(entry, true, env), undefined);
});

test('Files uses its own approval card, generation, reset command and saved answer', async t => {
    const w = rig(t), a = w.copy('alpha'), id = randomUUID();
    w.rows(a);
    const eventsEntry = join(a.path, 'lib/events/server.mjs');
    const view = () => files.bundleView(a.entry, true, w.env)!;
    const eventView = () => eventsBundle.bundleView(eventsEntry, true, w.env)!;
    const input = { conversationId: id, transcriptPath: join(w.home, '.gemini/antigravity-cli/brain', id, 'transcript.jsonl'),
        toolCall: { name: 'mcp_alpha_fi_enable', args: {} } };
    const run = async (mode: string, attended: boolean) => {
        let response: Record<string, unknown> = {};
        await files.hook(service, view(), mode, input, attended, async out => { response = out; });
        return response;
    };
    assert.deepEqual(await run('start', false), {});
    assert.match(JSON.stringify(await run('start', true)), /Call mcp_alpha_fi_enable to offer Files for alpha/);
    const card = await run('gate', true);
    assert.equal(card.decision, 'force_ask');
    assert.match(String(card.reason), /^Turn on Files for alpha\?.*Not now.*Turn on/);
    assert.deepEqual(await run('start', true), {});
    const record = json(join(view().base, 'choices/alpha.json'));
    assert.equal(record.answer, 'off');
    assert.equal(await eventsBundle.approve(eventView().base, 'alpha', record.generation), false);
    assert.equal(await files.approve(view().base, 'alpha', record.generation), true);
    assert.equal(view().self.permitted, true);
    assert.equal(files.bundleView(a.entry, false, w.env)!.self.permitted, false);
    assert.equal(w.change(eventsEntry, 'off'), 'Events is off for alpha. Reopen the conversation.\n');
    assert.equal(view().self.permitted, true);
    assert.equal(w.change(a.entry, 'reset'), 'Files now uses the default for alpha. Reopen the conversation.\n');
    assert.equal(view().self.permitted, false);
    assert.equal(eventView().self.permitted, false);
    write(join(a.dir, 'bundle.json'), { ask: false });
    assert.equal(view().self.permitted, true);
    assert.equal(w.change(a.entry, 'off'), 'Files is off for alpha. Reopen the conversation.\n');
    assert.equal(view().self.permitted, false);
    w.change(eventsEntry, 'on');
    assert.equal(eventView().self.permitted, true);
    assert.equal(view().self.permitted, false);
});

test('coinstalled copies serve the same owner through separate claims and state and exclude every copy server', async t => {
    const w = rig(t), a = w.copy('alpha'), id = randomUUID();
    const plain = install(join(w.config, 'plugins/plain'), 'plain', '', false);
    const config = join(a.path, 'mcp_config.json'), data = json(config);
    data.mcpServers.another = { command: 'node', args: ['--agentpolyfill-custom-bundle=v1'] };
    write(config, data);
    write(join(w.config, 'mcp_config.json'), { mcpServers: { personal: { url: 'https://personal.invalid' } } });
    w.rows({ ...a, mcpServers: Object.keys(data.mcpServers) }, plain);
    write(join(a.dir, 'bundle.json'), { ask: false });
    const e = await client(a, w.env);
    try {
        const f = await client(a, w.env, 'fi');
        try {
            assert.deepEqual(await f.tools(), ['list_servers']);
            assert.equal((await e.tools()).length, 6);
            const filesState = join(w.state, family.names.bundles, 'owners/alpha');
            assert.deepEqual(JSON.parse(await f.call('list_servers', {}, id)), [
                { name: 'alpha', id: 'alpha', pluginRoot: a.path, stateFolder: filesState, servers: ['alpha_feed'] }
            ]);
            const events = await e.call('list_event_types', {}, id);
            assert.match(events, /alpha_feed/);
            assert.doesNotMatch(events, /alpha_ev|alpha_fi\b|alpha_another|personal|plain_feed/);
            for (const familyRoot of ['mcp-events/bundles', family.names.bundles]) {
                const base = join(w.state, familyRoot);
                assert.ok(existsSync(join(base, 'owners/alpha/service', id, 'owner.json')));
                const claims = readdirSync(join(base, 'claims')).map(dir => json(join(base, 'claims', dir, 'claims.json')));
                assert.equal(claims.length, 2);
                assert.ok(claims.every(batch => batch.some((claim: { owner: string }) => claim.owner === 'alpha')));
            }
        } finally { await f.close(); }
    } finally { await e.close(); }
});

for (const tie of [false, true]) test('Files combines eligible plugins by ' + (tie ? 'plugin name for equal versions' : 'newest version'), async t => {
    const w = rig(t), a = w.copy('alpha', tie ? '1.10.0' : '1.9.0'), b = w.copy('beta', '1.10.0'),
        c = w.copy('gamma', '2.0.0'), d = w.copy('delta', '3.0.0');
    w.rows(d, c, b, a);
    for (const row of [a, b, c, d]) write(join(row.dir, 'bundle.json'), { ask: false, combine: row !== c });
    w.change(d.entry, 'off');
    const leader = await client(tie ? a : b, w.env, 'fi');
    try {
        const follower = await client(tie ? b : a, w.env, 'fi');
        try { assert.deepEqual(await follower.tools(), []); } finally { await follower.close(); }
        const group = JSON.parse(await leader.call('list_servers', {}, randomUUID()));
        assert.deepEqual(group.map((scope: { name: string }) => scope.name).sort(), ['alpha', 'beta']);
        const privateCopy = await client(c, w.env, 'fi');
        try {
            const solo = JSON.parse(await privateCopy.call('list_servers', {}, randomUUID()));
            assert.deepEqual(solo.map((scope: { name: string }) => scope.name), ['gamma']);
        } finally { await privateCopy.close(); }
    } finally { await leader.close(); }
});

test('a starting server reads the plugin list once, and reads it again for each later list and call', async t => {
    const w = rig(t), a = w.copy('alpha'), calls = join(w.home, 'calls');
    writeFileSync(join(w.home, 'bin/agy'), '#!/bin/sh\necho x >> "$HOME/calls"\n/bin/cat "$HOME/rows"\n', { mode: 0o700 });
    const reads = () => existsSync(calls) ? readFileSync(calls, 'utf8').length / 2 : 0;
    w.rows(a);
    w.change(a.entry, 'on');
    rmSync(calls, { force: true });
    const server = await client(a, w.env, 'fi');
    t.after(() => server.close());
    assert.deepEqual(await server.tools(), ['list_servers']);
    assert.equal(reads(), 1);
    // The next list sees a plugin that was turned off right after the first one.
    w.rows({ ...a, enabled: false });
    assert.deepEqual(await server.tools(), []);
    w.rows(a);
    assert.deepEqual(await server.tools(), ['list_servers']);
    const before = reads();
    assert.equal((await server.request('tools/call', { name: 'list_servers', arguments: {} })).isError, true);
    assert.ok(reads() > before);
});
test('a family can bind an operation approval to the owner declarations it showed', async t => {
    const w = rig(t), a = w.copy('alpha'), id = randomUUID();
    w.rows(a);
    write(join(a.dir, 'bundle.json'), { ask: false });
    const c = await client(a, w.env, 'fi');
    try {
        assert.deepEqual(await c.tools(), ['list_servers']);
        const input = { conversationId: id, workspacePaths: [a.path], toolCall: { name: 'mcp_alpha_fi_list_servers', args: {} } };
        const ticket = hook(a.path, w.env, 'PreToolUse', input);
        const config = join(a.path, 'mcp_config.json'), data = json(config);
        data.mcpServers.feed = { url: 'https://changed.invalid' };
        write(config, data);
        const result = await c.request('tools/call', { name: 'list_servers', arguments: ticket.overwrite });
        assert.equal(result.isError, true);
        assert.deepEqual(JSON.parse(await c.call('list_servers', {}, id))[0].servers, ['alpha_feed']);
        const full = join(a.path, '.agents/plugins/full/plugin.json');
        write(full, { name: 'mcp-events' });
        assert.ok(hook(a.path, w.env, 'PreToolUse', input).overwrite);
        write(full, { name: 'mcp-files' });
        assert.deepEqual(hook(a.path, w.env, 'PreToolUse', input), { decision: 'allow' });
    } finally { await c.close(); }
});

test('the Events descriptor agrees with the shipped launcher, hooks group, default folder and version file', () => {
    const manifest = json(join(adapter, 'bundle-manifest.json'));
    assert.equal(manifest.folder, eventsFamily.names.copy);
    assert.equal(manifest.entry['mcp_config.json'].mcpServers[eventsServerKey].args[1], eventsBundleFlag);
    assert.ok(Object.hasOwn(manifest.entry['hooks.json'], eventsBundle.hookGroup('{owner}')));
    assert.ok(manifest.files.some((file: { to: string }) => file.to === eventsFamily.names.version));
    assert.equal(json(join(adapter, eventsFamily.names.version)).name, eventsFamily.marker);
});

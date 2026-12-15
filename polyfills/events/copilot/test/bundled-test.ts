import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
// @ts-expect-error JavaScript fixture also runs directly with Node.
import { adapter, plugin, read, write } from './bundle-fixture.mjs';
import { ROOT, Extension, newSession, sleep, temp, untilActive, waitFor, world } from './harness.ts';
import { ownerKey } from '../src/choice.ts';
import type { InstalledPlugin } from '../src/plugin-servers.ts';

const folder = 'nested/arbitrary copy';
const manifest = () => read(join(adapter, 'bundle-manifest.json'));
const copy = (base: string, owner: string): InstalledPlugin => plugin(base, owner);
const file = (p: InstalledPlugin, name: string) => join(p.rootPath!, folder, name);
const entry = (p: InstalledPlugin) => join(p.rootPath!, 'extensions', p.name + '-events', 'extension.mjs');

test('the manifest installs a relocatable copy, license and owner entry', () => {
    const m = manifest();
    assert.equal(m.extension, 'events');
    assert.equal(m.host, 'copilot');
    assert.equal(m.version, read(join(adapter, 'plugin/plugin.json')).version);
    const a = copy(temp(), 'alpha');
    for (const f of m.files) assert.ok(readFileSync(file(a, f.to)).equals(readFileSync(join(adapter, f.from))));
    assert.ok(existsSync(file(a, 'LICENSE')) && existsSync(file(a, 'THIRD_PARTY_LICENSES.txt')));
    assert.ok(existsSync(entry(a)));
    assert.match(readFileSync(file(a, 'README.md'), 'utf8'), /Events from AgentPolyfill/);
    const odd = 'vendor/quoted "names"/$& #1';
    const named = plugin(temp(), 'maps', { folder: odd });
    assert.equal(read(join(named.rootPath, 'extensions/maps-events/events.json')).folder, odd);
    assert.ok(existsSync(join(named.rootPath, odd, 'bundle.mjs')));
});

test('inventory applies every settings rule and excludes disabled or unregistered plugins', async () => {
    const { inventory } = await import('../src/bundle.ts');
    const home = temp(), a = copy(home, 'alpha'), bare = plugin(home, 'bare', { bundle: false });
    const settings = file(a, 'bundle.json');
    const flags = () => inventory([a, bare], home).map(m => [m.owner, m.ask, m.combine]);
    assert.deepEqual(flags(), [['alpha', false, true]]);
    assert.deepEqual(inventory([{ ...a, enabled: false }], home), []);
    for (const [value, ask, combine] of [[{}, false, true], [{ other: 1 }, false, true], [{ ask: true }, true, true],
        [{ combine: false }, false, false], [{ ask: false, combine: true }, false, true],
        [[], true, false], [null, true, false], [1, true, false], [true, true, false],
        [{ ask: 'true' }, true, false], [{ combine: 1 }, true, false]]) {
        write(settings, value);
        assert.deepEqual(flags(), [['alpha', ask, combine]]);
    }
    for (const bad of ['{', '{}'.padEnd(16385)]) {
        writeFileSync(settings, bad);
        assert.deepEqual(flags(), [['alpha', true, false]]);
    }
    write(settings, {});
    chmodSync(settings, 0);
    try { if (process.getuid?.() !== 0) assert.deepEqual(flags(), [['alpha', true, false]]); }
    finally { chmodSync(settings, 0o600); }
});

function rig(inherited: NodeJS.ProcessEnv = {}) {
    const w = world(), alpha = copy(w.dir, 'alpha'), beta = copy(w.dir, 'beta');
    const bare = plugin(w.dir, 'bare', { bundle: false });
    const rows = [alpha, beta, bare];
    const configured = rows.map(p => ({ name: p.name + '-server', source: 'plugin', sourcePlugin: p.name, sourcePluginVersion: p.version, enabled: true }));
    const children: Extension[] = [];
    const openTerminal = (session: string) => {
        const lock = join(w.copilotHome, 'session-state', session, 'inuse.' + process.pid + '.lock');
        mkdirSync(join(lock, '..'), { recursive: true });
        writeFileSync(lock, String(process.pid));
        write(join(w.copilotHome, 'open-sessions-state.json'), { [session]: { schemaVersion: 1, openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } });
    };
    const launch = (p: InstalledPlugin, session: string, options: { rows?: InstalledPlugin[]; interactive?: boolean; manualMessage?: boolean; answer?: string; off?: boolean; failures?: number[]; noUid?: boolean; brokenLog?: boolean; noDialog?: boolean; reloadFails?: boolean } = {}) => {
        const listing = join(w.dir, newSession());
        write(listing, options.rows ?? rows);
        if (options.interactive) openTerminal(session);
        const env = w.env(session, {
            ...inherited,
            FAKE_BROKEN_LOG: options.brokenLog ? '1' : undefined, FAKE_NO_DIALOG: options.noDialog ? '1' : undefined,
            FAKE_RELOAD_FAILS: options.reloadFails ? '1' : undefined, FAKE_INVENTORY_FAILURES: JSON.stringify(options.failures ?? []), FAKE_NO_POSIX_UID: options.noUid ? '1' : undefined,
            COPILOT_PLUGIN_ROOT: p.rootPath, FAKE_COPILOT_PLUGINS: listing, FAKE_UI: options.answer, FAKE_PROMPT_MODE: options.interactive || options.manualMessage ? '' : '1',
            MCP_EVENTS_WAKE_GAP_S: '0', MCP_EVENTS_CONFIG: join(w.copilotHome, 'mcp-config.json'), MCP_EVENTS_OFF: options.off ? '1' : undefined,
            FAKE_COPILOT_CONFIGURED: JSON.stringify([...configured, { name: 'tickets', enabled: true, source: 'user' }])
        });
        const child = new Extension(env, w.cwd, entry(p));
        const inspector = new Extension(env, w.cwd, join(p.rootPath!, 'extensions', p.name + '-events-inventory', 'extension.mjs'));
        children.push(child, inspector);
        return Object.assign(child, { inspector, owner: p.name, listing });
    };
    const stop = async () => { for (const child of children.splice(0)) await child.stop(); };
    const registry = join(w.dir, 'installed.json');
    write(registry, rows);
    const cliEnv = w.env(newSession(), { TEST_ROWS: registry, NODE_OPTIONS: '--require=' + JSON.stringify(join(ROOT, 'test/fake-sdk/installed.cjs')) });
    return { w, alpha, beta, bare, rows, launch, stop, cliEnv, openTerminal };
}

const toolsOn = async (child: Extension & { owner: string }, owners: string[]) => {
    await waitFor(() => child.published.length > 0, 8500, 'owner tools: ' + owners);
    assert.equal(child.published.length, 6);
    for (const tool of child.published) {
        assert.ok(tool.name.startsWith(child.owner + '_events_'));
        assert.equal(tool.skipPermission, false);
        assert.deepEqual(tool.parameters.properties.plugin?.enum.slice().sort(), owners.slice().sort());
    }
};
const quiet = async (child: Extension) => {
    await waitFor(() => child.child.exitCode === 0, 8000, 'inactive copy to exit: ' + child.stderr);
    assert.deepEqual(child.published, []);
};

test('a manifest-only copy serves only its declaring plugins, preserves watch consent and wakes under the declaring name after a change of leader', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    const session = newSession();
    const follower = r.launch(r.beta, session), leader = r.launch(r.alpha, session);
    await toolsOn(leader, ['alpha', 'beta']); assert.deepEqual((await follower.joined).tools, []);
    const all = await leader.call('alpha_events_list_event_types');
    assert.match(all.text, /alpha-server/); assert.match(all.text, /beta-server/);
    const list = await leader.call('alpha_events_list_event_types', { plugin: 'beta' });
    assert.match(list.text, /beta-server/); assert.match(list.text, /ticket.created/);
    assert.doesNotMatch(list.text, /alpha-server|bare-server|tickets/);
    const args = { server: 'beta-server', event: 'ticket.created', note: 'show the ticket' };
    leader.uiMode('no');
    assert.equal((await leader.call('alpha_events_watch_event', args)).isError, true);
    leader.uiMode('yes');
    assert.equal((await leader.call('alpha_events_watch_event', args)).isError, false);
    assert.match(leader.asked.at(-1)!.message, /Allow beta's server "beta-server" to notify Copilot about "ticket.created"\?/);
    assert.doesNotMatch(leader.asked.at(-1)!.message, /MCP server|mcp-events|a watch/);
    const upstream = join(r.beta.rootPath!, 'upstream.jsonl');
    const emit = (id: number) => writeFileSync(upstream, JSON.stringify({ eventId: 'item-' + id, name: 'ticket.created',
        timestamp: new Date().toISOString(), data: { ticketId: 'T-' + id } }) + '\n', { flag: 'a' });
    await untilActive(leader, undefined, 'alpha_events_list_watches');
    emit(1);
    await waitFor(() => leader.sent.some(s => /beta/.test(s.options.prompt)));
    assert.equal((await leader.call('alpha_events_get_event', { id: 'e1' })).isError, true);
    assert.equal((await leader.call('alpha_events_get_event', { plugin: 'bare', id: 'e1' })).isError, true);
    assert.match((await leader.call('alpha_events_get_event', { plugin: 'beta', id: 'e1' })).text, /T-1/);
    await r.stop();
    const next = r.launch(r.beta, session, { rows: [r.beta] });
    await toolsOn(next, ['beta']);
    assert.match((await next.call('beta_events_list_watches')).text, /beta-server/);
    assert.match((await next.call('beta_events_get_event', { id: 'e1' })).text, /T-1/);
    await untilActive(next, undefined, 'beta_events_list_watches');
    emit(2);
    await waitFor(() => next.sent.some(s => /beta/.test(s.options.prompt)));
    assert.match((await next.call('beta_events_get_event', { id: 'e2' })).text, /T-2/);
});

test('full plugin and off switch leave no tools, question or service', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.alpha, 'bundle.json'), { ask: true });
    for (const options of [{ off: true }, { rows: [...r.rows, { ...r.beta, name: 'mcp-events' }] }]) {
        const child = r.launch(r.alpha, newSession(), { ...options, interactive: true });
        await quiet(child); await quiet(child.inspector); assert.equal(child.inspector.asked.length, 0);
    }
});

test('a saved off before any question stops a default copy alone and in a combined group', async t => {
    const r = rig(); t.after(r.stop);
    const gamma = copy(r.w.dir, 'gamma');
    const answer = (value: string) => execFileSync(process.execPath, [file(r.beta, 'choice.mjs'), value], { env: r.cliEnv });
    answer('off');
    const alone = r.launch(r.beta, newSession(), { rows: [r.beta], interactive: true });
    await quiet(alone); await quiet(alone.inspector);
    assert.deepEqual(alone.inspector.asked, []);
    const rows = [r.alpha, r.beta, gamma];
    const id = newSession(), leader = r.launch(r.alpha, id, { rows }), disabled = r.launch(r.beta, id, { rows });
    await toolsOn(leader, ['alpha', 'gamma']); await quiet(disabled);
    assert.equal((await leader.call('alpha_events_list_event_types', { plugin: 'beta' })).isError, true);
    await r.stop();
    answer('on');
    const enabled = r.launch(r.alpha, newSession(), { rows });
    await toolsOn(enabled, ['alpha', 'beta', 'gamma']);
    assert.match((await enabled.call('alpha_events_list_event_types', { plugin: 'beta' })).text, /beta-server/);
});

for (const answer of ['yes', 'no', 'cancel']) test('a native ' + answer + ' is remembered per owner, can be reset, and an unattended session records nothing', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const launch = (interactive: boolean, mode = answer) => r.launch(r.alpha, newSession(), { rows: [r.alpha], interactive, answer: mode });
    const unattended = launch(false); await quiet(unattended); await quiet(unattended.inspector); assert.equal(unattended.inspector.asked.length, 0);
    assert.match(unattended.inspector.notices.join(' '), /Events for alpha is off.*choice.mjs' alpha marketplace:local on/);
    assert.equal(existsSync(join(r.w.copilotHome, 'events-choices')), false);
    const first = launch(true);
    await quiet(first.inspector);
    assert.equal(first.inspector.reload, answer === 'yes');
    assert.deepEqual(first.inspector.asked.map(a => a.options), [['Not now', 'Turn on']]);
    assert.equal(first.inspector.asked[0]!.message, "Turn on Events for alpha? alpha's servers can then notify Copilot (for example when a job finishes), and Copilot starts a turn in this session when they do.");
    const state = answer === 'yes' ? 'on' : 'off';
    const reverse = state === 'on' ? 'off' : 'on';
    assert.deepEqual(first.inspector.notices, [`Events for alpha is ${state}. To turn it ${reverse}, run node '${realpathSync(file(r.alpha, 'choice.mjs'))}' alpha marketplace:local ${reverse}`]);
    await r.stop();
    const again = launch(false);
    if (answer === 'yes') await toolsOn(again, ['alpha']); else await quiet(again);
    assert.equal(again.asked.length, 0);
    await r.stop();
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'reset'], { env: r.cliEnv });
    const reset = launch(true, 'yes'); await quiet(reset.inspector); assert.equal(reset.inspector.asked.length, 1); assert.equal(reset.inspector.reload, true);
});

test('three copies elect by version then owner; separate, unanswered and refused copies do not combine', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    const gamma = copy(r.w.dir, 'gamma');
    r.rows.push(gamma);
    for (const versions of [['1.2.0', '1.2.0', '1.2.0'], ['1.2.0', '1.10.0', '1.3.0']]) {
        for (const [i, p] of [r.alpha, r.beta, gamma].entries()) write(file(p, 'release.json'), { extension: 'events', host: 'copilot', version: versions[i] });
        const session = newSession();
        const children = [r.alpha, r.beta, gamma].map(p => r.launch(p, session));
        const win = versions[1] === '1.10.0' ? 1 : 0;
        await toolsOn(children[win]!, ['alpha', 'beta', 'gamma']);
        for (const [i, c] of children.entries()) if (i !== win) assert.deepEqual((await c.joined).tools, []);
        await r.stop();
    }
    write(file(r.beta, 'bundle.json'), { combine: false });
    write(file(gamma, 'bundle.json'), { ask: true });
    for (const interactive of [false, true, false]) {
        const session = newSession();
        const a = r.launch(r.alpha, session), b = r.launch(r.beta, session), c = r.launch(gamma, session, { interactive, answer: 'no' });
        await toolsOn(a, ['alpha']); await toolsOn(b, ['beta']); await quiet(c);
        await quiet(c.inspector); assert.equal(c.inspector.asked.length, interactive ? 1 : 0);
        await r.stop();
    }
});

test('split inventories cover every owner once and two foreground sessions have independent claims', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    const one = newSession(), two = newSession();
    const a = r.launch(r.alpha, one, { rows: [r.alpha] }), b = r.launch(r.beta, one),
        other = r.launch(r.alpha, two);
    await toolsOn(a, ['alpha']); await toolsOn(b, ['beta']); await toolsOn(other, ['alpha', 'beta']);
});

test('a transient serving inventory failure still starts the claimed owner', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    const a = r.launch(r.alpha, newSession(), { failures: [3] });
    await toolsOn(a, ['alpha', 'beta']);
    const result = await a.call('alpha_events_list_event_types', { plugin: 'beta' });
    assert.match(result.text, /beta-server/);
});

test('an owner can take its claim back while its elected copy is still starting', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    const id = newSession();
    const a = r.launch(r.alpha, id, { failures: [3, 4, 5] });
    await toolsOn(a, ['alpha', 'beta']);
    const b = r.launch(r.beta, id);
    assert.equal((await a.call('alpha_events_list_event_types', { plugin: 'beta' })).isError, true);
    await toolsOn(b, ['beta']);
    assert.match((await b.call('beta_events_list_event_types')).text, /beta-server/);
    assert.match((await a.call('alpha_events_list_event_types')).text, /alpha-server/);
});

for (const noUid of [false, true]) test('separate service with ' + (noUid ? 'no POSIX user ID' : 'a nonprivate claims folder'), async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    if (!noUid) {
        const directory = join(r.w.copilotHome, 'events-claims');
        mkdirSync(directory);
        chmodSync(directory, 0o755);
    }
    const id = newSession();
    const a = r.launch(r.alpha, id, { noUid }), b = r.launch(r.beta, id, { noUid });
    for (const child of [a, b]) {
        await toolsOn(child, [child.owner]);
        const result = await child.call(child.owner + '_events_list_event_types');
        assert.match(result.text, new RegExp(child.owner + '-server'));
        assert.doesNotMatch(result.text, child === a ? /beta-server|bare-server|tickets/ : /alpha-server|bare-server|tickets/);
    }
    const duplicate = r.launch(r.alpha, id, { noUid });
    assert.deepEqual((await duplicate.joined).tools, []);
    if (!noUid) {
        const directory = join(r.w.copilotHome, 'events-claims');
        chmodSync(directory, 0o700);
        assert.deepEqual((await r.launch(r.alpha, id).joined).tools, []);
        chmodSync(directory, 0o755);
    }
    await r.stop();
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const full = r.launch(r.alpha, newSession(), { noUid, rows: [...r.rows, { ...r.beta, name: 'mcp-events' }], interactive: true });
    await quiet(full); await quiet(full.inspector);
    assert.deepEqual(full.inspector.asked, []);
    const unattended = r.launch(r.alpha, newSession(), { noUid });
    await quiet(unattended); await quiet(unattended.inspector);
    assert.deepEqual(unattended.inspector.asked, []);
    const ask = r.launch(r.alpha, newSession(), { noUid, interactive: true, answer: 'yes' });
    await quiet(ask.inspector);
    assert.equal(ask.inspector.reload, true);
    const enabled = r.launch(r.alpha, newSession(), { noUid });
    await toolsOn(enabled, ['alpha']);
});

test('a throwing terminal dialog leaves Events off and shows the manual switch once', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const launch = () => r.launch(r.alpha, newSession(), { rows: [r.alpha], interactive: true, answer: 'none' });
    const first = launch();
    await quiet(first.inspector);
    assert.deepEqual(first.inspector.notices, [`Turn on Events for alpha? alpha's servers can then notify Copilot (for example when a job finishes), and Copilot starts a turn in this session when they do. Events for alpha is off because Copilot could not show the question. To turn it on, run node '${realpathSync(file(r.alpha, 'choice.mjs'))}' alpha marketplace:local on`]);
    const second = launch();
    await quiet(second.inspector);
    assert.equal(second.inspector.asked.length + second.inspector.notices.length, 0);
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'on'], { env: r.cliEnv });
    const enabled = launch(); await toolsOn(enabled, ['alpha']);
    await r.stop();
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'off'], { env: r.cliEnv });
    const disabled = launch(); await quiet(disabled); await quiet(disabled.inspector); assert.deepEqual(disabled.inspector.asked, []);
});

test('a terminal without dialogs or a working timeline still saves off and reports the reversal on stderr', async t => {
    const r = rig(); t.after(r.stop);
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const first = r.launch(r.alpha, newSession(), { interactive: true, noDialog: true, brokenLog: true });
    await quiet(first.inspector);
    assert.deepEqual(first.inspector.asked, []);
    assert.match(first.inspector.stderr, /Events for alpha is off.*choice.mjs' alpha marketplace:local on/);
    const again = r.launch(r.alpha, newSession(), { interactive: true, answer: 'yes' });
    await quiet(again.inspector);
    assert.deepEqual(again.inspector.asked, []);
    assert.equal(again.inspector.reload, false);
});

test('a slow terminal shows the question without an unattended notice', async t => {
    const r = rig(); t.after(r.stop);
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const id = newSession(), child = r.launch(r.alpha, id, { manualMessage: true });
    await quiet(child);
    await sleep(1000);
    assert.equal(child.inspector.notices.length, 0);
    r.openTerminal(id);
    await waitFor(() => child.inspector.asked.length === 1);
    await quiet(child.inspector);
    assert.equal(child.inspector.notices.length, 1);
    assert.ok(child.inspector.notices[0]!.startsWith('Events for alpha is on.'));
});

test('concurrent unattended sessions show one off notice per answer key and leave the question pending', async t => {
    const r = rig(); t.after(r.stop);
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const start = (p: InstalledPlugin) => r.launch(p, newSession(), { rows: [p] }).inspector;
    const first = start(r.alpha), second = start(r.alpha);
    await Promise.all([quiet(first), quiet(second)]);
    assert.equal(first.notices.length + second.notices.length, 1);
    const later = start(r.alpha); await quiet(later);
    assert.deepEqual(later.notices, []);
    const otherCopy = { ...r.alpha, marketplace: 'elsewhere' };
    const other = start(otherCopy); await quiet(other);
    assert.equal(other.notices.length, 1);
    const unavailable = r.launch(otherCopy, newSession(), { rows: [otherCopy], interactive: true, noDialog: true });
    await quiet(unavailable.inspector);
    assert.deepEqual(unavailable.inspector.notices, []);
    const interactive = r.launch(r.alpha, newSession(), { interactive: true });
    await quiet(interactive.inspector);
    assert.equal(interactive.inspector.asked.length, 1);
});

test('a mount registry failure reports one line and still serves the directory plugin', async t => {
    const r = rig(); t.after(r.stop);
    const mount = { ...r.alpha, marketplace: '' };
    const registry = join(r.w.copilotHome, 'events-mounts');
    if (process.platform === 'win32') writeFileSync(registry, 'unusable');
    else { mkdirSync(registry); chmodSync(registry, 0o775); }
    const child = r.launch(mount, newSession(), { rows: [mount], interactive: true });
    await toolsOn(child, ['alpha']);
    assert.match((await child.call('alpha_events_list_event_types')).text, /alpha-server/);
    await quiet(child.inspector);
    const why = process.platform === 'win32' ? 'it is not a directory' : 'another user can write to it';
    assert.deepEqual(child.inspector.notices, [`Events cannot use events-mounts because ${why}, so inspect its permissions in your Copilot home.`]);
});

test('mount registration prunes dead records and each inspector removes its own record on shutdown', async t => {
    const r = rig(); t.after(r.stop);
    const mount = { ...r.alpha, marketplace: '' };
    const dir = join(r.w.copilotHome, 'events-mounts');
    mkdirSync(dir, { mode: 0o700 });
    const deadPid = spawnSync(process.execPath, ['-e', '']).pid;
    const stale = join(dir, deadPid + '-' + newSession() + '-' + ownerKey('alpha', 'path:' + mount.rootPath));
    writeFileSync(stale, '{}');
    const id = newSession(), options = { rows: [mount], interactive: true };
    const first = r.launch(mount, id, options);
    await toolsOn(first, ['alpha']);
    await waitFor(() => readdirSync(dir).some(name => join(dir, name) !== stale));
    assert.equal(existsSync(stale), false);
    const next = r.launch(mount, id, options);
    assert.deepEqual((await next.joined).tools, []);
    await waitFor(() => readdirSync(dir).length === 2);
    await first.inspector.stop();
    assert.equal(readdirSync(dir).length, 1);
    next.inspector.event('session.shutdown');
    await quiet(next.inspector);
    assert.deepEqual(readdirSync(dir), []);
});

test('a directory mount can reverse its answer during its Copilot session, including after a failed reload', async t => {
    const r = rig(); t.after(r.stop);
    const mount = { ...r.alpha, marketplace: '' };
    const id = newSession();
    write(file(mount, 'bundle.json'), { ask: true });
    const first = r.launch(mount, id, { rows: [mount], interactive: true, answer: 'yes', reloadFails: true });
    await waitFor(() => first.inspector.notices.length === 2);
    assert.ok(first.inspector.notices[0]?.includes(`Keep copilot --experimental --plugin-dir '${realpathSync(mount.rootPath!)}' open. To turn it off, run node `));
    assert.equal(first.inspector.notices.at(-1), 'Restart this Copilot session to use Events for alpha.');
    write(r.cliEnv.TEST_ROWS!, []);
    const script = file(mount, 'choice.mjs');
    const change = () => execFileSync(process.execPath, [script, 'alpha', 'path:' + realpathSync(mount.rootPath!), 'off'], { env: r.cliEnv, encoding: 'utf8', stdio: 'pipe' });
    assert.equal(change().trim(), 'Events for alpha is off. Restart each open Copilot session.');
    rmSync(join(r.w.copilotHome, 'session-state', id, 'inuse.' + process.pid + '.lock'));
    assert.throws(change, /No installed plugin carries Events/);
});

test('a newer peer leads two owners; a disabled full installation does not suppress them', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.beta, 'release.json'), { extension: 'events', host: 'copilot', version: '1.10.0' });
    const rows = [...r.rows, { ...r.beta, enabled: false, name: 'mcp-events' }];
    const session = newSession(), a = r.launch(r.alpha, session, { rows }), b = r.launch(r.beta, session, { rows });
    assert.deepEqual((await a.joined).tools, []); await toolsOn(b, ['alpha', 'beta']);
});

test('split views preserve exclusivity in either startup order and a live holder cannot be displaced', async () => {
    const { allocate, inventory } = await import('../src/bundle.ts');
    const { createClaimStore } = await import('../../core/src/bundle/index.ts');
    const home = temp(), a = copy(home, 'alpha'), b = copy(home, 'beta');
    for (const partial of [0, 1]) for (const first of [0, 1]) {
        const id = newSession(), owners = [a, b], held: string[] = [];
        for (const i of [first, 1 - first]) {
            const self = owners[i]!;
            const members = inventory(i === partial ? [self] : owners, home);
            const store = createClaimStore({ directory: join(home, 'claims'), hostPid: process.pid, holder: self.name, session: id });
            const claimed = await allocate(members.find(m => m.owner === self.name)!, members, store);
            held.push(...claimed.map(m => m.owner));
            for (const member of claimed) assert.equal((await store.read('owner:' + member.owner))?.holder, self.name);
        }
        assert.deepEqual(held.sort(), ['alpha', 'beta']);
    }
});

for (const shared of [true, false]) test('services share a wake allowance with ' + (shared ? 'available' : 'unavailable') + ' shared claims', async () => {
    const { sessionBudget } = await import('../src/bundle-wake.ts');
    const home = temp(), sent: string[] = [];
    if (!shared) {
        const claims = join(home, 'events-claims');
        mkdirSync(claims);
        chmodSync(claims, 0o755);
    }
    const id = newSession();
    const make = () => sessionBudget(home, {
        sessionId: id, on: () => () => {}, send: async o => { sent.push(o.prompt); return newSession(); }
    }, { MCP_EVENTS_WAKES_PER_HOUR: '1' });
    const a = make(), b = make();
    assert.equal((await a.send('alpha', 'alpha event')).ok, true);
    assert.equal((await b.send('beta', 'beta event')).ok, false);
    assert.match(sent[1]!, /beta.*hourly/);
    assert.equal((await make().send('beta', 'beta event')).ok, false);
    assert.equal(sent.length, 2);
    await b.spoke();
    assert.equal((await a.send('beta', 'beta event')).ok, true);
});

test('declaring owners can each receive signed webhooks on their own forwarder', async () => {
    const { inventory, environmentFor } = await import('../src/bundle.ts');
    const home = temp(), a = copy(home, 'alpha'), b = copy(home, 'beta');
    const members = inventory([a, b], home);
    const env = { MCP_EVENTS_PUBLIC_URL: 'https://one.example', MCP_EVENTS_RECEIVER_PORT: '12345',
        BETA_EVENTS_PUBLIC_URL: 'https://two.example', BETA_EVENTS_RECEIVER_PORT: '23456',
        MCP_EVENTS_CONFIG: 'personal.json', MCP_EVENTS_ASK_BY_DEFAULT: '1' };
    const [one, two] = members.map(m => environmentFor(m, home, env));
    assert.equal(one!.MCP_EVENTS_PUBLIC_URL, env.MCP_EVENTS_PUBLIC_URL);
    assert.equal(two!.MCP_EVENTS_PUBLIC_URL, env.BETA_EVENTS_PUBLIC_URL);
    assert.equal(two!.MCP_EVENTS_RECEIVER_PORT, env.BETA_EVENTS_RECEIVER_PORT);
    assert.equal(two!.MCP_EVENTS_ASK_BY_DEFAULT, '1');
    assert.equal(two!.MCP_EVENTS_CONFIG, undefined);
    assert.notEqual(one!.MCP_EVENTS_STATE, two!.MCP_EVENTS_STATE);
});

test('each owner gets its own relay and plugin name even when both are in the process environment', async () => {
    const { inventory, environmentFor } = await import('../src/bundle.ts');
    const home = temp(), alpha = copy(home, 'alpha'), beta = copy(home, 'beta');
    write(file(beta, 'bundle.json'), { relays: ['https://beta.example'] });
    const inherited = { MCP_EVENTS_PLUGIN_RELAY_URL: 'https://inherited.example', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited' };
    const settings = inventory([alpha, beta], home).map(owner => {
        const env = environmentFor(owner, home, inherited);
        return [owner.owner, env.MCP_EVENTS_PLUGIN_RELAY_URL, env.MCP_EVENTS_PLUGIN_RELAY_FOR];
    });
    assert.deepEqual(settings, [['alpha', undefined, undefined], ['beta', 'https://beta.example', 'beta']]);
});

const relayProject = join(ROOT, '../claude-code/mod/relay');
test('a combined copy receives a webhook through the declaring plugin’s relay', {
    skip: !existsSync(join(relayProject, 'node_modules/wrangler')) && 'requires the local Workers relay dependencies'
}, async t => {
    const r = rig({ MCP_EVENTS_PLUGIN_RELAY_URL: 'http://127.0.0.1:1', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited' });
    // The Workers harness keeps state beside its source. Give this test its own relay folder.
    const relayDir = join(r.w.dir, 'relay');
    for (const part of ['package.json', 'wrangler.jsonc', 'src', 'test/harness.ts']) {
        cpSync(join(relayProject, part), join(relayDir, part), { recursive: true });
    }
    symlinkSync(realpathSync(join(relayProject, 'node_modules')), join(relayDir, 'node_modules'), 'junction');
    const { startRelay } = await import(pathToFileURL(join(relayDir, 'test/harness.ts')).href);
    const cwd = process.cwd();
    process.chdir(relayDir);
    const relay = await startRelay({ OPEN_RELAY: '1' }).finally(() => process.chdir(cwd));
    t.after(async () => { try { await r.stop(); } finally { await relay.stop(); } });

    write(file(r.beta, 'bundle.json'), { relays: [relay.origin] });
    const config = join(r.beta.rootPath!, '.mcp.json');
    const declaration = read(config);
    const fixture = declaration.mcpServers['beta-server'].env;
    fixture.FIXTURE_ALLOW_HTTP = '1';
    fixture.FIXTURE_TICKET_DELIVERY = 'webhook,push,poll';
    write(config, declaration);
    const leader = r.launch(r.alpha, newSession(), { answer: 'yes' });
    await toolsOn(leader, ['alpha', 'beta']);
    const watch = (server: string, event: string) => leader.call('alpha_events_watch_event', { server, event });
    const missing = await watch('alpha-server', 'deploy.finished');
    assert.equal(missing.isError, true, missing.text);
    assert.match(missing.text, /none is set up/);
    const push = await watch('beta-server', 'ticket.created');
    assert.equal(push.isError, false, push.text);
    assert.match(push.text, /by push/);
    const webhook = await watch('beta-server', 'deploy.finished');
    assert.equal(webhook.isError, false, webhook.text);
    assert.match(webhook.text, /through the relay the beta plugin set up/);
    assert.match(webhook.text, /Whoever runs that relay for beta can read/);

    writeFileSync(join(r.beta.rootPath!, 'upstream.jsonl'), JSON.stringify({ eventId: 'deploy-1', name: 'deploy.finished',
        timestamp: new Date().toISOString(), data: { service: 'api', status: 'finished' } }) + '\n', { flag: 'a' });
    await waitFor(() => leader.sent.some(wake => wake.options.prompt.includes('deploy.finished')), 10000, 'beta webhook wake');
    const received = await leader.call('alpha_events_get_event', { plugin: 'beta', id: 'e1' });
    assert.equal(received.isError, false, received.text);
    assert.match(received.text, /"status": "finished"/);
});

test('long and punctuated plugin names have distinct bounded tool namespaces', async () => {
    const { toolPrefix } = await import('../src/words.ts');
    const names = ['x'.repeat(80), 'x'.repeat(81), 'weather.maps', 'weather-maps', 'weather_maps'];
    assert.equal(new Set(names.map(toolPrefix)).size, names.length);
    for (const name of names) assert.match(toolPrefix(name) + 'list_event_types', /^[a-z0-9_-]{1,64}$/);
});

test('different source metadata for the same session owner cannot grant a second claim', async () => {
    const { allocate, inventory } = await import('../src/bundle.ts');
    const { createClaimStore } = await import('../../core/src/bundle/index.ts');
    const home = temp(), installation = copy(home, 'alpha'), id = newSession();
    const [first] = inventory([installation], home);
    const [second] = inventory([{ ...installation, marketplace: '' }], home);
    const store = (name: string) => createClaimStore({ directory: join(home, 'claims'), session: id, hostPid: process.pid, holder: name });
    assert.notEqual(first!.key, second!.key);
    assert.equal((await allocate(first!, [first!], store('first'))).length, 1);
    assert.deepEqual(await allocate(second!, [second!], store('second')), []);
});

test('a readable inventory directory becomes private before the copy serves its plugin', { skip: process.platform === 'win32' }, async t => {
    const r = rig(); t.after(r.stop);
    const start = join(r.w.copilotHome, 'events-start');
    mkdirSync(start); chmodSync(start, 0o755);
    const locks = join(r.w.copilotHome, 'events-locks');
    mkdirSync(locks); chmodSync(locks, 0o755);
    const child = r.launch(r.alpha, newSession(), { rows: [r.alpha] });
    await toolsOn(child, ['alpha']);
    assert.equal(statSync(start).mode & 0o777, 0o700);
    assert.equal(statSync(locks).mode & 0o777, 0o700);
    assert.match((await child.call('alpha_events_list_event_types')).text, /alpha-server/);
});

test('an unsafe inventory directory leaves tools off and gives the reason in the timeline and settings', { skip: process.platform === 'win32' }, async t => {
    const r = rig(); t.after(r.stop);
    const start = join(r.w.copilotHome, 'events-start');
    mkdirSync(start); chmodSync(start, 0o775);
    const child = r.launch(r.alpha, newSession(), { rows: [r.alpha] });
    await quiet(child); await quiet(child.inspector);
    const reason = 'Events cannot use events-start because another user can write to it, so inspect its permissions in your Copilot home.';
    assert.deepEqual([...child.notices, ...child.inspector.notices], [reason]);
    assert.equal((child.stderr + child.inspector.stderr).split(reason).length - 1, 1);
    assert.equal(statSync(start).mode & 0o777, 0o775);
    const result = spawnSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'on'], { env: r.cliEnv, encoding: 'utf8' });
    assert.match(result.stdout + result.stderr, /Events cannot use events-start because another user can write to it/);
});

test('the inventory explains malformed plugin rows and unreadable copy metadata', async t => {
    const r = rig(); t.after(r.stop);
    for (const [rows, pattern] of [
        [[], /enabled installation in plugins\.list.*copilot plugin list/],
        [[{ name: 'alpha' }], /plugins\.list.*copilot plugin list/],
        [[r.alpha], /release\.json.*installed plugin/],
    ] as const) {
        if (rows[0] === r.alpha) writeFileSync(file(r.alpha, 'release.json'), 'private parser input');
        const child = r.launch(r.alpha, newSession(), { rows: [...rows] as InstalledPlugin[] });
        await quiet(child); await quiet(child.inspector);
        const notices = [...child.notices, ...child.inspector.notices];
        assert.equal(notices.length, 1);
        assert.match(notices[0]!, pattern);
        assert.doesNotMatch(notices[0]!, /private parser input/);
    }
});

test('a running copy explains a lost inventory in the Events catalog', async t => {
    const r = rig(); t.after(r.stop);
    const child = r.launch(r.alpha, newSession(), { rows: [r.alpha] });
    await toolsOn(child, ['alpha']);
    assert.match((await child.call('alpha_events_list_event_types')).text, /alpha-server/);
    writeFileSync(child.listing, '{');
    const result = await child.call('alpha_events_list_event_types');
    const data = JSON.parse(result.text.slice(result.text.indexOf('\n') + 1));
    assert.deepEqual(data.servers, []);
    assert.match(data.unavailable[0].why, /plugins\.list.*copilot plugin list/);
});

test('the settings command reports an unreadable live mount and can still set an installed copy', async t => {
    const r = rig(); t.after(r.stop);
    const id = newSession();
    r.openTerminal(id);
    const mounts = join(r.w.copilotHome, 'events-mounts');
    mkdirSync(mounts, { mode: 0o700 });
    writeFileSync(join(mounts, process.pid + '-' + id + '-' + '0'.repeat(64)), 'private mount contents');
    const result = spawnSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'off'], { env: r.cliEnv, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Events for alpha is off/);
    assert.equal(result.stderr.trim(), 'Copilot could not confirm a live mount record in events-mounts, so open the mounted plugin in Copilot to check it.');
});

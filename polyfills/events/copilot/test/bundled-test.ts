import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
// @ts-expect-error JavaScript fixture also runs directly with Node.
import { adapter, plugin, read, write } from './bundle-fixture.mjs';
import { Extension, newSession, temp, waitFor, world } from './harness.ts';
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

function rig() {
    const w = world(), alpha = copy(w.dir, 'alpha'), beta = copy(w.dir, 'beta');
    const bare = plugin(w.dir, 'bare', { bundle: false });
    const rows = [alpha, beta, bare];
    const configured = rows.map(p => ({ name: p.name + '-server', source: 'plugin', sourcePlugin: p.name, sourcePluginVersion: p.version, enabled: true }));
    const children: Extension[] = [];
    const launch = (p: InstalledPlugin, session: string, options: { rows?: InstalledPlugin[]; interactive?: boolean; answer?: string; off?: boolean; failures?: number[]; noUid?: boolean } = {}) => {
        const listing = join(w.dir, newSession());
        write(listing, options.rows ?? rows);
        if (options.interactive) {
            const lock = join(w.copilotHome, 'session-state', session, 'inuse.' + process.pid + '.lock');
            mkdirSync(join(lock, '..'), { recursive: true });
            writeFileSync(lock, String(process.pid));
            write(join(w.copilotHome, 'open-sessions-state.json'), { [session]: { schemaVersion: 1, openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } });
        }
        const env = w.env(session, {
            FAKE_INVENTORY_FAILURES: JSON.stringify(options.failures ?? []), FAKE_NO_POSIX_UID: options.noUid ? '1' : undefined,
            COPILOT_PLUGIN_ROOT: p.rootPath, FAKE_COPILOT_PLUGINS: listing, FAKE_UI: options.answer, FAKE_PROMPT_MODE: options.interactive ? '' : '1',
            MCP_EVENTS_WAKE_GAP_S: '0', MCP_EVENTS_CONFIG: join(w.copilotHome, 'mcp-config.json'), MCP_EVENTS_OFF: options.off ? '1' : undefined,
            FAKE_COPILOT_CONFIGURED: JSON.stringify([...configured, { name: 'tickets', enabled: true, source: 'user' }])
        });
        const child = new Extension(env, w.cwd, entry(p));
        const inspector = new Extension(env, w.cwd, join(p.rootPath!, 'extensions', p.name + '-events-inventory', 'extension.mjs'));
        children.push(child, inspector);
        return Object.assign(child, { inspector, owner: p.name });
    };
    const stop = async () => { for (const child of children.splice(0)) await child.stop(); };
    return { w, alpha, beta, bare, rows, launch, stop };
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
    await toolsOn(leader, ['alpha', 'beta']); await quiet(follower);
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
    assert.match(leader.asked.at(-1)!.message, /beta/);
    const upstream = join(r.beta.rootPath!, 'upstream.jsonl');
    const emit = (id: number) => writeFileSync(upstream, JSON.stringify({ eventId: 'item-' + id, name: 'ticket.created',
        timestamp: new Date().toISOString(), data: { ticketId: 'T-' + id } }) + '\n', { flag: 'a' });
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

for (const answer of ['yes', 'no', 'cancel']) test('a native ' + answer + ' is remembered per owner, can be reset, and an unattended session records nothing', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.alpha, 'bundle.json'), { ask: true });
    const launch = (interactive: boolean, mode = answer) => r.launch(r.alpha, newSession(), { rows: [r.alpha], interactive, answer: mode });
    const unattended = launch(false); await quiet(unattended); await quiet(unattended.inspector); assert.equal(unattended.inspector.asked.length, 0);
    const first = launch(true);
    await quiet(first.inspector);
    assert.equal(first.inspector.reload, answer === 'yes');
    assert.deepEqual(first.inspector.asked.map(a => a.options), [['Not now', 'Turn on']]);
    assert.match(first.inspector.asked[0]!.message, /alpha/);
    await r.stop();
    const again = launch(false);
    if (answer === 'yes') await toolsOn(again, ['alpha']); else await quiet(again);
    assert.equal(again.asked.length, 0);
    await r.stop();
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'reset'], { env: r.w.env(newSession()) });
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
        for (const [i, c] of children.entries()) if (i !== win) await quiet(c);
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
    await quiet(duplicate);
    if (!noUid) {
        const directory = join(r.w.copilotHome, 'events-claims');
        chmodSync(directory, 0o700);
        await quiet(r.launch(r.alpha, id));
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
    assert.match(first.inspector.notices.join(' '), /choice.mjs alpha/);
    const second = launch();
    await quiet(second.inspector);
    assert.equal(second.inspector.asked.length + second.inspector.notices.length, 0);
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'on'], { env: r.w.env(newSession()) });
    const enabled = launch(); await toolsOn(enabled, ['alpha']);
    await r.stop();
    execFileSync(process.execPath, [file(r.alpha, 'choice.mjs'), 'alpha', 'marketplace:local', 'off'], { env: r.w.env(newSession()) });
    const disabled = launch(); await quiet(disabled); await quiet(disabled.inspector); assert.deepEqual(disabled.inspector.asked, []);
});

test('a newer peer leads two owners; a disabled full installation does not suppress them', async t => {
    const r = rig(); t.after(async () => { await r.stop(); rmSync(r.w.dir, { recursive: true, force: true }); });
    write(file(r.beta, 'release.json'), { extension: 'events', host: 'copilot', version: '1.10.0' });
    const rows = [...r.rows, { ...r.beta, enabled: false, name: 'mcp-events' }];
    const session = newSession(), a = r.launch(r.alpha, session, { rows }), b = r.launch(r.beta, session, { rows });
    await quiet(a); await toolsOn(b, ['alpha', 'beta']);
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

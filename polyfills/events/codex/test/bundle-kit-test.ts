import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { build } from 'esbuild';
import { elect } from '../../core/src/bundle/election.ts';
import { createBundleKit, defineFamily } from '../src/bundle-kit/index.ts';
import { cachedServerNames, localPluginRows, refusal } from '../src/bundle-kit/inventory.ts';
import { readStdioRows } from '../src/bundle-kit/account.ts';
import { eventsBundle, eventsFamily } from '../src/events-family.ts';
import { cleanup, FAKE_CODEX, newThread, ROOT, temp, world } from './harness.ts';

afterEach(cleanup);

const filesFamily = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    offAliases: ['MCP_FILES_DISABLED'], marker: 'mcp-files-codex', askDefault: true,
    names: { choices: 'files/bundled', claims: 'files/claims' }
});
// Each kit says a given reason on stderr once, so a test of that line takes a kit of its own.
const filesKit = () => createBundleKit(filesFamily, {
    findCodex: () => ({ command: process.execPath, args: [FAKE_CODEX] }),
    launcherEnv: ['MCP_FILES_CODEX_BIN'], directChoiceVersion: '2.0.0'
});
const files = filesKit();
type Declaration = { command: string; args: string[]; cwd: string; env?: Record<string, string> };

function installation(names = ['alpha']) {
    const w = world();
    const home = realpathSync(w.codexHome);
    const inventory = join(home, 'inventory');
    const env = w.env({ FAKE_CODEX_INVENTORY: inventory });
    const plugins = names.map(name => ({ name, marketplaceName: 'local', version: '1.0', installed: true, enabled: true }));
    const roots = new Map<string, string>();
    const declarations = new Map<string, Record<string, Declaration>>();
    for (const plugin of plugins) {
        const { name } = plugin;
        const root = join(home, 'plugins/cache/local', name, plugin.version);
        roots.set(name, root);
        mkdirSync(join(root, '.codex-plugin'), { recursive: true });
        writeFileSync(join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name }));
        const servers: Record<string, Declaration> = { [name]: { command: 'node', args: ['./native.js'], cwd: '.' } };
        declarations.set(name, servers);
        for (const family of [eventsFamily, filesFamily]) {
            const dir = join(root, 'lib', family.key);
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, 'helper.js'), '');
            writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: family.marker, version: '1.0.0' }));
            servers[name + '-' + family.key] = { command: 'node', args: ['./lib/' + family.key + '/helper.js', '--bundled'], cwd: '.' };
        }
    }
    function list(full?: string) {
        const rows = [];
        for (const [name, servers] of declarations) {
            const root = roots.get(name)!;
            writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: servers }));
            for (const [key, declared] of Object.entries(servers)) {
                rows.push({ name: key, enabled: true, auth_status: 'unsupported',
                    transport: { type: 'stdio', ...declared, cwd: root, env_vars: [] } });
            }
        }
        writeFileSync(inventory + '.plugin', JSON.stringify({ installed: full ? [...plugins, { ...plugins[0], name: full }] : plugins }));
        writeFileSync(inventory + '.mcp', JSON.stringify(rows));
    }
    const entry = (key: string, name = names[0]!) => join(roots.get(name)!, 'lib', key, 'helper.js');
    function settings(name: string, value: object) {
        writeFileSync(join(dirname(entry('files', name)), 'bundle.json'), JSON.stringify(value));
    }
    function marker(name: string, version: string, pkg = filesFamily.marker) {
        writeFileSync(join(dirname(entry('files', name)), 'package.json'), JSON.stringify({ name: pkg, version }));
    }
    // A plugin in the cache that the inventory does not list, with the MCP servers it declares.
    function cached(marketplace: string, plugin: string, servers: object = {}) {
        const root = join(home, 'plugins/cache', marketplace, plugin, '1.0');
        mkdirSync(join(root, '.codex-plugin'), { recursive: true });
        writeFileSync(join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name: plugin }));
        writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: servers }));
    }
    // Codex cannot load these marketplaces. Each has an installed plugin in the cache, as a deleted local marketplace leaves one.
    function broken(marketplaces: string[], plugin = 'other') {
        for (const name of marketplaces) if (name !== '*') cached(name, plugin);
        writeFileSync(inventory + '.broken', JSON.stringify(marketplaces));
    }
    function calls(): string[] {
        const lines = existsSync(inventory + '.calls') ? readFileSync(inventory + '.calls', 'utf8').split('\n').filter(Boolean) : [];
        writeFileSync(inventory + '.calls', '');
        return lines;
    }
    list();
    return { home, env, entry, settings, marker, list, declarations, cached, broken, calls };
}

test('a cold account catalog never participates in a local election', () => {
    const x = installation(['alpha', 'beta']);
    writeFileSync(x.env.FAKE_CODEX_MODE!, 'cataloghang');
    x.calls();
    const start = performance.now();
    const plan = eventsBundle.bundlePlan(x.entry('events'), x.home, x.env);
    assert.deepEqual(plan?.members.map(m => m.name), ['alpha', 'beta']);
    assert.ok(performance.now() - start < 5000);
    assert.deepEqual(x.calls(), ['plugin marketplace list --json', 'plugin list --json --marketplace local']);
});

test('malformed local listings cannot authorize a sibling row', () => {
    const x = installation();
    const row = { name: 'alpha', marketplaceName: 'local', installed: true, enabled: true };
    const list = (installed: unknown[]) => localPluginRows({ value: { marketplaces: [{ name: 'local' }] } },
        () => ({ value: { installed } }), x.home);
    assert.equal(list([row, null])?.installed, undefined);
    assert.equal(list([row, { ...row, installed: 'yes' }])?.installed, undefined);
    assert.deepEqual(list([row, { ...row, marketplaceName: 'other' }])?.installed, [row]);
});

test('each family finds only its installed helper and stands down for its own full plugin', () => {
    const x = installation();
    const entry = x.entry('files');
    assert.ok(files.requiresBundle(entry));
    assert.equal(files.bundlePlan(x.entry('events'), x.home, x.env), undefined);
    assert.equal(eventsBundle.bundlePlan(entry, x.home, x.env), undefined);
    x.list('mcp-events');
    const plan = files.bundlePlan(entry, x.home, x.env);
    assert.equal(plan?.owner.id, 'alpha@local');
    assert.equal(plan.pending, true);
    assert.equal(eventsBundle.bundlePlan(x.entry('events'), x.home, x.env), undefined);
    x.list('mcp-files');
    assert.equal(files.bundlePlan(entry, x.home, x.env), undefined);
    assert.equal(eventsBundle.bundlePlan(x.entry('events'), x.home, x.env)?.owner.id, 'alpha@local');
});

test('both families skip flagged copies under any key and verify flagless copies by owner key and marker', () => {
    const x = installation();
    const servers = x.declarations.get('alpha')!;
    servers.unrelated = servers['alpha-files']!;
    servers['alpha-native'] = { command: 'node', args: ['./lib/files/helper.js'], cwd: '.' };
    x.list();
    const names = (kit: typeof files, key: string) => {
        const owner = kit.bundlePlan(x.entry(key), x.home, x.env)!.owner;
        return Object.keys(kit.pluginServers(x.home, x.env, {}, owner)).sort();
    };
    for (const flagless of [false, true]) {
        if (flagless) {
            for (const key of ['events', 'files']) {
                const copy = servers['alpha-' + key]!;
                servers['alpha-' + key] = { ...copy, args: [copy.args[0]!] };
            }
            x.list();
        }
        assert.deepEqual(names(files, 'files'), ['alpha', 'alpha-native']);
        assert.deepEqual(names(eventsBundle, 'events'), ['alpha', 'alpha-native']);
    }
    x.marker('alpha', '1.0.0', eventsFamily.marker);
    assert.equal(files.bundlePlan(x.entry('files'), x.home, x.env), undefined);
});

test('direct commands, global off aliases and saved answers are independent for each family', () => {
    const x = installation();
    const fileEntry = x.entry('files'), eventEntry = x.entry('events');
    const plan = (kit: typeof files, entry: string, extra = {}) => kit.bundlePlan(entry, x.home, { ...x.env, ...extra });
    for (const off of [filesFamily.off, ...filesFamily.offAliases!]) {
        assert.equal(plan(files, fileEntry, { [off]: '1' }), undefined);
        assert.ok(plan(eventsBundle, eventEntry, { [off]: '1' })?.members.length);
        assert.throws(() => files.handleChoiceCommand(fileEntry, x.home, { ...x.env, [off]: '1' }, ['--choice', 'on']), { message: `Files is disabled by ${off}=1. Unset it, then run ${files.choiceCommand(fileEntry, 'on')}.` });
    }
    assert.ok(plan(files, fileEntry, { MCP_EVENTS_OFF: '1' })?.pending);
    const command = (kit: typeof files, entry: string, value: string) => kit.handleChoiceCommand(entry, x.home, x.env, ['--choice', value]);
    command(eventsBundle, eventEntry, 'off');
    assert.equal(plan(eventsBundle, eventEntry)?.members.length, 0);
    assert.ok(plan(files, fileEntry)?.pending);
    assert.equal(command(files, fileEntry, 'on'), `Files is on for alpha in new Codex sessions. To turn it off, run ${files.choiceCommand(fileEntry, 'off')}.`);
    assert.equal(plan(eventsBundle, eventEntry)?.members.length, 0);
    assert.equal(plan(files, fileEntry)?.pending, undefined);
    command(eventsBundle, eventEntry, 'on');
    command(files, fileEntry, 'off');
    assert.equal(plan(files, fileEntry)?.members.length, 0);
    assert.equal(plan(eventsBundle, eventEntry)?.members.length, 1);
    command(files, fileEntry, 'reset');
    assert.ok(plan(files, fileEntry)?.pending);
    assert.equal(readFileSync(join(x.home, 'bundled-events/alpha@local/choice'), 'utf8'), 'on\n');
});

test('the family question waits for a person, saves either answer and gives the installed settings command', async () => {
    const x = installation();
    const file = files.choiceFile(x.home, 'alpha@local');
    for (const decision of ['on', 'no']) {
        files.resetChoice(file);
        const permission = files.pendingChoice(file, 'alpha', x.entry('files'), 'Alpha can share files.');
        const prompts: string[] = [];
        const ask = async (text: string) => { prompts.push(text); return { action: 'accept', content: { decision } }; };
        const meta = (turn_trigger: string) => ({ 'x-codex-turn-metadata': { turn_trigger } });
        assert.match((await permission(meta('exec'), ask))!, /Files is off for alpha/);
        assert.equal(prompts.length, 0);
        assert.equal(files.choice(file), 'pending');
        const denied = await permission(meta('user'), ask);
        assert.equal(denied === undefined, decision === 'on');
        assert.equal(prompts.length, 1);
        assert.ok(prompts[0]!.startsWith('Turn on Files for alpha? Alpha can share files.'));
        assert.ok(prompts[0]!.includes(files.choiceCommand(x.entry('files'), 'off')));
        assert.equal(files.choice(file), decision === 'on' ? 'on' : 'off');
        assert.equal(await permission(meta('composer'), ask), denied);
        assert.equal(prompts.length, 1);
    }
});

test('each family elects independently by version and name and uses its direct settings version', () => {
    const names = ['zeta', 'alpha'];
    const x = installation(names);
    for (const name of names) x.settings(name, { ask: false });
    for (const [versions, commands] of [
        [['2.0.0+local', '2.0.0'], ['alpha', 'zeta']],
        [['2.0.0', '2.0.0-rc.1'], ['zeta']],
        [['1.10.0', '1.9.0'], []]
    ]) {
        const candidates = names.map((owner, i) => ({ owner, version: versions[i]!, combine: true, permitted: true }));
        for (const { owner, version } of candidates) x.marker(owner, version);
        const expected = elect(candidates).combined.map(c => c.owner);
        for (const owner of names) {
            const plan = files.bundlePlan(x.entry('files', owner), x.home, x.env)!;
            assert.deepEqual(plan.members.map(m => m.name), expected);
            assert.equal(plan.follower, owner !== expected[0]);
            assert.deepEqual(plan.members.filter(m => m.defaultEntry).map(m => m.name), commands);
            const events = eventsBundle.bundlePlan(x.entry('events', owner), x.home, x.env)!;
            assert.deepEqual(events.members.map(m => m.name), ['alpha', 'zeta']);
        }
    }
});

test('peer off switches, separate settings and launcher overrides keep a peer out of combined service', () => {
    const x = installation(['alpha', 'beta']);
    const launcher = x.declarations.get('beta')!['beta-files']!;
    x.settings('alpha', { ask: false });
    x.settings('beta', { ask: false });
    const members = () => files.bundlePlan(x.entry('files'), x.home, x.env)!.members.map(p => p.name);
    for (const key of ['MCP_FILES_DISABLED', 'MCP_FILES_OFF', 'MCP_FILES_CODEX_BIN', 'CODEX_HOME', 'HOME', 'PATH']) {
        launcher.env = { [key]: '1' };
        x.list();
        assert.deepEqual(members(), ['alpha'], key);
    }
    launcher.env = { MCP_EVENTS_OFF: '1', MCP_EVENTS_CODEX_BIN: 'different' };
    x.list();
    assert.deepEqual(members(), ['alpha', 'beta']);
    x.settings('beta', { combine: false, ask: false });
    assert.deepEqual(members(), ['alpha']);
    assert.deepEqual(files.bundlePlan(x.entry('files', 'beta'), x.home, x.env)?.members.map(p => p.name), ['beta']);
});

// Runs fn and returns what it wrote to stderr.
function stderrOf(fn: () => void): string[] {
    const write = process.stderr.write;
    const lines: string[] = [];
    process.stderr.write = ((chunk: string | Uint8Array) => { lines.push(String(chunk)); return true; }) as typeof process.stderr.write;
    try { fn(); } finally { process.stderr.write = write; }
    return lines;
}

test('a marketplace Codex cannot load leaves the copies from the other marketplaces in service', () => {
    const x = installation(['alpha', 'beta']);
    for (const name of ['alpha', 'beta']) x.settings(name, { ask: false });
    const entry = x.entry('files');
    const members = () => files.bundlePlan(entry, x.home, x.env)?.members.map(m => m.id);
    const served = (owner?: Parameters<typeof files.pluginServers>[3]) => Object.keys(files.pluginServers(x.home, x.env, {}, owner)).sort();
    x.calls();
    assert.deepEqual(members(), ['alpha@local', 'beta@local']);
    assert.deepEqual(served(), ['alpha', 'beta']);
    assert.deepEqual([...new Set(x.calls().filter(c => c.startsWith('plugin')))], ['plugin marketplace list --json', 'plugin list --json --marketplace local']);

    x.broken(['gone']);
    assert.deepEqual(stderrOf(() => assert.deepEqual(members(), ['alpha@local', 'beta@local'])), []);
    assert.deepEqual([...new Set(x.calls().filter(c => c.startsWith('plugin')))],
        ['plugin marketplace list --json', 'plugin list --json --marketplace gone', 'plugin list --json --marketplace local']);
    const plan = files.bundlePlan(entry, x.home, x.env)!;
    assert.equal(plan.owner.id, 'alpha@local');
    assert.deepEqual(served(plan.owner), ['alpha']);
    assert.deepEqual(served(), ['alpha', 'beta']);
    assert.equal(eventsBundle.bundlePlan(x.entry('events', 'beta'), x.home, x.env)?.owner.id, 'beta@local');
    assert.match(files.handleChoiceCommand(entry, x.home, x.env, ['--choice', 'off'])!, /^Files is off for alpha in new Codex sessions\./);
    assert.deepEqual(members(), []);
});

test('a copy stays off and says why when Codex gives no plugins for its marketplace or one that may hold the full plugin', () => {
    const x = installation();
    x.settings('alpha', { ask: false });
    const entry = x.entry('files');
    const off = (why: string) => [`Files: Codex ${why}, so this copy stays off. Run codex plugin list to see why.\n`];
    const refused = (why: string) => ({ message: `Codex could not verify this copy, because it ${why}. Run codex plugin list to see why.` });
    const none = (names: string) => 'cannot list its plugins and lists none for ' + names;
    const turnOn = () => files.handleChoiceCommand(entry, x.home, x.env, ['--choice', 'on']);
    const plan = () => files.bundlePlan(entry, x.home, x.env);
    assert.equal(plan()?.owner.id, 'alpha@local');

    x.broken(['local']);
    assert.deepEqual(stderrOf(() => assert.equal(plan(), undefined)), off(none('local')));
    assert.deepEqual(stderrOf(() => assert.equal(plan(), undefined)), []);
    assert.deepEqual(stderrOf(() => assert.throws(turnOn, refused(none('local')))), []);

    // A folder the full plugin left behind, with no installed copy in it, decides nothing.
    x.broken(['gone']);
    mkdirSync(join(x.home, 'plugins/cache/gone/mcp-files/1.0'), { recursive: true });
    mkdirSync(join(x.home, 'plugins/cache/Stale/mcp-files'), { recursive: true });
    assert.equal(plan()?.owner.id, 'alpha@local');

    // The full Files plugin came from a marketplace Codex cannot list now, so it may still be on.
    x.broken(['gone'], 'mcp-files');
    assert.equal(plan(), undefined);
    assert.throws(turnOn, refused(none('gone')));
    assert.equal(eventsBundle.bundlePlan(x.entry('events'), x.home, x.env)?.owner.id, 'alpha@local');

    // So may one in a cache folder that Codex lists nothing for, as when the folder is spelled in another letter case.
    x.broken(['missing'], 'other');
    x.cached('Stale', 'mcp-files');
    assert.equal(plan(), undefined);
    assert.throws(turnOn, refused(none('Stale, gone')));

    // A Codex with no --marketplace lists nothing by name.
    x.broken(['*']);
    assert.equal(plan(), undefined);
    assert.throws(turnOn, refused(none('Stale, gone, local')));

    // A listing that is not a refusal is not retried by name.
    x.broken([]);
    writeFileSync(join(x.home, 'inventory.plugin'), 'not json');
    x.calls();
    assert.deepEqual(stderrOf(() => assert.equal(plan(), undefined)), []);
    assert.deepEqual([...new Set(x.calls())], ['plugin marketplace list --json']);
    assert.throws(turnOn, { message: /^Codex could not verify this copy\. Check CODEX_HOME/ });

    // After a refusal, one listing by name with no answer leaves nothing to stand in.
    x.broken(['gone']);
    assert.deepEqual(stderrOf(() => assert.equal(plan(), undefined)), off('cannot list its plugins'));
    assert.deepEqual([...new Set(x.calls())], ['plugin marketplace list --json', 'plugin list --json --marketplace Stale']);
    assert.throws(turnOn, refused('cannot list its plugins'));
});

test('only an exit with a failure status is a refusal, and too many marketplaces are not asked one by one', () => {
    assert.equal(refusal({ status: 1, signal: null }), true);
    for (const error of [{ status: 0, signal: null, code: 'ETIMEDOUT' }, { status: 0, signal: null, code: 'ENOBUFS' },
        { status: 1, signal: null, code: 'ENOBUFS' }, { status: null, signal: 'SIGKILL' }, { status: 0 }, new SyntaxError('x')]) {
        assert.equal(refusal(error), false);
    }
    const x = installation();
    x.settings('alpha', { ask: false });
    for (let i = 0; i < 64; i++) mkdirSync(join(x.home, 'plugins/cache', 'm' + i));
    x.broken(['gone']);
    x.calls();
    const unlisted = ['Files: Codex cannot list its plugins, so this copy stays off. Run codex plugin list to see why.\n'];
    const unverified = { message: 'Codex could not verify this copy, because it cannot list its plugins. Run codex plugin list to see why.' };
    assert.deepEqual(stderrOf(() => assert.equal(filesKit().bundlePlan(x.entry('files'), x.home, x.env), undefined)), unlisted);
    assert.deepEqual(x.calls(), ['plugin marketplace list --json']);
    assert.throws(() => files.handleChoiceCommand(x.entry('files'), x.home, x.env, ['--choice', 'on']), unverified);

    // So is a copy whose plugin the listings by name leave out, and one whose files are gone.
    const y = installation(['alpha', 'beta']);
    y.broken(['gone']);
    writeFileSync(join(y.home, 'inventory.plugin'), JSON.stringify({ installed: [
        { name: 'beta', marketplaceName: 'local', version: '1.0', installed: true, enabled: true }] }));
    assert.deepEqual(stderrOf(() => assert.equal(filesKit().bundlePlan(y.entry('files'), y.home, y.env), undefined)), unlisted);
    assert.throws(() => files.handleChoiceCommand(y.entry('files'), y.home, y.env, ['--choice', 'on']), unverified);
    assert.equal(files.bundlePlan(y.entry('files', 'beta'), y.home, y.env)?.owner.id, 'beta@local');
    assert.equal(files.bundlePlan(join(y.home, 'plugins/cache/local/removed/1.0/lib/files/helper.js'), y.home, y.env), undefined);
});

test('after a refusal a copy serves no HTTP server that an unlisted plugin also declares, and combines with no peer in such a folder', () => {
    const x = installation(['alpha', 'beta']);
    for (const name of ['alpha', 'beta']) x.settings(name, { ask: false });
    const entry = x.entry('files');
    const url = 'https://tickets.example/mcp';
    (x.declarations.get('alpha') as Record<string, object>).remote = { url };
    x.list();
    const inventory = join(x.home, 'inventory.mcp');
    const stdio = JSON.parse(readFileSync(inventory, 'utf8')).filter((row: { name: string }) => row.name !== 'remote');
    writeFileSync(inventory, JSON.stringify([...stdio, { name: 'remote', enabled: true, auth_status: 'unsupported', transport: {
        type: 'streamable_http', url, bearer_token_env_var: null, http_headers: null, env_http_headers: null, http_headers_helper: null } }]));
    const served = () => {
        const plan = files.bundlePlan(entry, x.home, x.env)!;
        return Object.keys(files.pluginServers(x.home, x.env, {}, plan.owner, plan.rows)).sort();
    };
    assert.deepEqual(served(), ['alpha', 'remote']);

    x.broken(['gone']);
    x.calls();
    assert.deepEqual(served(), ['alpha', 'remote']);
    // The scan made for the plan also answers for its MCP rows.
    assert.equal(x.calls().filter(call => call === 'plugin marketplace list --json').length, 1);
    x.cached('gone', 'other', { remote: { url } });
    assert.deepEqual(served(), ['alpha']);
    x.cached('gone', 'other', { another: { url } });
    assert.deepEqual(served(), ['alpha', 'remote']);
    // A copy that cannot be read may declare it.
    writeFileSync(join(x.home, 'plugins/cache/gone/other/1.0/.mcp.json'), 'not json');
    assert.deepEqual(served(), ['alpha']);
    x.cached('gone', 'other');
    // Codex also loads a plugin by a Claude manifest, and the default file beside a manifest that names another.
    const claude = join(x.home, 'plugins/cache/gone/claude-kit/1.0');
    mkdirSync(join(claude, '.claude-plugin'), { recursive: true });
    writeFileSync(join(claude, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'claude-kit', mcpServers: { remote: { url } } }));
    assert.deepEqual(served(), ['alpha']);
    writeFileSync(join(claude, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'claude-kit', mcpServers: '/elsewhere/servers.json' }));
    assert.deepEqual(served(), ['alpha', 'remote']);
    writeFileSync(join(claude, '.mcp.json'), JSON.stringify({ mcpServers: { remote: { url } } }));
    assert.deepEqual(served(), ['alpha']);
    // The key that wraps the servers is not a server name.
    writeFileSync(join(claude, '.mcp.json'), JSON.stringify({ mcpServers: { inner: {} } }));
    assert.deepEqual([...cachedServerNames(x.home, ['gone'])!], ['inner']);
    writeFileSync(join(claude, '.mcp.json'), JSON.stringify({ flat: {} }));
    assert.deepEqual([...cachedServerNames(x.home, ['gone'])!], ['flat']);
    assert.deepEqual(served(), ['alpha', 'remote']);

    // beta's installed folder is a link into the marketplace Codex cannot list.
    const members = (name: string) => files.bundlePlan(x.entry('files', name), x.home, x.env)?.members.map(m => m.id);
    assert.deepEqual(members('alpha'), ['alpha@local', 'beta@local']);
    const linked = join(x.home, 'plugins/cache/local/beta/1.0'), real = join(x.home, 'plugins/cache/gone/beta/1.0');
    mkdirSync(dirname(real), { recursive: true });
    renameSync(linked, real);
    try { symlinkSync(real, linked, 'dir'); } catch {
        // A Windows account without the right to create links.
        return;
    }
    assert.deepEqual(members('alpha'), ['alpha@local']);
    assert.equal(members('beta'), undefined);
    x.broken([]);
    assert.deepEqual(members('alpha'), ['alpha@local', 'beta@local']);

    // A copy started through a path in that marketplace's folder stays off, wherever its files are.
    x.broken(['gone']);
    const argv = process.argv[1];
    process.argv[1] = join(x.home, 'plugins/cache/gone/alias/1.0/lib/files/helper.js');
    try {
        assert.equal(files.bundlePlan(entry, x.home, x.env), undefined);
    } finally { process.argv[1] = argv; }
});

test('the same thread and owner acquire independent claims under each family directory', async () => {
    const x = installation();
    const thread = newThread(), id = 'alpha@local';
    const fc = new files.ServiceClaims(x.home, id);
    const ec = new eventsBundle.ServiceClaims(x.home, id);
    assert.deepEqual(await fc.acquire(thread, [id], false), new Set([id]));
    assert.deepEqual(await ec.acquire(thread, [id], false), new Set([id]));
    assert.equal(fc.root, join(x.home, 'files/claims'));
    assert.equal(ec.root, join(x.home, 'events-claims'));
    const other = new files.ServiceClaims(x.home, 'beta@local');
    assert.deepEqual(await other.acquire(thread, [id], false), new Set());
    assert.match(other.elsewhere(thread, id).text, /Use alpha-files\./);
    assert.match(ec.elsewhere(thread, id).text, /Use alpha-events\./);
});

test('nested family state paths reject a linked parent for choices and claims', () => {
    const home = realpathSync(temp());
    symlinkSync(temp(), join(home, 'files'), 'junction');
    const file = files.choiceFile(home, 'alpha@local');
    assert.equal(files.choice(file), 'off');
    assert.throws(() => files.setChoice(file, 'on'), /Files needs a real directory/);
    assert.throws(() => new files.ServiceClaims(home, 'alpha@local'), /Files needs a private claim directory/);
});

test('a sibling adapter bundles the kit with only relative source and Node built-ins', async () => {
    const root = realpathSync(temp());
    const entry = join(root, 'polyfills/files/codex/src/helper.ts');
    const events = join(root, 'polyfills/events');
    cpSync(join(ROOT, 'src/bundle-kit'), join(events, 'codex/src/bundle-kit'), { recursive: true });
    cpSync(join(ROOT, '../core/src/bundle'), join(events, 'core/src/bundle'), { recursive: true });
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, "export * from '../../../events/codex/src/bundle-kit/index.ts';\n");
    const result = await build({ absWorkingDir: root, entryPoints: [entry], bundle: true, platform: 'node', format: 'esm',
        write: false, metafile: true, plugins: [{ name: 'builtins-only', setup(build) {
            build.onResolve({ filter: /^[^./]/ }, ({ path }) => {
                if (!isBuiltin(path)) throw Error('Unexpected package import: ' + path);
                return undefined;
            });
        } }] });
    assert.ok(result.outputFiles[0]!.text.includes('createBundleKit'));
    assert.ok(Object.keys(result.metafile.inputs).every(path => path.startsWith('polyfills/')));
    assert.ok(Object.values(result.metafile.outputs).every(output => output.imports.every(i => isBuiltin(i.path))));
});

test('overlapping startup listings share only complete public rows in the same publisher and environment', t => {
    if (!process.getuid) return t.skip('no private POSIX startup directory');
    const home = realpathSync(temp());
    const folder = join(home, 'plugins/cache/local/alpha/1');
    mkdirSync(folder, { recursive: true });
    const script = join(folder, 'probe.mjs');
    const module = new URL('../src/bundle-kit/startup-inventory.ts', import.meta.url);
    writeFileSync(script, [
        "import { startupInventory, startupLauncher } from " + JSON.stringify(module.href),
        "import assert from 'node:assert/strict'",
        "import { writeFileSync } from 'node:fs'",
        "const env = { CODEX_HOME: process.env.CODEX_HOME }",
        "const bin = {command:process.execPath,args:[]}",
        "const row = {name:'alpha',marketplaceName:'local',version:'1',installed:true,enabled:true}",
        "let reads = 0",
        "const read = () => { reads++; return {refused:false,broken:[],empty:[],installed:[{...row,extra:'private'}]} }",
        "const run = (e=env) => startupInventory(env.CODEX_HOME,e,bin,read)",
        "run()",
        "assert.deepEqual(run().installed,[row])",
        "assert.equal(reads,1)",
        "run({...env, PROFILE:'other'})",
        "assert.equal(reads,2)",
        "writeFileSync(env.CODEX_HOME + '/config.toml','')",
        "run()",
        "assert.equal(reads,3)",
        "const probe = (declared = {command:'node'}) => startupLauncher(env.CODEX_HOME,env,bin,",
        "    {root:process.cwd(),name:'alpha-tasks',declared}, () => {reads++; return 'matched'})",
        "probe(); probe(); assert.equal(reads,4)",
        "probe({command:'different'}); assert.equal(reads,5)",
        "writeFileSync(env.CODEX_HOME + '/auth.json','{}'); probe(); assert.equal(reads,6)",
        "writeFileSync(env.CODEX_HOME + '/config.toml','changed'); probe(); assert.equal(reads,7)",
        "writeFileSync('.mcp.json','{}'); probe(); assert.equal(reads,8)",
        "writeFileSync('.git',''); probe(); probe(); assert.equal(reads,10)"
    ].join('\n'));
    const result = spawnSync(process.execPath, [script, '--bundled'], { cwd: folder, env: { ...process.env, CODEX_HOME: home }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
});

test('peer credentials require agreement on forwarding and ignore every other launcher and ambient value', () => {
    const plugin = (name: string, env_vars: string[], env: Record<string, string>) => ({
        name, id: name + '@local', root: '/' + name, servers: { [name + '-events']: { env_vars, env } }
    });
    const owner = plugin('a', ['COMMON', 'A_ONLY', 'OVERRIDE'], { OVERRIDE: 'private-a' });
    const peer = plugin('b', ['COMMON', 'B_ONLY', 'OVERRIDE'], { PRIVATE: 'private-b' });
    const env = { COMMON: 'shared', A_ONLY: 'owner', B_ONLY: 'ambient', OVERRIDE: 'private-a', OTHER: 'ambient' };
    const vars = eventsBundle.memberEnvironment(env, owner, peer);
    assert.deepEqual({ ...vars }, { COMMON: 'shared', PRIVATE: 'private-b' });
    assert.equal(Object.hasOwn(env, 'PRIVATE'), false);
    assert.deepEqual({ ...eventsBundle.memberEnvironment(env, owner, plugin('c', [], {})) }, {});
});

test('stdio lookups overlap in a bounded batch, preserve declaration order and discard misnamed replies', async () => {
    const root = temp(), cli = join(root, 'lookup.mjs'), log = join(root, 'order');
    writeFileSync(cli, `
        import { appendFileSync, readFileSync } from 'node:fs';
        import { setTimeout as wait } from 'node:timers/promises';
        const log = process.argv[2], name = process.argv.at(-2);
        appendFileSync(log, '+' + name + '\\n');
        // Either child can start first. Synchronize both sides of the overlap.
        if (name === 'b') for (let i = 0; i < 100 && !readFileSync(log, 'utf8').includes('+a'); i++) await wait(10);
        if (name === 'a') for (let i = 0; i < 100 && !readFileSync(log, 'utf8').includes('-b'); i++) await wait(10);
        appendFileSync(log, '-' + name + '\\n');
        console.log(JSON.stringify({ name: name === 'd' ? 'other' : name, transport: { type: 'stdio' } }));
    `);
    const rows = await readStdioRows(new Set(['a', 'b', 'c', 'd', 'e']), {}, { command: process.execPath, args: [cli, log] });
    assert.deepEqual(rows.map(row => (row as { name: string }).name), ['a', 'b', 'c', 'e']);
    const order = readFileSync(log, 'utf8').trim().split('\n');
    assert.ok(order.indexOf('-b') < order.indexOf('-a'));
    let active = 0, peak = 0;
    for (const line of order) {
        active += line.startsWith('+') ? 1 : -1;
        peak = Math.max(active, peak);
    }
    assert.ok(peak >= 2 && peak <= 3);
    assert.equal(active, 0);
});

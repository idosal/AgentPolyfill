import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { build } from 'esbuild';
import { elect } from '../../core/src/bundle/election.ts';
import { createBundleKit, defineFamily } from '../src/bundle-kit/index.ts';
import { eventsBundle, eventsFamily } from '../src/events-family.ts';
import { cleanup, FAKE_CODEX, newThread, ROOT, temp, world } from './harness.ts';

afterEach(cleanup);

const filesFamily = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    offAliases: ['MCP_FILES_DISABLED'], marker: 'mcp-files-codex', askDefault: true,
    names: { choices: 'files/bundled', claims: 'files/claims' }
});
const files = createBundleKit(filesFamily, {
    findCodex: () => ({ command: process.execPath, args: [FAKE_CODEX] }),
    launcherEnv: ['MCP_FILES_CODEX_BIN'], directChoiceVersion: '2.0.0'
});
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
    list();
    return { home, env, entry, settings, marker, list, declarations };
}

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

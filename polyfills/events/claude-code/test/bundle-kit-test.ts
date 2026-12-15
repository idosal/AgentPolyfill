import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { build, transform } from 'esbuild';
import { cards, events, installFixture } from './cards-fixture.ts';
import { consentHost } from './consent-host.ts';
import { MOD, ROOT, startPlugin, waitFor, world } from './harness.ts';

function scratch(t: TestContext) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'claude-family-kit-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

type Dispatch = (event: object) => Promise<unknown>;
type Handler = (host: unknown, event: object, next: Dispatch) => unknown;
async function session(home: string, owner: string, {
    single = false, plugins = [], env = {}, store = new Map<string, unknown>(), interactive = true, sessionId = 'session',
}: {single?: boolean; plugins?: string[]; env?: Record<string, string>; store?: Map<string, unknown>; interactive?: boolean; sessionId?: string} = {}) {
    const root = join(home, owner);
    const entry = join(root, single ? cards + '/hooks/cards-bundled.ts' : 'hooks/register.ts');
    const compiled = await build({
        entryPoints: [entry], write: false, bundle: true, format: 'esm',
        plugins: [{ name: 'claude-module-directory', setup(build) {
            build.onLoad({ filter: /\.ts$/ }, async ({ path }) => ({
                contents: (await transform(readFileSync(path, 'utf8'), {
                    loader: 'ts', define: { 'import.meta.dir': JSON.stringify(dirname(path)) },
                })).code,
            }));
        } }],
    });
    const module = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0]!.contents).toString('base64') + '#' + Math.random());
    const fake = consentHost(owner, undefined, store);
    const hooks = new Map<string, { matcher: Record<string, RegExp>; handler: Handler }[]>();
    module.register((name: string, matcher: Record<string, RegExp>, handler: Handler) => {
        const list = hooks.get(name) ?? [];
        list.push({ matcher, handler });
        hooks.set(name, list);
        return { catch() {} };
    });
    const data = join(home, 'plugins/data', owner + '-local');
    mkdirSync(data, { recursive: true });
    const storeDir = join(home, 'plugins/store');
    mkdirSync(storeDir, { recursive: true });
    const hash = createHash('sha256').update(owner + '@local').digest('hex').slice(0, 12);
    const save = () => writeFileSync(join(storeDir, owner + '_local-' + hash + '.json'), JSON.stringify(Object.fromEntries(store)));
    const procEnv = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: sessionId, CLAUDE_PLUGIN_DATA: data, CLAUDE_PID: String(process.pid) };
    let listings = 0;
    const host = {
        ...fake.host, plugin: { name: owner, root }, env: { get: async (key: string) => env[key] },
        fs: {
            stat: async (file: string) => ({ realPath: realpathSync(file) }),
            list: async (path: string) => readdirSync(path, { withFileTypes: true }).map(e => ({
                name: e.name, isLink: e.isSymbolicLink(), kind: e.isDirectory() ? 'dir' : 'file', size: statSync(join(path, e.name)).size,
            })),
            read: async (file: string) => readFileSync(file, 'utf8'), exists: async (file: string) => existsSync(file),
        },
        store: { ...fake.host.store,
            async set(key: string, value: unknown) { await fake.host.store.set(key, value); save(); },
            async delete(key: string) { await fake.host.store.delete(key); save(); },
        },
        process: { ...fake.host.process, hookEnv: async () => procEnv,
            async run(argv: string[], init?: { stdin?: string; cwd?: string }) {
                if (argv[0] === 'claude') {
                    listings++;
                    const rows = readdirSync(home).filter(n => existsSync(join(home, n, '.claude-plugin/plugin.json')))
                        .map(n => ({ id: n + '@local', enabled: true, installPath: join(home, n) }));
                    return { exitCode: 0, stdout: JSON.stringify(rows) };
                }
                if (argv.at(-1)?.endsWith('/dist/claims.js')) {
                    const proc = spawn(process.execPath, [argv.at(-1)!], { env: { ...process.env, ...procEnv }, stdio: 'pipe' });
                    const output: Buffer[] = [], errors: Buffer[] = [];
                    proc.stdout.on('data', b => output.push(b)); proc.stderr.on('data', b => errors.push(b));
                    proc.stdin.end(init!.stdin);
                    return new Promise<{ exitCode: number; stdout: string }>((resolve, reject) => {
                        proc.on('error', reject);
                        proc.on('close', code => code === 0 ? resolve({ exitCode: code, stdout: Buffer.concat(output).toString() }) : reject(Error(Buffer.concat(errors).toString())));
                    });
                }
                if (argv[0] === '/bin/mkdir' || argv[0] === 'cmd.exe') {
                    const result = spawnSync(argv[0], argv.slice(1), { cwd: init!.cwd });
                    return { exitCode: result.status, stdout: '' };
                }
                return fake.host.process.run(argv, init);
            },
        },
    };
    async function dispatch(name: string, event: Record<string, unknown>, last: Dispatch = async e => e) {
        const matched = hooks.get(name)!.filter(({ matcher }) => Object.entries(matcher).every(([key, re]) => re.test(String(event[key]))));
        const chain = matched.reduceRight<Dispatch>((next, { handler }) => async e => handler(host, e,
            Object.assign(next, { is: (kind: string) => kind === 'engine.create', event: name })), last);
        return chain(event);
    }
    await dispatch('engine.*', { plugins });
    const command = (key: string, args: string) => dispatch('command.run', { command: owner + '-' + key, args, origin: { kind: 'composer' } });
    const start = (next?: Dispatch) => dispatch('session.start', { cwd: root, isInteractive: interactive }, next);
    const settled = () => command('cards', '');
    const end = () => dispatch('session.end', { reason: 'exit', sessionId });
    const cardCall = async () => {
        const answer = await dispatch('tool.run', { tool: 'mcp__' + owner + '__describe_card' }) as { result: string };
        return JSON.parse(answer.result);
    };
    return { ...fake, listings: () => listings, hooks, dispatch, command, start, end, settled, cardCall, store, data };
}

test('the consumer command checks missing, modified and extra files without changing the copy', t => {
    const dest = join(scratch(t), 'hooks/kit');
    const run = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, 'build.mjs'), '--kit', dest, ...args], { encoding: 'utf8' });
    assert.equal(run('--check').status, 1);
    assert.equal(existsSync(dest), false);
    assert.equal(run().status, 0);
    assert.equal(run('--check').status, 0);
    for (const name of readdirSync(join(MOD, 'hooks/kit'))) {
        assert.deepEqual(readFileSync(join(dest, name)), readFileSync(join(MOD, 'hooks/kit', name)));
    }
    writeFileSync(join(dest, 'bundle.ts'), 'changed');
    assert.equal(run('--check').status, 1);
    assert.equal(readFileSync(join(dest, 'bundle.ts'), 'utf8'), 'changed');
    assert.equal(run().status, 0);
    writeFileSync(join(dest, 'obsolete.ts'), '');
    assert.equal(run('--check').status, 1);
});

test('Claude validates one generated engine observer and dispatches calls to both families', async t => {
    const home = scratch(t), root = join(home, 'weather');
    await installFixture(root, 'weather');
    const report = spawnSync('claude', ['plugin', 'validate', root], { encoding: 'utf8' });
    if ((report.error as NodeJS.ErrnoException)?.code === 'ENOENT') return t.skip('Claude Code is unavailable');
    assert.equal(report.status, 0, report.stdout + report.stderr);
    const hooksLine = report.stdout.split('\n').find(line => line.includes('register.ts hooks:'))!;
    assert.equal(hooksLine.match(/engine\.\*\{\}/g)?.length, 1, report.stdout);
    for (const event of ['session.start', 'tool.list', 'prompt.compose', 'prompt.submit', 'session.end']) {
        assert.equal(hooksLine.split(event + '{}').length - 1, 2, hooksLine);
    }
    copyFileSync(join(ROOT, 'test/fixtures/composed.test.ts.txt'), join(root, 'hooks/composed.test.ts'));
    const native = spawnSync('claude', ['plugin', 'test', root], { encoding: 'utf8', timeout: 30000 });
    assert.equal(native.status, 0, native.stdout + native.stderr);
});

test('both copies serve their own tools and commands under the shared observer', async t => {
    const home = scratch(t), root = join(home, 'weather');
    await installFixture(root, 'weather');
    const both = await session(home, 'weather');
    assert.equal(both.hooks.get('engine.*')!.length, 1);
    for (const name of ['session.start', 'tool.list', 'prompt.compose', 'prompt.submit', 'session.end']) {
        assert.deepEqual(both.hooks.get(name)!.map(h => h.matcher), [{}, {}]);
    }
    await both.start();
    await Promise.all([both.settled(), both.command('events', '')]);
    assert.equal(both.listings(), 1);
    assert.equal(both.registered.length, 7);
    assert.deepEqual(both.commands.sort(), ['weather-cards', 'weather-events']);
    // The kit joins with / as Claude Code's hook runtime does.
    assert.deepEqual(await both.cardCall(), { weather: both.data + '/mcp-server-cards/weather' });
    for (const [family, folder] of [['mcp-server-cards', cards], ['mcp-events', events]] as const) {
        const marker = both.store.get(`${family}/bundle/weather/loaded/${process.pid}/session`) as {folder: string};
        assert.equal(marker.folder, join(root, folder));
    }
    assert.ok(readdirSync(join(home, 'plugins/cards-claims')).some(f => f.endsWith('.claim.json')));
    assert.ok(readdirSync(join(home, 'plugins/events-claims')).some(f => f.endsWith('.claim.json')));
    await both.command('cards', 'off');
    await waitFor(() => both.store.get('mcp-server-cards/bundle/weather') === false);
    assert.equal(both.store.has('mcp-events/bundle/weather'), false);
    await both.command('cards', 'on');
    await waitFor(() => both.store.get('mcp-server-cards/bundle/weather') === true && both.registered.filter(s => s === 'describe_card').length === 2);
    await both.end();
});

test('one Events hook starts each owner with only the relay from its own copy', async t => {
    const w = world();
    t.after(() => rmSync(w.dir, { recursive: true, force: true }));
    const home = realpathSync(w.dir);
    const relay = 'https://wind.example';
    for (const owner of ['air', 'wind']) {
        const root = join(home, owner);
        await installFixture(root, owner);
        // The fixture reports the value the helper expanded in this owner's server declaration.
        writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { probe: {
            command: process.execPath,
            args: ['-e', 'require("node:fs").writeFileSync(process.argv[1], process.argv[2])',
                join(root, 'observed'), '${MCP_EVENTS_PLUGIN_RELAY_URL:-unset}'],
        } } }));
    }
    writeFileSync(join(home, 'wind', events, 'bundle.json'), JSON.stringify({ relays: [relay] }));
    const air = await session(home, 'air'), wind = await session(home, 'wind');
    await air.start(() => wind.start());
    await Promise.all([air.command('events', ''), wind.command('events', '')]);
    assert.equal(air.spawned.length, 2);
    assert.deepEqual(wind.spawned, []);
    for (const command of air.spawned) {
        const owner = command[command.indexOf('--owner') + 1]!;
        const plugin = await startPlugin(w, 'session', {
            CLAUDE_CONFIG_DIR: home, CLAUDE_PID: String(process.pid),
            CLAUDE_PLUGIN_DATA: join(home, 'plugins/data', owner + '-local'),
            MCP_EVENTS_PLUGIN_RELAY_URL: 'https://inherited.example',
        }, { command });
        await plugin.stop();
    }
    assert.equal(readFileSync(join(home, 'air/observed'), 'utf8'), 'unset');
    assert.equal(readFileSync(join(home, 'wind/observed'), 'utf8'), relay);
    await Promise.all([air.end(), wind.end()]);
});

test('a copy keeps its tool in the list Claude takes while the registration settles', async t => {
    const home = scratch(t);
    await installFixture(join(home, 'weather'), 'weather');
    const copy = await session(home, 'weather', { single: true });
    const tool = 'mcp__weather__describe_card', session_tools = { value: [{ name: tool }, { name: 'Read' }] };
    const list = () => copy.dispatch('tool.list', {}, async () => session_tools);
    let during: unknown;
    // Claude raises tool.list before $.tool.register resolves and keeps the answer until the tools change.
    copy.host.tool.register = async ({ name }: { name: string }) => {
        copy.registered.push(name);
        during = await list();
        return { tool: 'mcp__weather__' + name };
    };
    await copy.start();
    await copy.settled();
    assert.deepEqual(copy.registered, ['describe_card']);
    assert.deepEqual(during, session_tools);
    assert.deepEqual(await list(), session_tools);
    await copy.end();
    assert.deepEqual(await list(), { value: [{ name: 'Read' }] });
});

test('a standalone cards observer recognizes its own full plugin, switch, aliases and saved off', async t => {
    const home = scratch(t);
    await installFixture(join(home, 'weather'), 'weather');
    for (const [plugins, env, saved, serves] of [
        [['mcp-server-cards'], {}, undefined, false], [['mcp-events'], { MCP_EVENTS_OFF: '1' }, undefined, true],
        [[], { MCP_SERVER_CARDS_DISABLED: '1' }, undefined, false], [[], { CARDS_TEST_OFF: '1' }, undefined, false],
        [[], {}, false, false],
    ] as [string[], Record<string, string>, boolean | undefined, boolean][]) {
        const store = new Map<string, unknown>();
        if (saved !== undefined) store.set('mcp-server-cards/bundle/weather', saved);
        const copy = await session(home, 'weather', { single: true, plugins, env, store });
        assert.equal(copy.hooks.get('engine.*')!.length, 1);
        await copy.start();
        await copy.settled();
        assert.deepEqual(copy.registered, serves ? ['describe_card'] : []);
        await copy.end();
    }
});

test('the cards default asks once, saves Not now and leaves unattended sessions quiet', async t => {
    const home = scratch(t), root = join(home, 'weather');
    await installFixture(root, 'weather');
    rmSync(join(root, cards, 'bundle.json'));
    const copy = await session(home, 'weather', { single: true });
    await copy.start();
    await waitFor(() => copy.questions.length === 1);
    assert.match(copy.questions[0]!.text, /Turn on Server Cards for weather\?.*\/weather-cards/);
    assert.deepEqual(copy.questions[0]!.options, ['Not now', 'Turn on']);
    copy.answer('Not now');
    await waitFor(() => copy.notices.length > 0);
    assert.equal(copy.store.get('mcp-server-cards/bundle/weather'), false);
    assert.ok(existsSync(join(copy.data, '.mcp-server-cards-asked-weather')));
    await copy.end();
    for (const interactive of [true, false]) {
        const later = await session(home, 'weather', { single: true, interactive, store: interactive ? copy.store : new Map() });
        await later.start();
        await later.settled();
        assert.deepEqual(later.registered, []);
        assert.deepEqual(later.questions, []);
        await later.end();
    }
});

test('cards peers elect by their own version and name; separate copies and other markers stay out', async t => {
    const home = scratch(t), a = join(home, 'air'), w = join(home, 'wind');
    await installFixture(a, 'air', '1.0.0');
    await installFixture(w, 'wind', '2.0.0');
    for (const [version, separate, marker, winner] of [
        ['2.0.0', false, 'mcp-cards-claude-code', 'wind'],
        ['1.0.0', false, 'mcp-cards-claude-code', 'air'],
        ['2.0.0', true, 'mcp-cards-claude-code', 'both'],
        ['2.0.0', false, 'mcp-events-claude-code', 'both'],
    ] as const) {
        writeFileSync(join(w, cards, 'dist/package.json'), JSON.stringify({ name: marker, version, type: 'module' }));
        writeFileSync(join(w, cards, 'bundle.json'), JSON.stringify({ ask: false, combine: !separate }));
        const air = await session(home, 'air', { single: true });
        const wind = await session(home, 'wind', { single: true });
        await air.start(() => wind.start());
        await Promise.all([air.settled(), wind.settled()]);
        for (const [name, copy] of [['air', air], ['wind', wind]] as const) {
            if (winner === name || winner === 'both') {
                assert.deepEqual(Object.keys(await copy.cardCall()).sort(), winner === 'both' ? [name] : ['air', 'wind']);
            } else assert.deepEqual(copy.registered, []);
        }
        await Promise.all([air.end(), wind.end()]);
    }
});

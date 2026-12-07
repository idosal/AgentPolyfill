import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ownerKey } from '../src/bundle-settings.ts';
import type { Plugin } from '../src/opencode.ts';
import { host } from './bundle-host.ts';
import { installCopy } from './install-copy.ts';

const entry = fileURLToPath(new URL('./files-bundle.ts', import.meta.url));
const built = await build({ entryPoints: [entry], write: false, platform: 'node', format: 'esm', bundle: true, packages: 'external', metafile: true });
type FilesModule = typeof import('./files-bundle.ts');
type World = ReturnType<typeof host>;

function fixture(t: TestContext) {
    const w = host(t);
    const old = new Map(['XDG_DATA_HOME', 'MCP_FILES_OFF', 'MCP_FILES_DISABLED'].map(key => [key, process.env[key]]));
    process.env.XDG_DATA_HOME = join(w.dir, 'data');
    t.after(() => {
        for (const [key, value] of old) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });
    const state = join(w.dir, 'data/opencode/mcp-files/bundled');
    return { w, state, choice: (owner: string) => join(state, 'preferences/choices', ownerKey(owner), 'answer') };
}

function declarer(w: World, id: string): Plugin {
    return { id, async setup(ctx) {
        const r = await ctx.mcp.transform(e => e.set(id, w.cfg(id)));
        return () => r.dispose();
    } };
}

async function files(w: World, owner: string, version = '1.0.0', settings?: object, copy = 'vendor/files') {
    const root = join(w.dir, owner);
    const folder = join(root, copy);
    mkdirSync(folder, { recursive: true });
    const manifest = join(root, 'package.json');
    const pkg = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
    writeFileSync(manifest, JSON.stringify({ ...pkg, name: '@author/' + owner }));
    writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-files-opencode', version }));
    if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings));
    const module = join(folder, 'bundled.mjs');
    writeFileSync(module, built.outputFiles[0]!.contents);
    const kit: FilesModule = await import(pathToFileURL(module).href);
    return { root, folder, kit };
}

async function activate(w: World, plugin: Plugin, options = {}) {
    const ctx = w.context(plugin.id);
    ctx.options = options;
    const stop = await plugin.setup(ctx);
    if (stop) w.stop.push(async () => { await stop(); });
}

const filesTools = (w: World) => [...w.added().keys()].filter(id => id.startsWith('files_'));
const eventsTools = (w: World) => [...w.added().keys()].filter(id => id.startsWith('events_'));
const tool = (owner: string) => 'files_' + ownerKey(owner).slice(0, 20) + '_list_files';

test('a consuming bundle resolves only kit, core bundle sources and Node built-ins', () => {
    for (const input of Object.keys(built.metafile.inputs)) {
        assert.match(input.replaceAll('\\', '/'), /(?:^|\/)(?:test\/files-bundle\.ts|src\/bundle-kit\/[^/]+\.ts|core\/src\/bundle\/[^/]+\.ts)$/);
    }
    for (const out of Object.values(built.metafile.outputs)) for (const dep of out.imports) assert.match(dep.path, /^node:/);
});

for (const outer of ['Files', 'Events']) test('one owner serves both families with ' + outer + ' outside', async t => {
    const { w, state } = fixture(t);
    const id = 'tickets';
    const root = join(w.dir, id);
    await installCopy(root, id, 'vendor/events');
    const { withEvents } = await import(pathToFileURL(join(root, 'vendor/events/bundled.mjs')).href);
    const { kit, folder } = await files(w, id, '2.0.0', { ask: false }, 'nested/other/files');
    const original = declarer(w, id);
    const wrapped = outer === 'Files'
        ? kit.withFiles(withEvents(original, id), id)
        : withEvents(kit.withFiles(original, id), id);
    await activate(w, wrapped);
    assert.deepEqual(filesTools(w), [tool(id)]);
    assert.equal(eventsTools(w).length, 6);
    const rows = JSON.parse(await w.call('list_files', {}));
    assert.deepEqual(rows, [{ id, name: '@author/tickets', root: realpathSync(root), folder: realpathSync(folder), base: join(state, 'state/owners', ownerKey(id)), servers: [id] }]);
    const catalog = await w.call('list_event_types', {});
    assert.deepEqual([...catalog.matchAll(/"server": "([^"]+)"/g)].map(m => m[1]), [id]);
    const eventsClaim = join(w.dir, 'state/owners', ownerKey(id), 'threads/ses_one/owner.json');
    const filesClaim = join(state, 'state/owners', ownerKey(id), 'serving');
    assert.ok(existsSync(eventsClaim));
    assert.equal(readFileSync(filesClaim, 'utf8'), id);
    const release = await kit.fullStarted(w.context('mcp-files'));
    try {
        assert.ok(existsSync(eventsClaim));
        assert.equal(existsSync(filesClaim), false);
    } finally { await release(); }
});

test('Files elects by marker version and then owner id, and verifies the marker beside its own module', async t => {
    const { w, choice } = fixture(t);
    for (const [id, version] of [['a', '1.9.0'], ['z', '1.10.0'], ['b', '1.10.0']]) {
        const { kit } = await files(w, id, version, { ask: false });
        await activate(w, kit.withFiles(declarer(w, id), id));
        assert.deepEqual(filesTools(w), [tool(id)]);
    }
    const writes = t.mock.method(process.stderr, 'write', () => true);
    const { kit, folder } = await files(w, 'wrong', '9.0.0', { ask: false });
    writeFileSync(join(folder, 'version.json'), '{"name":"mcp-events-opencode","version":"9.0.0"}');
    await activate(w, kit.withFiles(declarer(w, 'wrong'), 'wrong'));
    rmSync(join(folder, 'version.json'));
    await activate(w, kit.withFiles(declarer(w, 'missing'), 'missing'));
    for (const owner of ['wrong', 'missing'])
        assert.ok(writes.mock.calls.some(c => String(c.arguments[0]).includes(
            `The Files copy in "${owner}" could not confirm its release in version.json (open the copy’s version.json).`
        )));
    assert.deepEqual(filesTools(w), [tool('b')]);
    assert.deepEqual(JSON.parse(await w.call('list_files', {})).map((r: { servers: string[] }) => r.servers), [['b'], ['z'], ['a']]);
    mkdirSync(join(choice('b'), '..'), { recursive: true });
    writeFileSync(choice('b'), 'off\n');
    assert.deepEqual(filesTools(w), [tool('z')]);
    const solo = await files(w, 'solo', '7.0.0', { ask: false, combine: false });
    await activate(w, solo.kit.withFiles(declarer(w, 'solo'), 'solo'));
    assert.deepEqual(filesTools(w).sort(), [tool('solo'), tool('z')].sort());
    for (const [id, expected] of [['solo', ['solo']], ['z', ['z', 'a']]] as const) {
        const result = await w.added().get(tool(id))!.execute({}, { id: 'c', sessionID: 's', messageID: 'm', agent: 'build', signal: new AbortController().signal });
        assert.deepEqual(JSON.parse(result.content).map((r: { id: string }) => r.id), expected);
    }
});

test('only the same family stands down for an active full plugin or a full-start marker', async t => {
    const { w } = fixture(t);
    w.inventory.add('mcp-events');
    const { kit } = await files(w, 'alpha', '1.0.0', { ask: false });
    await activate(w, kit.withFiles(declarer(w, 'alpha'), 'alpha'));
    const events = await w.load('alpha');
    assert.deepEqual(filesTools(w), [tool('alpha')]);
    assert.equal(eventsTools(w).length, 0);
    await events.end();
    w.inventory.delete('mcp-events');
    await w.load('beta');
    const release = await kit.fullStarted(w.context('mcp-files'));
    try {
        assert.equal(filesTools(w).length, 0);
        assert.equal(eventsTools(w).length, 6);
    } finally { await release(); }
    assert.deepEqual(filesTools(w), [tool('alpha')]);
    w.inventory.add('mcp-files');
    const { kit: second } = await files(w, 'beta', '2.0.0', { ask: false });
    await activate(w, second.withFiles(declarer(w, 'beta'), 'beta'));
    assert.equal(filesTools(w).length, 0);
    assert.equal(eventsTools(w).length, 6);
});

test('both global spellings and the owner options select the intended families', async t => {
    const { w } = fixture(t);
    const { kit, root } = await files(w, 'alpha', '1.0.0', { ask: false });
    const { server } = await installCopy(root, 'alpha', 'vendor/events');
    await activate(w, kit.withFiles(server, 'alpha'));
    for (const key of ['MCP_FILES_OFF', 'MCP_FILES_DISABLED', 'MCP_EVENTS_OFF']) {
        process.env[key] = '1';
        assert.equal(filesTools(w).length, key === 'MCP_EVENTS_OFF' ? 1 : 0);
        assert.equal(eventsTools(w).length, key === 'MCP_EVENTS_OFF' ? 0 : 6);
        delete process.env[key];
    }
    for (const [id, options, expected] of [
        ['files-disabled', { files: { off: true } }, [0, 6]],
        ['events-disabled', { events: { off: true } }, [1, 0]],
        ['both-disabled', { off: true }, [0, 0]]
    ] as const) {
        const { kit, root } = await files(w, id, '1.0.0', { ask: false, combine: false });
        const { server } = await installCopy(root, id, 'vendor/events');
        writeFileSync(join(root, 'vendor/events/bundle.json'), '{"combine":false}');
        await activate(w, kit.withFiles(server, id), options);
        assert.deepEqual([filesTools(w), eventsTools(w)].map(keys => keys.filter(k => k.includes(ownerKey(id).slice(0, 20))).length), expected);
    }
});

test('both palettes manage their own saved answers and dialog claims for the same owner', async t => {
    const { w, choice } = fixture(t);
    const id = 'alpha';
    const { kit, root } = await files(w, id);
    const { server, terminal } = await installCopy(root, id, 'vendor/events');
    writeFileSync(join(root, 'vendor/events/bundle.json'), '{"ask":true}');
    await activate(w, kit.withFiles(server, id));
    assert.equal(w.added().size, 0);

    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { configurable: true, value: true });
        t.after(() => {
            if (old) Object.defineProperty(stream, 'isTTY', old);
            else Reflect.deleteProperty(stream, 'isTTY');
        });
    }
    const location = { directory: w.dir };
    type Question = { title: string; current: string; options: { title: string; value: string }[] };
    type Command = { title: string; run(): void };
    const commands = new Map<string, Command>();
    const questions: { q: Question; reply(value: string): void }[] = [];
    const ctx = {
        location, data: { location: { default: () => location } },
        client: { plugin: { list: async () => ({ location, data: [{ id, state: { status: 'active' } }] }) } },
        ui: {
            slot: (slot: { render(): null }) => slot.render(), toast: { show() {} },
            dialog: { select: (q: Question) => new Promise<string>(reply => questions.push({ q, reply })) }
        },
        keymap: { layer: (get: () => unknown) => {
            for (const c of (get() as { commands: Command[] }).commands) commands.set(c.title, c);
        } }
    };
    const eventsChoice = join(w.dir, 'state/choices', ownerKey(id), 'answer');
    const filesChoice = choice(id);
    const tui = kit.withFilesTerminal(terminal, id);
    const filesOnly = kit.withFilesTerminal(undefined, id);
    await filesOnly.setup({ ...ctx, options: { files: { off: true } } });
    process.env.MCP_FILES_DISABLED = '1';
    await filesOnly.setup(ctx);
    delete process.env.MCP_FILES_DISABLED;
    assert.equal(commands.size, 0);
    const end = await tui.setup(ctx);
    try {
        assert.deepEqual([...commands.keys()].sort(), ['Change Events for alpha', 'Change Files for alpha']);
        async function until(check: () => boolean) {
            for (let i = 0; i < 100 && !check(); i++) await new Promise(r => setTimeout(r, 10));
            assert.ok(check());
        }
        for (const [i, label, path, answer] of [
            [0, 'Events', eventsChoice, 'Turn on'], [1, 'Files', filesChoice, 'Not now']
        ] as const) {
            await until(() => questions.length === i + 1);
            const { q, reply } = questions[i]!;
            assert.match(q.title, new RegExp('^Turn on ' + label + ' for alpha\\?'));
            assert.ok(q.title.includes('"Change ' + label + ' for alpha"'));
            assert.deepEqual(q.options.map(o => o.value), ['Not now', 'Turn on']);
            assert.equal(q.current, 'Not now');
            assert.ok(readdirSync(join(path, '..')).some(name => name.startsWith('asking-')));
            reply(answer);
        }
        await until(() => existsSync(filesChoice));
        assert.equal(readFileSync(eventsChoice, 'utf8'), 'on\n');
        assert.equal(readFileSync(filesChoice, 'utf8'), 'off\n');
        assert.equal(eventsTools(w).length, 6);
        assert.equal(filesTools(w).length, 0);
        commands.get('Change Files for alpha')!.run();
        await until(() => questions.length === 3);
        questions[2]!.reply('Turn on');
        await until(() => filesTools(w).length === 1);
        commands.get('Change Events for alpha')!.run();
        await until(() => questions.length === 4);
        questions[3]!.reply('Not now');
        await until(() => eventsTools(w).length === 0);
        assert.deepEqual(filesTools(w), [tool(id)]);
    } finally {
        if (typeof end === 'function') await end();
    }
});

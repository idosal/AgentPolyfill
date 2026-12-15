import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, test } from 'node:test';
import { bundleSettings, choicePath, readChoice } from '../src/bundle-settings.ts';
import { offer } from '../src/bundle-tui.ts';
import { election, type Candidate } from '../src/bundles.ts';
import { runtimeEnvironment } from '../src/runtime.ts';
import { installCopy } from './install-copy.ts';
import { VERSION } from '../src/version.ts';

const dirs: string[] = [];
function temporary() {
    const dir = mkdtempSync(join(tmpdir(), 'events-copy-'));
    dirs.push(dir);
    return dir;
}
afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test('each owner gets its own relay and forwarder settings in the same process', () => {
    const alpha = { owner: 'alpha', folder: temporary() };
    const beta = { owner: 'beta-kit', folder: temporary() };
    const relay = 'https://relay.beta.example';
    writeFileSync(join(alpha.folder, 'bundle.json'), '{}');
    writeFileSync(join(beta.folder, 'bundle.json'), JSON.stringify({ relays: [relay] }));
    const hostEnv = Object.freeze({
        MCP_EVENTS_PLUGIN_RELAY_URL: 'https://inherited.example', MCP_EVENTS_PLUGIN_RELAY_FOR: 'inherited',
        ALPHA_EVENTS_PUBLIC_URL: 'https://forwarder.alpha.example', ALPHA_EVENTS_RECEIVER_PORT: '8123'
    });
    const b = runtimeEnvironment(hostEnv, beta);
    assert.deepEqual([b.MCP_EVENTS_PLUGIN_RELAY_URL, b.MCP_EVENTS_PLUGIN_RELAY_FOR], [relay, beta.owner]);
    assert.equal(b.MCP_EVENTS_PUBLIC_URL, undefined);
    const a = runtimeEnvironment(hostEnv, alpha);
    assert.deepEqual([a.MCP_EVENTS_PUBLIC_URL, a.MCP_EVENTS_RECEIVER_PORT], [hostEnv.ALPHA_EVENTS_PUBLIC_URL, '8123']);
    for (const env of [a, runtimeEnvironment(hostEnv, { owner: 'older-copy' }), runtimeEnvironment(hostEnv)]) {
        assert.equal(Object.hasOwn(env, 'MCP_EVENTS_PLUGIN_RELAY_URL'), false);
        assert.equal(Object.hasOwn(env, 'MCP_EVENTS_PLUGIN_RELAY_FOR'), false);
    }
});

test('bundle settings default each absent key and fail closed on invalid files', () => {
    const dir = temporary();
    const file = join(dir, 'bundle.json');
    const defaults = { ask: false, combine: true };
    const safe = { ask: true, combine: false };
    assert.deepEqual(bundleSettings(dir), defaults);
    for (const [value, expected] of [
        ['{}', defaults],
        ['{"ask":true}', { ask: true, combine: true }],
        ['{"combine":false}', { ask: false, combine: false }],
        ['{"other":true}', defaults],
        ...['null', '0', 'false', '"text"', '[]', '{', '{"ask":null}', '{"combine":1}', '{"ask":"false"}', ' '.repeat(16384) + '{}'].map(
            (s) => [s, safe]
        )
    ] as const) {
        writeFileSync(file, value as string);
        assert.deepEqual(bundleSettings(dir), expected);
    }
    rmSync(file);
    mkdirSync(file);
    assert.deepEqual(bundleSettings(dir), safe);
    rmSync(file, { recursive: true });
    symlinkSync('absent', file);
    assert.deepEqual(bundleSettings(dir), safe);
});

for (const answer of ['Turn on', 'Not now', undefined])
    test('terminal remembers ' + String(answer) + ' and can reverse it', async () => {
        const base = temporary();
        const file = choicePath(base, 'kit');
        let count = 0;
        const dialog = async (question: { title: string; options: { value: string }[]; current: string }) => {
            ++count;
            assert.equal(question.title, "Turn on Events for kit? kit's servers can then notify OpenCode (for example when a job finishes), and OpenCode starts a turn in this session when they do. " +
                'To change this later, choose "Change Events for kit" in the command palette.');
            assert.equal(question.current, 'Not now');
            assert.deepEqual(
                question.options.map((o) => o.value),
                ['Not now', 'Turn on']
            );
            return answer;
        };
        await Promise.all([offer(file, 'kit', dialog), offer(file, 'kit', dialog)]);
        await offer(file, 'kit', dialog);
        assert.equal(count, 1);
        assert.equal(readChoice(file), answer === 'Turn on');
        await offer(file, 'kit', async () => (answer === 'Turn on' ? 'Not now' : 'Turn on'), true);
        assert.equal(readChoice(file), answer !== 'Turn on');
        // Closing the entry that changes the answer changes nothing.
        assert.equal(await offer(file, 'kit', async () => undefined, true), false);
        assert.equal(readChoice(file), answer !== 'Turn on');
        assert.equal(readChoice(choicePath(base, 'other')), undefined);
    });

const candidate = (owner: string, version = '1.0.0', combine = true, allowed = true): Candidate => ({ owner, version, combine, allowed });
test('two and three copies elect by version then ordinal owner in either order', () => {
    for (const names of [
        ['b', 'a'],
        ['a', 'b'],
        ['c', 'b', 'a'],
        ['b', 'a', 'c']
    ]) {
        const peers = names.map((n) => candidate(n));
        assert.deepEqual(election(peers, 'a').sort(), [...names].sort());
        for (const n of names.filter((n) => n !== 'a')) assert.deepEqual(election(peers, n), []);
        peers.find((p) => p.owner === 'b')!.version = '1.10.0';
        peers.find((p) => p.owner === 'a')!.version = '1.2.0';
        assert.deepEqual(election(peers, 'b').sort(), [...names].sort());
        assert.deepEqual(election(peers, 'a'), []);
    }
});
test('separate, pending and refused owners stay out of the combined set', () => {
    const peers = [
        candidate('a'),
        candidate('b', '2.0.0', false),
        candidate('pending', '4.0.0', true, false),
        candidate('refused', '3.0.0', false, false)
    ];
    for (const p of peers) assert.deepEqual(election(peers, p.owner), p.allowed ? [p.owner] : []);
});

test('manifest files, version and arbitrary nested installation', async () => {
    const root = temporary();
    const { manifest, server, terminal } = await installCopy(root, 'kit', 'lib/one/two');
    assert.equal(manifest.version, JSON.parse(readFileSync(new URL('../plugin/package.json', import.meta.url), 'utf8')).version);
    assert.equal(manifest.version, VERSION);
    assert.match(readFileSync(join(root, 'lib/one/two/README.md'), 'utf8'), /Events from AgentPolyfill/);
    assert.equal(server.id, 'kit');
    assert.equal(typeof server.setup, 'function');
    assert.equal(typeof terminal.setup, 'function');
    for (const f of manifest.files) assert.ok(readFileSync(join(root, 'lib/one/two', f.to)).length);
});

test('a scoped package must use its exported server plugin ID as owner', async () => {
    const source = "export default { id: 'priya-builds', setup() {} }";
    await assert.rejects(installCopy(temporary(), '@priya/builds-opencode', 'vendor/events', source), {
        message: 'Invalid Events owner "@priya/builds-opencode". Use the default export’s id ("priya-builds") from the server module in package.json exports["."] or main.'
    });
    assert.equal((await installCopy(temporary(), 'priya-builds', 'vendor/events', source)).server.id, 'priya-builds');
});

for (const ask of [false, true]) test('the local command palette changes Events with ask ' + ask, async (t) => {
    const root = temporary();
    const original = process.env.MCP_EVENTS_STATE;
    const priorOff = process.env.MCP_EVENTS_OFF;
    process.env.MCP_EVENTS_STATE = root;
    t.after(() => {
        for (const [k, v] of [
            ['MCP_EVENTS_STATE', original],
            ['MCP_EVENTS_OFF', priorOff]
        ] as const) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    });
    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { value: true, configurable: true });
        t.after(() => {
            if (old) Object.defineProperty(stream, 'isTTY', old);
            else Reflect.deleteProperty(stream, 'isTTY');
        });
    }
    const { terminal } = await installCopy(root, 'kit', 'lib/events');
    if (ask) writeFileSync(join(root, 'lib/events/bundle.json'), '{"ask":true}');
    let commands: { title: string; run(): void }[] = [];
    let visible = 0,
        full = true;
    const location = { directory: root };
    const ctx = {
        location,
        client: {
            plugin: {
                list: async () => ({
                    location,
                    data: (full ? ['kit', 'mcp-events'] : ['kit']).map((id) => ({ id, state: { status: 'active' } }))
                })
            }
        },
        ui: {
            slot: (slot: { render(): unknown }) => slot.render(),
            dialog: { select: async () => (++visible === 1 ? 'Not now' : 'Turn on') },
            toast: { show() {} }
        },
        keymap: {
            layer: (get: () => { commands: typeof commands }) => {
                commands = get().commands;
            }
        }
    };
    await terminal.setup(ctx);
    assert.deepEqual([visible, commands.length], [0, 0]);
    full = false;
    process.env.MCP_EVENTS_OFF = '1';
    await terminal.setup(ctx);
    assert.deepEqual([visible, commands.length], [0, 0]);
    delete process.env.MCP_EVENTS_OFF;
    await terminal.setup({ ...ctx, options: { off: true } });
    assert.deepEqual([visible, commands.length], [0, 0]);
    const end = await terminal.setup(ctx);
    assert.equal(commands[0]?.title, 'Change Events for kit');
    if (!ask) {
        await new Promise(r => setImmediate(r));
        assert.equal(visible, 0);
        assert.equal(readChoice(choicePath(root, 'kit')), undefined);
        commands[0]!.run();
    }
    for (let i = 0; i < 40 && readChoice(choicePath(root, 'kit')) !== false; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(readChoice(choicePath(root, 'kit')), false);
    commands[0]!.run();
    for (let i = 0; i < 40 && readChoice(choicePath(root, 'kit')) !== true; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(readChoice(choicePath(root, 'kit')), true);
    assert.equal(visible, 2);
    await end?.();
});

test('the palette explains skipped servers and the local terminal warns when it cannot confirm the plugin inventory', async t => {
    for (const stream of [process.stdin, process.stdout]) {
        const old = Object.getOwnPropertyDescriptor(stream, 'isTTY');
        Object.defineProperty(stream, 'isTTY', { value: true, configurable: true });
        t.after(() => old ? Object.defineProperty(stream, 'isTTY', old) : Reflect.deleteProperty(stream, 'isTTY'));
    }
    const root = temporary();
    const original = process.env.MCP_EVENTS_STATE;
    process.env.MCP_EVENTS_STATE = root;
    t.after(() => {
        if (original === undefined) delete process.env.MCP_EVENTS_STATE;
        else process.env.MCP_EVENTS_STATE = original;
    });
    const { terminal } = await installCopy(root, 'kit', 'vendor/events');
    const location = { directory: root };
    const why = 'OpenCode already defines "tickets" in project or personal configuration or an earlier plugin, so this copy skips the name (check opencode.json and run opencode mcp list).';
    const messages: string[] = [];
    const titles: string[] = [];
    let run: (() => Promise<void>) | undefined;
    let readable = true;
    let activeId = 'kit';
    const ctx = {
        location, data: { location: { default: () => location } },
        client: {
            plugin: { async list() {
                if (!readable) throw Error('private-value');
                return { location, data: [{ id: activeId, state: { status: 'active' } }] };
            } },
            rpc: () => ({ status: async ({ includeServers }: { includeServers: boolean }) => ({ ready: 2, reasons: includeServers ? [why] : [] }) })
        },
        ui: { slot: (s: { render(): null }) => s.render(), toast: { show: (v: { message: string }) => messages.push(v.message) },
            dialog: { select: async (v: { title: string }) => { titles.push(v.title); } } },
        keymap: { layer: (get: () => { commands: { run(): Promise<void> }[] }) => { run = get().commands[0]!.run; } }
    };
    await terminal.setup(ctx);
    await run!();
    assert.ok(titles[0]?.includes(why));
    assert.match(titles[0]!, /Events for kit · On.*2 configured · 1 skipped/s);
    readable = false;
    await run!();
    assert.match(messages.join('\n'), /plugin.list.*opencode plugin list/);
    assert.doesNotMatch(messages.join('\n'), /private-value/);
    run = undefined;
    const count = messages.length;
    await terminal.setup(ctx);
    assert.equal(messages.length, count + 1);
    await run!();
    assert.equal(messages.length, count + 2);
    assert.equal(titles.length, 1);
    readable = true;
    activeId = 'other';
    await run!();
    assert.equal(messages.at(-1), 'OpenCode could not confirm the active plugin "kit" through plugin.list (run opencode plugin list).');
    activeId = 'mcp-events';
    const before = messages.length;
    await run!();
    assert.deepEqual([messages.length, titles.length], [before, 1]);
});

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, test } from 'node:test';
import { bundleSettings, choicePath, readChoice } from '../src/bundle-settings.ts';
import { offer } from '../src/bundle-tui.ts';
import { election, type Candidate } from '../src/bundles.ts';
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
            assert.match(question.title, /kit/);
            assert.match(question.title, /wake/i);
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
    assert.equal(server.id, 'kit');
    assert.equal(typeof server.setup, 'function');
    assert.equal(typeof terminal.setup, 'function');
    for (const f of manifest.files) assert.ok(readFileSync(join(root, 'lib/one/two', f.to)).length);
});

test('the local command palette reverses a saved refusal and full and off suppress the question', async (t) => {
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
    writeFileSync(join(root, 'lib/events/bundle.json'), '{"ask":true}');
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
    const end = await terminal.setup(ctx);
    for (let i = 0; i < 40 && readChoice(choicePath(root, 'kit')) !== false; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(readChoice(choicePath(root, 'kit')), false);
    assert.equal(commands[0]?.title, 'Change Events for kit');
    commands[0]!.run();
    for (let i = 0; i < 40 && readChoice(choicePath(root, 'kit')) !== true; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(readChoice(choicePath(root, 'kit')), true);
    assert.equal(visible, 2);
    await end?.();
});

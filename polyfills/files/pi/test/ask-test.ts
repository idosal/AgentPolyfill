// The question in Pi's terminal, where one that is taller than the window would lose its top.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMcpToolName } from '@earendil-works/pi-mcp';
import { askPi, pages } from '../src/ask.ts';
import { isUsable } from '../src/tools.ts';

test('a question is cut to the window, and loses nothing', () => {
    const text = 'Call it?\n\n{\n  "note": "' + 'x'.repeat(100) + '"\n}';
    const parts = pages(text, 40, 3);
    for (const p of parts) {
        assert.ok(p.split('\n').length <= 3);
        assert.ok(p.split('\n').every((l) => l.length <= 40));
    }
    assert.equal(parts.join('').replaceAll('\n', ''), text.replaceAll('\n', ''));
    assert.ok(pages('日本語'.repeat(10), 20, 9)[0]!.split('\n').every((l) => l.length <= 10));
    assert.deepEqual(pages('short', 40, 3), ['short']);
    assert.deepEqual(pages('from any public address', 12, 9), ['from any \npublic \naddress']);
});

test('only a yes to the last part is a yes', async () => {
    const shown: { text: string; options: string[] }[] = [];
    const ask = (mode: string, picks: (string | undefined)[]) => {
        shown.length = 0;
        const select = async (text: string, options: string[]) => (shown.push({ text, options }), picks.shift());
        return askPi({ hasUI: true, mode, ui: { select } } as never)(`Call it?\n${'line\n'.repeat(200)}the end`, {}, 'start');
    };
    const more = 'Show the rest';
    const yes = 'Call it and save its files';
    const every = [...Array(40).fill(more)];
    await ask('tui', every);
    const count = shown.length;
    assert.ok(count > 2);
    assert.ok(shown.at(-1)!.text.includes('the end'));
    for (const [i, s] of shown.entries()) assert.deepEqual(s.options, ['Do not call it', i === count - 1 ? yes : more]);
    assert.deepEqual(await ask('tui', [...every.slice(0, count - 1), yes]), { action: 'accept', content: { decision: 'call' } });
    assert.deepEqual(await ask('tui', [yes]), { action: 'cancel' });
    assert.deepEqual(await ask('tui', [more, 'Do not call it']), { action: 'decline' });
    assert.deepEqual(await ask('tui', [undefined]), { action: 'cancel' });
    // Another program shows the question in the other modes, whole.
    assert.equal((await ask('rpc', [yes]) as { action: string }).action, 'accept');
    assert.equal(shown.length, 1);
    const { rows } = process.stdout;
    process.stdout.rows = 15;
    assert.deepEqual(await ask('tui', [yes]), { unavailable: 'the window is too small to show the question' });
    process.stdout.rows = rows;
    assert.equal(shown.length, 0);
    assert.ok('unavailable' in (await askPi({ hasUI: false } as never)('x', {}, 'start')));
    assert.ok('unavailable' in (await askPi({ hasUI: true, mode: 'rpc', ui: { select: async () => yes } } as never, AbortSignal.abort())('x', {}, 'start')));
});

test("a tool is matched to Pi's name for it, and to no other tool's", () => {
    const pi = (...names: string[]) => (name: string) => names.includes(name);
    assert.ok(isUsable('my-shop', 'export-csv', ['export-csv'], pi('mcp__my_shop__export_csv')));
    assert.ok(!isUsable('shop', 'export_csv', ['export_csv'], pi()));
    // Two tools that Pi's plain name could be: neither, unless Pi gave them the names that tell them apart.
    const both = ['export-csv', 'export_csv'];
    for (const t of both) assert.ok(!isUsable('shop', t, both, pi('mcp__shop__export_csv')));
    const told = createMcpToolName('shop', 'export-csv', () => true);
    assert.ok(isUsable('shop', 'export-csv', both, pi(told)));
    assert.ok(!isUsable('shop', 'export_csv', both, pi(told)));
    const long = 'x'.repeat(80);
    assert.ok(isUsable('shop', long, [long], pi(createMcpToolName('shop', long))));
});

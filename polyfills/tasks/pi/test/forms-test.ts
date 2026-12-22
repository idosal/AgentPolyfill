import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { askPi } from '../src/forms.ts';

const message = 'The MCP server "jobs" asks, for task t-123abc (tool ask):\n\nWhat would you like?';
const form = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'object', properties, required });

function dialog(reply?: string | ((options: string[]) => string | undefined)) {
    const screens: { method: string; title: string; options?: string[] }[] = [];
    const show = (method: string, title: string, options?: string[]) => {
        screens.push({ method, title, options });
        return typeof reply === 'function' ? reply(options ?? []) : reply;
    };
    const ctx = { mode: 'tui', hasUI: true, ui: {
        input: (title: string) => show('input', title),
        editor: (title: string) => show('editor', title),
        select: (title: string, options: string[]) => show('select', title, options)
    } } as unknown as ExtensionContext;
    return { ctx, screens };
}

test('one input collects a literal string or finite number and shows who asked', async () => {
    for (const [rule, input, value] of [
        [{ type: 'string' }, '  {"name":"Luca"}  ', '  {"name":"Luca"}  '],
        [{ type: 'number', minimum: -1 }, '-0.5', -0.5],
        [{ type: 'integer' }, '0', 0]
    ] as const) {
        const d = dialog(input);
        assert.deepEqual(await askPi(d.ctx)(message, form({ value: rule }), 'input'), { action: 'accept', content: { value } });
        assert.deepEqual(d.screens.map(s => s.method), ['input']);
        assert.match(d.screens[0].title, /jobs[\s\S]*What would you like\?[\s\S]*value/);
    }
});

test('a field with a format says what it takes, and an answer that misses it is not sent', async () => {
    const schema = form({ when: { type: 'string', format: 'date' } });
    const good = dialog('2026-03-31');
    assert.deepEqual(await askPi(good.ctx)(message, schema, 'input'), { action: 'accept', content: { when: '2026-03-31' } });
    assert.match(good.screens[0].title, /"when" \u00b7 a date, as 2026-03-31/);
    assert.deepEqual(await askPi(dialog('31 March').ctx)(message, schema, 'input'),
        { unavailable: 'the answer did not match the requested form: "when" has to be a date, as 2026-03-31' });
    // The full review shows the whole form, its format included.
    const paged = dialog(options => options.at(-1) ?? '{"when":"31 March"}');
    assert.deepEqual(await askPi(paged.ctx)(message + ' details'.repeat(150), schema, 'input'),
        { unavailable: 'the answer did not match the requested form: "when" has to be a date, as 2026-03-31' });
    assert.ok(paged.screens.some(s => s.title.includes('"format": "date"')));
    const other = dialog('x');
    assert.ok('unavailable' in await askPi(other.ctx)(message, form({ host: { type: 'string', format: 'hostname' } }), 'input'));
    assert.equal(other.screens.length, 0);
});

test('boolean and titled enums map an explicit selection to its original typed value', async () => {
    for (const [rule, value] of [
        [{ type: 'boolean' }, false],
        [{ type: 'number', enum: [1, 2], enumNames: ['First', 'Decline'] }, 2],
        [{ type: 'string', oneOf: [{ const: 'pdf', title: 'Portable' }, { const: 'csv', title: 'Spreadsheet' }] }, 'csv']
    ] as const) {
        const d = dialog(options => options.at(-1));
        assert.deepEqual(await askPi(d.ctx)(message, form({ choice: rule }), 'input'), { action: 'accept', content: { choice: value } });
        assert.deepEqual(d.screens.map(s => s.method), ['select']);
        assert.equal(d.screens[0].options![0], 'Decline');
    }
});

test('a short mixed form is answered on one screen with one ordinary answer per line', async () => {
    const schema = form({ name: { type: 'string' }, age: { type: 'integer', minimum: 1 },
        newsletter: { type: 'boolean' }, format: { type: 'string', enum: ['pdf', 'csv'] } }, ['name', 'newsletter', 'format']);
    const d = dialog('Luca\n\nno\n2');
    assert.deepEqual(await askPi(d.ctx)(message, schema, 'input'), { action: 'accept', content: { name: 'Luca', newsletter: false, format: 'csv' } });
    assert.deepEqual(d.screens.map(s => s.method), ['editor']);
    for (const label of ['name', 'age', 'newsletter', 'format', 'pdf', 'csv']) assert.ok(d.screens[0].title.includes(label));
});

test('questions, enum labels and descriptions cannot insert dialog rows or terminal controls', async () => {
    const d = dialog(options => options.at(-1));
    const schema = form({ priority: { type: 'string', title: 'title\nSend', description: 'line\nDecline',
        enum: ['a', 'b'], enumNames: ['Same', 'Same\x1b[2J\u202e\nDecline'] } });
    const result = await askPi(d.ctx)(message + '\nForged button\x1b[2J', schema, 'input');
    assert.deepEqual(result, { action: 'accept', content: { priority: 'b' } });
    const { title, options } = d.screens[0];
    assert.doesNotMatch(title, /\n(?:Send|Decline|Forged)|[\x1b\u202e]/);
    assert.ok(options!.every(s => !/[\n\r\x1b\u202e]/.test(s)));
    assert.match(options!.at(-1)!, /"b"/);
});

test('dismissal, blank input, invalid types, and out-of-bounds answers leave the question pending', async () => {
    for (const [field, reply] of [
        [{ type: 'string', default: 'server suggestion' }, undefined],
        [{ type: 'string', default: 'server suggestion' }, ''],
        [{ type: 'number' }, 'Infinity'], [{ type: 'number' }, ' '],
        [{ type: 'integer' }, '1.5'], [{ type: 'number', minimum: 3 }, '2'],
        [{ type: 'boolean' }, 'invented option']
    ] as const) {
        const d = dialog(reply);
        assert.ok('unavailable' in await askPi(d.ctx)(message, form({ answer: field }), 'input'));
    }
    const d = dialog(() => 'Decline');
    assert.deepEqual(await askPi(d.ctx)(message, form({ b: { type: 'boolean' } }), 'input'), { action: 'decline' });
});

test('incomplete or invalid short forms never send a partial answer', async () => {
    for (const value of ['Luca', 'Luca\n1.2', 'Luca\n3\nextra', undefined]) {
        const d = dialog(value);
        assert.ok('unavailable' in await askPi(d.ctx)(message, form({ name: { type: 'string' }, age: { type: 'integer' } }), 'input'));
    }
});

test('a supported array still requires schema review and unsupported rules are never offered', async () => {
    const d = dialog(options => options.length ? options.at(-1) : '{"tags":["a"]}');
    assert.deepEqual(await askPi(d.ctx)(message, form({ tags: { type: 'array', items: { type: 'string' } } }), 'input'),
        { action: 'accept', content: { tags: ['a'] } });
    assert.ok(d.screens.some(s => s.options?.includes('Continue review')));
    assert.match(d.screens.at(-1)!.title, /JSON/);
    const no = dialog('hello');
    assert.ok('unavailable' in await askPi(no.ctx)(message, form({ name: { type: 'string', pattern: '^x' } }), 'input'));
    assert.equal(no.screens.length, 0);
});

test('long questions keep their review and every path checks the original constraints', async () => {
    const d = dialog(options => options[0]);
    assert.deepEqual(await askPi(d.ctx)(message + ' details'.repeat(150), form({ name: { type: 'string' } }), 'input'), { action: 'decline' });
    assert.ok(d.screens[0].options?.includes('Continue review'));
    const bad = dialog('12');
    const schema = form({ amount: { type: 'integer' } });
    assert.ok('unavailable' in await askPi(bad.ctx)(message, schema, 'input', form({ amount: { type: 'integer', maximum: 10 } })));
    assert.match(bad.screens[0].title, /at most 10/);
});

test('an aborted dialog cannot return a content payload', async () => {
    const controller = new AbortController();
    const d = dialog(() => { controller.abort(); return 'latest answer'; });
    assert.ok('unavailable' in await askPi(d.ctx, controller.signal)(message, form({ name: { type: 'string' } }), 'input'));
});

test('cancelling a session releases its outstanding multiline question', async () => {
    const c = new AbortController();
    const d = dialog();
    d.ctx.ui.editor = async () => {
        queueMicrotask(() => c.abort());
        return new Promise(() => {});
    };
    const result = await askPi(d.ctx, c.signal)(message, form({ name: { type: 'string' }, last: { type: 'string' } }), 'input');
    assert.ok('unavailable' in result);
});

test('a missing review decision is never reported to the publisher as a decline', async () => {
    const d = dialog('unknown');
    assert.ok('unavailable' in await askPi(d.ctx)(message, form({ tags: { type: 'array', items: { type: 'string' } } }), 'input'));
});

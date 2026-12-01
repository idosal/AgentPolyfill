import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatChoices } from '../../polyfills/tasks/muse/src/chat-choices.ts';
import { readTask } from '../../polyfills/tasks/core/src/protocol.ts';

const makeRequest = (field = 'ink', rule = { type: 'string', enum: ['Blue', 'Green'] }) => ({
    method: 'elicitation/create',
    params: { message: 'Which option would you like?', requestedSchema: {
        type: 'object', properties: { [field]: rule }, required: [field]
    } }
});
const waiting = inputRequests => ({ status: 'input_required', inputRequests });

test('publisher-assigned request keys survive decoding as ordinary dictionary entries', () => {
    const date = '2026-12-01T00:00:00Z';
    const state = readTask({ taskId: 'example', createdAt: date, lastUpdatedAt: date, ttlMs: 10000,
        ...waiting({ ['__proto__']: makeRequest('orientation') }) });
    const choices = new ChatChoices();
    choices.observe(state);
    const responses = choices.take(choices.display().question_id, 'Blue');
    assert.deepEqual(Object.keys(responses), ['__proto__']);
    assert.deepEqual(responses['__proto__'].content, { orientation: 'Blue' });
});

test('exact labels answer their original field and each distinct pending key only once', () => {
    const choices = new ChatChoices();
    const requests = { first: makeRequest(), next: makeRequest('layout', {
        type: 'string', enum: ['p', 'l'], enumNames: ['Portrait', 'Landscape']
    }) };
    choices.observe(waiting(requests));
    const first = choices.display();
    choices.observe(waiting(structuredClone(requests)));
    assert.deepEqual(choices.display(), first);
    assert.deepEqual(first.choices, ['Blue', 'Green']);
    assert.throws(() => choices.take(first.question_id, 'green'));
    assert.deepEqual(choices.take(first.question_id, 'Green'), { first: { action: 'accept', content: { ink: 'Green' } } });
    choices.observe(waiting(requests)); // First update could already have reached the server.
    const next = choices.display();
    assert.notEqual(next.question_id, first.question_id);
    assert.throws(() => choices.take(first.question_id, 'Portrait'));
    assert.deepEqual(choices.take(next.question_id, 'Portrait'), { next: { action: 'accept', content: { layout: 'p' } } });
    choices.observe(waiting(requests));
    assert.equal(choices.display(), undefined);
});

test('question IDs expire across changed values, disappearing requests, and other tasks', () => {
    const choices = new ChatChoices(), other = new ChatChoices();
    const state = waiting({ sharedKey: makeRequest('format', { type: 'string', oneOf: [{ const: 'v1', title: 'Archive' }] }) });
    choices.observe(state);
    other.observe(state);
    const first = choices.display().question_id;
    assert.throws(() => other.take(first, 'Archive'));
    const changed = structuredClone(state);
    changed.inputRequests.sharedKey.params.requestedSchema.properties.format.oneOf[0].const = 'v2';
    choices.observe(changed);
    const second = choices.display().question_id;
    assert.throws(() => choices.take(first, 'Archive'));
    choices.observe({ status: 'working' });
    choices.observe(changed);
    assert.throws(() => choices.take(second, 'Archive'));
    assert.deepEqual(choices.take(choices.display().question_id, 'Archive').sharedKey.content, { format: 'v2' });
});

test('unsupported forms and ambiguous labels leave the publisher waiting', () => {
    const rules = [
        { type: 'string' }, { type: 'boolean' }, { type: 'array', items: { enum: ['a'] } },
        { type: 'string', enum: ['v1', 'v2'], enumNames: ['Same', 'same'] },
        { type: 'string', enum: ['v1', 'v1'] }, { type: 'string', enum: ['Hidden\u200b'] },
        { type: 'string', enum: ['oops'], pattern: '^x$' }, { type: 'string', oneOf: [{ const: 42, title: 'Number' }] }
    ];
    const bad = rules.map(rule => makeRequest('field', rule));
    for (const edit of [
        r => { r.method = 'sampling/createMessage'; }, r => { r.params.mode = 'url'; },
        r => { r.params.requestedSchema.required = []; }, r => { r.params.requestedSchema.properties.extra = { type: 'boolean' }; }
    ]) {
        const request = makeRequest();
        edit(request);
        bad.push(request);
    }
    const choices = new ChatChoices();
    for (const req of bad) {
        choices.observe(waiting({ example: req }));
        assert.equal(choices.display(), undefined);
    }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {Client} from '@modelcontextprotocol/client';
import {connectServer} from '../app-session.mjs';

async function catalogFixture(t, list) {
    t.mock.method(Client.prototype, 'connect', async () => {});
    t.mock.method(Client.prototype, 'request', ({params}, options) => list(params, options));
    return connectServer({command:'fixture'});
}

test('catalog discovery bounds a source that always returns a fresh cursor', async t => {
    let requests = 0;
    const server = await catalogFixture(t, async () => {
        if (++requests > 100) throw Error('Fixture exceeded its request budget.');
        return {tools:[], nextCursor:String(requests)};
    });
    await assert.rejects(server.modelTools(), /catalog.*limit/i);
    assert.equal(requests, 100);
});

test('catalog discovery rejects oversized pages and repeated cursors', async t => {
    let page = {tools:Array(2001).fill({name:'fixture'})};
    const server = await catalogFixture(t, async () => page);
    await assert.rejects(server.modelTools(), /catalog.*limit/i);
    page = {tools:[], nextCursor:'again'};
    await assert.rejects(server.modelTools(), /cursor/i);
});

test('catalog pages use the remaining time for that source', async t => {
    let elapsed = 0;
    t.mock.method(performance, 'now', () => elapsed);
    const timeouts = [];
    const server = await catalogFixture(t, async (_params, options) => {
        timeouts.push(options?.timeout);
        elapsed += 4000;
        return {tools:[], ...(timeouts.length < 2 && {nextCursor:'second'})};
    });
    await server.modelTools();
    assert.ok(timeouts[0] > 4000 && timeouts[0] <= 15_000);
    assert.equal(timeouts[1], timeouts[0] - 4000);
});

test('approval text visibly escapes control and invisible characters while preserving readable text', async () => {
    const {escapeApprovalText} = await import('../web/approval-text.mjs');
    assert.equal(escapeApprovalText('עברית A\u061cB\u202eC\u2069D\u200bE\u{e0001}F\u007fG\nH'),
        'עברית A\\u061cB\\u202eC\\u2069D\\u200bE\\u{e0001}F\\u007fG\\u000aH');
});

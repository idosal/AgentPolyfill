import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { TasksConnection } from '../../core/src/connection.ts';
import { TaskSubscriptions } from '../../core/src/subscriptions.ts';
import { TASKS_EXTENSION } from '../../core/src/protocol.ts';

const stamp = new Date().toISOString();
const task = { taskId: 'same', status: 'completed', createdAt: stamp, lastUpdatedAt: stamp, ttlMs: 60000, result: { content: [] } };
const meta = (id: string) => ({ 'io.modelcontextprotocol/subscriptionId': id });
const ack = (id: string, taskIds = ['same']) => ({
    jsonrpc: '2.0', method: 'notifications/subscriptions/acknowledged', params: { _meta: meta(id), notifications: { taskIds } }
});
const push = (id: string, fields: object = {}) => ({
    jsonrpc: '2.0', method: 'notifications/tasks', params: { _meta: meta(id), ...task, ...fields }
});
function setup() {
    const sent: { id: string; method: string; params: { requestId: string } }[] = [];
    const streams = new TaskSubscriptions({ send: async (message: typeof sent[number]) => { sent.push(message); } } as never, false);
    let updates = 0, drops = 0;
    function listen() {
        const stream = streams.listen('same', {}, () => updates++, () => drops++)!;
        return { stream, id: sent.at(-1)!.id };
    }
    return { streams, sent, listen, counts: () => [updates, drops] };
}

test('a notification needs its own exact acknowledgement, subscription and task ID', () => {
    const { streams, counts, listen, sent } = setup();
    assert.equal(streams.receive(ack('listen:0')), false, 'catalog ack belongs to SDK');
    const a = listen(), b = listen();
    streams.receive(ack(a.id));
    streams.receive(push(b.id)); // before ack
    streams.receive(ack(b.id));
    streams.receive(push(a.id, { taskId: 'other' }));
    streams.receive(push(b.id));
    assert.deepEqual(counts(), [0, 2]);
    for (const ids of [[], ['other'], ['same', 'extra']]) {
        const c = listen();
        streams.receive(ack(c.id, ids));
        streams.receive(push(c.id));
    }
    const d = listen();
    streams.receive(ack(d.id));
    streams.receive(push(d.id, { result: null }));
    assert.deepEqual(counts(), [0, 6]);
    assert.equal(sent.filter(m => m.method === 'notifications/cancelled').length, 6);
});

test('a closed stream ignores late data and cannot cancel a task or another stream', () => {
    const { streams, counts, listen, sent } = setup();
    const a = listen(), b = listen();
    streams.receive(ack(a.id));
    streams.receive(ack(b.id));
    a.stream.close();
    a.stream.close();
    assert.equal(sent.at(-1)!.params.requestId, a.id);
    streams.receive(push(a.id));
    streams.receive(push(b.id));
    assert.deepEqual(counts(), [1, 0]);
    streams.shutdown();
    streams.receive(push(b.id));
    assert.deepEqual(counts(), [1, 1]);
    assert.equal(sent.length, 3);
});

test('bounded streams release their slots on timeout and stop probing unsupported connections', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { streams, sent, listen, counts } = setup();
    const open = Array.from({ length: 32 }, listen);
    assert.equal(listen().stream, undefined);
    assert.equal(sent.length, 32);
    streams.receive(ack(open[0]!.id));
    t.mock.timers.tick(5000);
    assert.deepEqual(counts(), [0, 31]);
    assert.ok(open[0]!.stream.acknowledged);
    const next = listen();
    assert.ok(next.stream);
    streams.receive({ jsonrpc: '2.0', id: next.id, error: { code: -32601, message: 'unsupported' } });
    assert.equal(listen().stream, undefined);
    streams.shutdown();
});

test('HTTP negotiates Tasks, reads an acknowledged SSE update and closes by aborting the stream', async t => {
    const methods: string[] = [];
    let signal: AbortSignal | undefined;
    const client = new TasksConnection('local', { url: 'https://tasks.invalid/mcp' }, { name: 'test', version: '1' });
    const original = globalThis.fetch;
    t.after(async () => { await client.close(); globalThis.fetch = original; });
    globalThis.fetch = async (_url, options) => {
        const { id, method, params } = JSON.parse(String(options?.body));
        methods.push(method);
        const base = { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'local', version: '1' } } };
        if (method === 'server/discover') return Response.json({ jsonrpc: '2.0', id, result: {
            ...base, supportedVersions: ['2026-07-28'], capabilities: { tools: {}, extensions: { [TASKS_EXTENSION]: {} } }, ttlMs: 0, cacheScope: 'private'
        } });
        assert.equal(method, 'subscriptions/listen');
        assert.deepEqual(params.notifications, { taskIds: ['same'] });
        assert.deepEqual(params._meta['io.modelcontextprotocol/clientCapabilities'].extensions[TASKS_EXTENSION], {});
        signal = options?.signal ?? undefined;
        const stream = new ReadableStream({ start(c) {
            for (const value of [ack(id), push(id)]) c.enqueue(new TextEncoder().encode('event: message\ndata: ' + JSON.stringify(value) + '\n\n'));
            signal?.addEventListener('abort', () => c.close(), { once: true });
        } });
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    };
    await client.connect(2000);
    const seen: string[] = [];
    const handle = client.listenTask('same', status => seen.push(status.status), () => seen.push('closed'));
    for (let i = 0; i < 100 && !seen.length; i++) await sleep(10);
    assert.deepEqual(seen, ['completed']);
    assert.ok(handle?.acknowledged);
    handle.close();
    assert.ok(signal?.aborted);
    assert.deepEqual(methods, ['server/discover', 'subscriptions/listen']);
});

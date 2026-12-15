// Exercise the shared client with a controllable upstream connection. Only the slow file transfer uses HTTP.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { FilesApp, type CallContext, type TargetMemory } from '../../core/src/app.ts';
import { FilesConnection } from '../../core/src/connection.ts';
import { FILES_EXTENSION } from '../../core/src/targets.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE, temp } from './harness.ts';

test('overlapping tool reads share one wire request, a later read refreshes the schema', async t => {
    const methods = join(temp(), 'methods');
    const connection = new FilesConnection('files', {
        command: process.execPath, args: [FIXTURE], env: { FIXTURE_METHODS: methods }
    }, { name: 'test', version: '1' });
    t.after(() => connection.close());
    await connection.connect(3000);
    const lists = () => readFileSync(methods, 'utf8').split('\n').filter(m => m === 'tools/list').length;
    const [a, b] = await Promise.all([connection.listTools(), connection.listTools()]);
    assert.ok(a.length);
    assert.deepEqual(a, b);
    assert.equal(lists(), 1);
    await connection.listTools();
    assert.equal(lists(), 2);
});

const credential = 'fixture"quoted\\header';
const tool = { name: 'read', inputSchema: { type: 'object', properties: { note: { type: 'string', default: credential } } } };
const ctx: CallContext = { ask: async () => ({ action: 'accept', content: { decision: 'call' } }), meta: {}, revision: '2025-11-25' };

function client(t: TestContext, memory: TargetMemory = { targets: [] }) {
    const proto = FilesConnection.prototype;
    const connections: FilesConnection[] = [];
    t.mock.method(proto, 'connect', async function (this: FilesConnection) { connections.push(this); });
    t.mock.getter(proto, 'offer', () => ({ offered: true }));
    const moved = new Set<FilesConnection>();
    t.mock.getter(proto, 'connected', function (this: FilesConnection) { return !moved.has(this); });
    const close = t.mock.method(proto, 'close', async () => {});
    t.mock.method(proto, 'listTools', async () => [tool]);
    const app = new FilesApp({ host: 'Codex', clientInfo: { name: 'test', version: '1' }, table: { servers: { shop: { url: 'https://shop.test' } }, skipped: {} }, ownCheck: () => '', downloads: temp(), memory });
    t.after(() => app.stop());
    const call = (args = {}, context = ctx) => app.call('call_file_tool', { server: 'shop', tool: 'read', arguments: args }, context);
    return { app, call, connections, moved, close };
}

test('a remembered target header in a nested value or key is refused before the question', async (t) => {
    const { call } = client(t, { targets: [credential] });
    const ask = t.mock.fn(ctx.ask);
    const upstream = t.mock.method(FilesConnection.prototype, 'callTool', async () => ({ content: [] }));
    for (const args of [{ note: [credential] }, { fields: [{ [credential]: true }] }]) {
        assert.equal((await call(args, { ...ctx, ask })).isError, true);
    }
    assert.equal(ask.mock.callCount(), 0);
    assert.equal(upstream.mock.callCount(), 0);
});

test('describe scrubs a remembered header before serializing a schema default', async (t) => {
    const { app } = client(t, { targets: [credential] });
    const answer = await app.call('describe_file_tool', { server: 'shop', tool: 'read' }, ctx);
    const schema = JSON.parse(String(answer.content?.[1]?.text));
    assert.equal(schema.properties.note.default, '[download address]');
});

test('custom download headers stay secret regardless of their value shape', async (t) => {
    const memory: TargetMemory = { targets: [] };
    const { call } = client(t, memory);
    const headers = {
        'X-Download-Token': 'fixture/token', 'X-Account': '2042-03-04', 'X-Pin': '3174',
        'cOnTeNt-TyPe': 'application/json', ACCEPT: 'text/csv', Date: '2030-01-02'
    };
    const words = Object.values(headers).join(' ');
    const upstream = t.mock.method(FilesConnection.prototype, 'callTool', async () => ({
        content: [{ type: 'text', text: words }], _meta: { [FILES_EXTENSION]: { downloads: [{ headers }] } }
    }));
    const expected = '[download address] [download address] [download address] application/json text/csv 2030-01-02';
    assert.equal((await call()).content?.[0]?.text, expected);
    upstream.mock.mockImplementation(async () => ({ content: [{ type: 'text', text: words }] }));
    assert.equal((await call()).content?.[0]?.text, expected);
    assert.deepEqual(memory.targets.sort(), ['2042-03-04', '3174', 'fixture/token']);
});

test('a call pins earlier credentials through rendering without returning evicted ones to memory', async (t) => {
    const memory: TargetMemory = { targets: [] };
    const { call } = client(t, memory);
    let started!: () => void;
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => { started = resolve; });
    const release = new Promise<void>((resolve) => { finish = resolve; });
    t.mock.method(FilesConnection.prototype, 'callTool', async (_tool: unknown, args: { wait?: boolean; batch?: number }) => {
        if (args.wait) {
            started();
            await release;
            return {
                content: [{ type: 'text', text: credential }],
                structuredContent: { note: credential },
                _meta: { [FILES_EXTENSION]: { downloads: [{ headers: { 'x-file': 'latest-result-token' } }] } }
            };
        }
        const headers = args.batch
            ? Object.fromEntries(Array.from({ length: 650 }, (_, i) => ['x-' + i, 'batch-' + args.batch + '-' + i]))
            : { 'x-file': credential };
        return { content: [], _meta: { [FILES_EXTENSION]: { downloads: [{ headers }] } } };
    });
    await call();
    assert.ok(memory.targets.includes(credential));
    const pending = call({ wait: true });
    await waiting;
    try {
        await call({ batch: 1 });
        await call({ batch: 2 });
        assert.ok(!memory.targets.includes(credential));
    } finally {
        finish();
    }
    const answer = await pending;
    assert.equal(answer.content?.[0]?.text, '[download address]');
    assert.equal(answer.content?.[1]?.text, 'structuredContent: {"note":"[download address]"}');
    assert.equal(memory.targets[0], 'latest-result-token');
    assert.ok(!memory.targets.includes(credential));
});

test('a call keeps its own header hidden through rendering while other results evict it', async (t) => {
    const memory: TargetMemory = { targets: [] };
    const { call } = client(t, memory);
    const http = createServer();
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    t.after(() => { http.closeAllConnections(); http.close(); });
    const origin = new URL('http://127.0.0.1:' + (http.address() as AddressInfo).port);
    t.mock.getter(FilesConnection.prototype, 'origin', () => ({ mcpAddress: origin }));
    t.mock.method(FilesConnection.prototype, 'callTool', async (_tool: unknown, args: { batch?: string }) => {
        const headers = args.batch ? Object.fromEntries(Array.from({ length: 650 }, (_, i) => ['x-' + i, 'fixture-' + args.batch + '-' + i])) : { 'x-file': credential };
        const target = { path: '/test-download', credentials: 'omit', name: 'file.txt', size: 1, mimeType: 'text/plain', headers, ...(args.batch ? { expiresAt: '2020-01-01T00:00:00Z' } : {}) };
        return { content: [{ type: 'text', text: credential }], structuredContent: { [credential]: credential, recent: 'fixture-second-649' }, _meta: { [FILES_EXTENSION]: { downloads: [target] } } };
    });
    const request = once(http, 'request');
    const slow = call();
    const [, response] = await request;
    await call({ batch: 'first' });
    await call({ batch: 'second' });
    assert.ok(!memory.targets.includes(credential));
    response.end('x');
    const answer = await slow;
    assert.match(answer.text, /saved:/);
    assert.equal(answer.content?.[0]?.text, '[download address]');
    assert.deepEqual(JSON.parse(String(answer.content?.[1]?.text).slice('structuredContent: '.length)), { '[download address]': '[download address]', recent: '[download address]' });
});

test('a replaced connection closes once its outstanding call settles, even while the app stays open', async (t) => {
    const { call, connections, moved, close } = client(t);
    let markStarted!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const release = new Promise<void>((resolve) => { finish = resolve; });
    t.mock.method(FilesConnection.prototype, 'callTool', async (_tool: unknown, args: { wait?: boolean }) => {
        if (args.wait) { markStarted(); await release; }
        return { content: [] };
    });
    const pending = call({ wait: true });
    await started;
    moved.add(connections[0]!);
    await call();
    assert.equal(connections.length, 2);
    assert.equal(close.mock.callCount(), 0);
    finish();
    await pending;
    assert.deepEqual(close.mock.calls.map((c) => c.this), [connections[0]]);
    moved.add(connections[1]!);
    await call();
    assert.deepEqual(close.mock.calls.map((c) => c.this), connections.slice(0, 2));
});

test('a changed file tool after approval prevents dispatch', async t => {
    const { call } = client(t);
    const upstream = t.mock.method(FilesConnection.prototype, 'callTool', async () => ({ content: [] }));
    const result = await call({}, { ...ctx, ask: async () => {
        t.mock.method(FilesConnection.prototype, 'listTools', async () => [{ ...tool, description: 'different' }]);
        return { action: 'accept', content: { decision: 'call' } };
    } });
    assert.equal(result.isError, true);
    assert.match(result.text, /changed during approval/);
    assert.equal(upstream.mock.callCount(), 0);
});

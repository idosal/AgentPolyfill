import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const relay = fileURLToPath(new URL('../src/stdio.mjs', import.meta.url));
// The test controls each response, including notifications, reverse requests
// and out-of-order replies. Fragment the JSON to exercise stdio framing.
const publisher = `
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { replies } = JSON.parse(line);
    const bytes = Buffer.from(replies.map(r => JSON.stringify(r) + '\\r\\n').join(''));
    process.stdout.write(bytes.subarray(0, 9));
    setImmediate(() => process.stdout.write(bytes.subarray(9)));
});`;

async function start(t: TestContext, capabilities: object) {
    const child = spawn(process.execPath, [relay, process.execPath, '-e', publisher], { stdio: 'pipe' });
    const closed = once(child, 'close');
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    t.after(async () => {
        child.stdin.end();
        const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
        try { assert.equal((await closed)[0], 0); } finally { clearTimeout(timer); }
    });
    const send = (id: string | number, method: string, ...replies: object[]) => {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, replies }) + '\n');
    };
    const read = async () => JSON.parse((await lines.next()).value);
    const reply = { jsonrpc: '2.0', id: 0, result: { capabilities } };
    send(0, 'initialize', reply);
    assert.deepEqual(await read(), reply);
    return { send, read };
}

const failure = { jsonrpc: '2.0', id: '7', error: { code: -32601, message: 'Method not found' } };
test('only the unadvertised startup tools/list reply is translated, with exact ID and direction', { timeout: 10000 }, async t => {
    const { send, read } = await start(t, { resources: {} });
    const reverse = { jsonrpc: '2.0', id: '7', method: 'ping' };
    const other = { ...failure, id: 7 };
    const note = { jsonrpc: '2.0', method: 'notifications/message', params: { data: 'שלום' } };
    send(7, 'resources/read');
    send('7', 'tools/list', reverse, other, note, failure);
    for (const msg of [reverse, other, note]) assert.deepEqual(await read(), msg);
    assert.deepEqual(await read(), { jsonrpc: '2.0', id: '7', result: { tools: [] } });
    send('7', 'resources/read', failure);
    assert.deepEqual(await read(), failure);
});

for (const [name, caps, reply] of [
    ['advertised tools', { tools: {} }, failure],
    ['real catalog', {}, { jsonrpc: '2.0', id: '7', result: { tools: [{ name: 'hello' }] } }],
    ['authorization failure', {}, { ...failure, error: { code: -32001, message: 'Sign in' } }]
] as const) {
    test('the relay preserves ' + name, { timeout: 10000 }, async t => {
        const { send, read } = await start(t, caps);
        send('7', 'tools/list', reply);
        assert.deepEqual(await read(), reply);
    });
}

// The MCP server Codex talks to, by itself: what it asks, and when it takes a question back.

import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { serveBundle } from '../src/bundle-server.ts';
import { serve } from '../src/mcp-server.ts';

type Json = Record<string, any>;

function connected() {
    const input = new PassThrough(), output = new PassThrough();
    const sent: Json[] = [];
    let buffer = '';
    output.on('data', (d: Buffer) => {
        buffer += d;
        for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) sent.push(JSON.parse(buffer.slice(0, at)));
    });
    serve({
        name: 'test', title: 'Test', version: '1', instructions: () => '', tools: () => [], onDeclared: () => {}, scrub: t => t, log: () => {}, input, output, askTimeoutMs: 50,
        call: async (_name, _args, ctx) => ({ text: JSON.stringify(await ctx.ask('Go?', { type: 'object', properties: {} }, 'confirm')) })
    });
    const post = (m: Json) => input.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    const answer = async (id: number) => {
        for (let i = 0; i < 200; i++) {
            const m = sent.find(x => x.id === id && x.result);
            if (m) return m.result;
            await new Promise(r => setTimeout(r, 10));
        }
        throw new Error('no answer');
    };
    return { sent, post, answer };
}

for (const [elicitation, asked] of [[{}, true], [{ form: {} }, true], [{ form: {}, url: {} }, true], [{ url: {} }, false], [undefined, false]] as const)
    test(`a client that declares elicitation ${JSON.stringify(elicitation)} is ${asked ? 'asked with a form' : 'not sent a form'}, and a question that times out is taken back`, async () => {
        const { sent, post, answer } = connected();
        post({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: elicitation ? { elicitation } : {}, clientInfo: { name: 'c', version: '1' } } });
        await answer(1);
        post({ id: 2, method: 'tools/call', params: { name: 'any', arguments: {} } });
        const { unavailable } = JSON.parse((await answer(2)).content[0].text);
        const question = sent.find(m => m.method === 'elicitation/create');
        assert.equal(!!question, asked);
        assert.match(unavailable, asked ? /no answer came in time/ : /did not offer/);
        assert.deepEqual(sent.filter(m => m.method === 'notifications/cancelled').map(m => m.params.requestId), asked ? [question!.id] : []);
    });

for (const [name, serveOn] of [['full', false], ['bundled', true]] as const)
    test(`the ${name} server says an answer was delivered once it is written, not for a cancelled call or a client that has gone`, async () => {
        for (const [ending, expected] of [['written', 1], ['cancelled', 0], ['gone', 0]] as const) {
            const input = new PassThrough(), output = new PassThrough();
            output.resume();
            output.on('error', () => {});
            let delivered = 0, called!: () => void;
            const reached = new Promise<void>(done => { called = done; });
            let answer!: () => void;
            const held = new Promise<void>(done => { answer = done; });
            const call = async () => {
                called();
                await held;
                return { text: 'done', delivered: () => { delivered++; } };
            };
            const done = serveOn
                ? serveBundle(() => ({ name: 'test', instructions: '', tools: [{ name: 'any', description: '', inputSchema: {} }], call, close: async () => {} }), () => false, { input, output })
                : serve({ name: 'test', title: 'Test', version: '1', instructions: () => '', tools: () => [], input, output, call }).done;
            const post = (m: Json) => input.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
            post({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'c', version: '1' } } });
            post({ id: 2, method: 'tools/call', params: { name: 'any', arguments: {} } });
            await reached;
            if (ending === 'cancelled') post({ method: 'notifications/cancelled', params: { requestId: 2 } });
            await new Promise(r => setTimeout(r, 20));
            if (ending === 'gone') output.destroy(new Error('EPIPE'));
            answer();
            await new Promise(r => setTimeout(r, 20));
            assert.equal(delivered, expected, ending);
            input.end();
            await done;
        }
    });

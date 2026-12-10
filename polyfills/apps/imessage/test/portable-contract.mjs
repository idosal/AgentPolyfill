// Protocol-level acceptance for hosts where a signed-in product session is unavailable.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { agentRequest } from '../agent-client.mjs';

const [host, socket, sqlite, tool, caption, app = 'budget', jsonArgs = '{}'] = process.argv.slice(2);
const toolArgs = JSON.parse(jsonArgs);
const prompt = 'Show my ' + app + '.';
function connector() {
    const client = new Client({name: 'imessage-contract', version: '1'});
    return client.connect(new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL('../host-channel.mjs', import.meta.url)), socket, host],
    })).then(() => client);
}
async function grokShell() {
    const control = join(dirname(socket), 'bot.sock');
    const cli = fileURLToPath(new URL('../grok-session.mjs', import.meta.url));
    const upstream = fileURLToPath(new URL('../host-channel.mjs', import.meta.url));
    const listener = spawn(process.execPath, [cli, 'serve', control, process.execPath, upstream, socket, host],
        {stdio: ['ignore', 'pipe', 'inherit']});
    const ended = once(listener, 'exit');
    try {
        await Promise.race([once(listener.stdout, 'data'), ended.then(() => {throw Error('Shell bridge closed');})]);
        async function run(mode, input = {}) {
            const proc = spawn(process.execPath, [cli, mode, control]);
            const exit = once(proc, 'exit');
            proc.stdin.end(JSON.stringify(input));
            let out = '';
            for await (const bytes of proc.stdout) out += bytes;
            const [status] = await exit;
            const result = JSON.parse(out);
            assert.equal(status, result.isError ? 1 : 0);
            return result;
        }
        return {callTool: input => run('call', input), listTools: () => run('list'),
            close: async () => { listener.kill(); await ended; }};
    } catch (error) {
        listener.kill();
        throw error;
    }
}
const first = host === 'grok-bot' ? await grokShell() : await connector();
const second = await connector();
const db = new DatabaseSync(sqlite);
function value(reply) {
    assert.ok(!reply.isError, 'The connector declined the expected operation.');
    return JSON.parse(reply.content[0].text);
}
const call = (client, name, args) => client.callTool({name, arguments: args});
try {
    await assert.rejects(agentRequest(socket, '/catalog', {}));
    const { grant } = value(await call(first, 'imessage_pair', {code: readFileSync(0, 'utf8').trim()}));
    assert.ok((await call(second, 'imessage_receive', {grant})).isError);
    const row = db.prepare("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)")
        .run(randomUUID(), prompt, (Date.now() - 978307200000) * 1e6);
    db.prepare('INSERT INTO chat_message_join VALUES(1,?)').run(row.lastInsertRowid);
    let incoming;
    for (let i = 0; i < 40; i++) {
        incoming = value(await call(first, 'imessage_receive', {grant}));
        if (incoming.message) break;
        await delay(200);
    }
    assert.equal(incoming.text, prompt);
    const turn = {grant, message: incoming.message};
    // Direct callers may know a tool name before they enumerate the catalog.
    const missingEnvelope = await call(first, 'app_' + tool, {});
    assert.equal(missingEnvelope.isError, true);
    assert.match(missingEnvelope.content[0].text, /app tool did not run/i);
    assert.ok(!(await call(first, 'app_' + tool, {...turn, arguments: toolArgs})).isError);
    assert.ok((await first.listTools()).tools.some(t => t.name === 'app_' + tool));
    assert.equal(value(await call(first, 'imessage_reply', {...turn, text: caption})).status, 'submitted');
    assert.equal(value(await call(first, 'imessage_reply', {...turn, text: caption})).status, 'submitted');
    assert.deepEqual(value(await call(first,'imessage_delivery',turn)),{cards:['submitted']});
    assert.ok((await call(second,'imessage_delivery',turn)).isError);
    assert.ok((await call(first, 'app_' + tool, {...turn, arguments: toolArgs})).isError);
    console.log('PASS ' + host + ' MCP SDK transport: session isolation, original tool, final reply and retry.');
} finally {
    db.close();
    await Promise.all([first.close(), second.close()]);
}

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { DatabaseSync } from 'node:sqlite';
import { access, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { setApprovedContext } from './set-approved-context.mjs';
const [config, sqlite, mode] = process.argv.slice(2);
const app = process.env.MCP_TEST_APP || 'budget';
const prompt = 'Show my ' + app + '.';
const toolName = process.env.MCP_TEST_TOOL || (app === 'map' ? 'show-map' : 'get-budget-data');
const toolArgs = JSON.parse(process.env.MCP_TEST_TOOL_ARGS || '{}');
const c = new Client({ name: 'channel-test', version: '1' }, { capabilities: {} });
let incoming;
const notice = new Promise((r) => (incoming = r));
c.setNotificationHandler(
    z.object({
        method: z.literal('notifications/claude/channel'),
        params: z.object({ content: z.string(), meta: z.record(z.string(), z.string()) }),
    }),
    (m) => incoming(m),
);
async function awaitConfirmations() {
    const path = process.env.MCP_TEST_CONFIRMATION_READY;
    if (!path) return;
    let leaked = false;
    incoming = () => { leaked = true; };
    await writeFile(path, 'ready');
    for (;;) {
        try { await access(path + '.done'); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        await wait(100);
    }
    assert.equal(leaked, false, 'Confirmation must be consumed before Claude');
}

async function exerciseChannel() {
    assert.ok(c.getServerCapabilities().experimental['claude/channel']);
    const tool = (await c.listTools()).tools.find((t) => t.name === 'app_' + toolName);
    assert.ok(tool);
    const premature = await c.callTool({ name: tool.name, arguments: {} }).catch(() => ({ isError: true }));
    assert.ok(premature.isError);
    const db = new DatabaseSync(sqlite);
    function insertMessage(text) {
        const row = db
            .prepare('INSERT INTO message VALUES(?,?,?,?,?,?,?,?,?)')
            .run(
                randomUUID(),
                text,
                null,
                (Date.now() - 978307200000) * 1000000,
                0,
                0,
                'iMessage',
                1,
                null,
            );
        db.prepare('INSERT INTO chat_message_join VALUES(1,?)').run(row.lastInsertRowid);
    }
    insertMessage(prompt);
    const event = await Promise.race([
        notice,
        new Promise((_, rej) => {
            const t = setTimeout(() => rej(Error('No channel event')), 8000);
            t.unref();
        }),
    ]);
    assert.equal(event.params.content, prompt);
    const wrong = await c
        .callTool({ name: tool.name, arguments: { channel_message_id: 'other', arguments: {} } })
        .catch(() => ({ isError: true }));
    assert.ok(wrong.isError);
    const result = await c.callTool({
        name: tool.name,
        arguments: { channel_message_id: event.params.meta.message_id, arguments: toolArgs },
    });
    assert.ok(!result.isError);
    assert.ok(!result._meta && !result.structuredContent);
    if (mode === 'crash-before-reply') {
        const dir = process.env.MCP_TEST_BARRIER;
        await writeFile(join(dir,'tool-completed'), '');
        const until = Date.now()+15000;
        for (;;) {
            try { await access(join(dir,'broker-restored')); break; } catch (error) {
                if (error.code !== 'ENOENT' || Date.now() >= until) throw error;
                await wait(40);
            }
        }
    } else if (mode === 'native') {
        const arrived = new Promise(resolve => { incoming = resolve; });
        insertMessage('One more question.');
        const later = await Promise.race([arrived, new Promise((_, reject) =>
            setTimeout(() => reject(Error('Missing second channel event')), 8000).unref())]);
        assert.notEqual(later.params.meta.message_id, event.params.meta.message_id);
        const retried = await c.callTool({name: tool.name, arguments: {
            channel_message_id: event.params.meta.message_id, arguments: toolArgs,
        }});
        assert.deepEqual(retried, result);
    }
    if (mode === 'native' || mode === 'crash-before-reply') {
        const args = { chat_id: event.params.meta.chat_id, channel_message_id: event.params.meta.message_id,
            text: process.env.MCP_TEST_CAPTION || 'Claude prepared your ' + app + '.' };
        await assert.rejects(c.callTool({ name: 'reply', arguments: { ...args, channel_message_id: 'other' } }), /iMessage event/);
        for (let i = 0; i < 2; i++) {
            const sent = await c.callTool({ name: 'reply', arguments: args });
            assert.equal(sent.content[0].text, 'App reply submitted.');
        }
        const status = await c.callTool({name:'imessage_delivery',arguments:{channel_message_id:args.channel_message_id}});
        assert.deepEqual(JSON.parse(status.content[0].text),{cards:['submitted']});
        await assert.rejects(c.callTool({name:'imessage_delivery',arguments:{channel_message_id:'other'}}), /iMessage event/);
        if (process.env.MCP_TEST_PAIR_URL) {
            const marker = 'approved-claude-' + randomUUID();
            await setApprovedContext(marker);
            const next = new Promise(resolve => { incoming = resolve; });
            insertMessage('Continue.');
            const followup = await Promise.race([next, new Promise((_, reject) => {
                setTimeout(() => reject(Error('Missing follow-up channel event')), 10000).unref();
            })]);
            assert.equal(followup.params.content, 'Continue.');
            assert.equal(JSON.parse(followup.params.meta.mcp_app_context).content[0].text, marker);
            console.log('PASS latest approved app data attached to the next admitted Claude channel event.');
        }
    }
    db.close();
    console.log(
        'PASS original official iMessage channel admitted the fixture row; MCP tool returned public result.',
    );
}

try {
    await c.connect(
        new StdioClientTransport({
            command: process.execPath,
            args: [fileURLToPath(new URL('../claude-channel.mjs', import.meta.url)), config],
            stderr: 'inherit',
        }),
    );
    if (mode !== 'confirmation-only') await exerciseChannel();
    await awaitConfirmations();
} finally {
    await c.close();
}

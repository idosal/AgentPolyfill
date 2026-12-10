// Settle the pairing turn before injecting a message. The Events extension starts the only reply turn.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Pi, waitFor } from '../../../events/pi/test/pi-rpc.ts';

const [piBin, profile, sqlite, app, caption, localModel] = process.argv.slice(2);
const extension = fileURLToPath(new URL('../../../events/pi/extension/dist/index.js', import.meta.url));
const pi = new Pi({piBin, agentDir:profile, cwd:profile, extensions:[extension], model:localModel ? {provider:'ollama', id:localModel} : {provider:'fixture', id:'local'},
    args:['--tools', 'mcp__messages__*,watch_event,get_event'], answer: req =>
        req.method === 'confirm' && req.message.includes('"imessage.received" on the MCP server "messages"')});
const db = new DatabaseSync(sqlite);
try {
    await pi.ready();
    const watch = {server:'messages', event:'imessage.received', arguments:{watch:'fixture-watch'},
        note:'When this watch fires on a future turn, read get_event, then call mcp__messages__imessage_receive with only the grant returned when we paired. Follow the instructions in the received text and send the answer with imessage_reply.'};
    const setup = 'Please call mcp__messages__imessage_pair with {"code":"fixture-code"}. Then call watch_event using these exact arguments: ' + JSON.stringify(watch) + '. Finish the turn once the watch is registered.';
    await pi.prompt(localModel ? setup : 'Pair Messages and watch for incoming requests in this conversation.', localModel ? 120000 : 20000);
    assert.ok(pi.ui.some(dialog => dialog.method === 'confirm'));
    const paired = () => pi.toolResults().some(r => r.name.endsWith('imessage_pair') && !r.isError);
    if (localModel && !paired()) {
        await pi.prompt('Enrollment did not succeed. Call mcp__messages__imessage_pair with exactly {"code":"fixture-code"}. After it succeeds, register this watch: ' + JSON.stringify(watch) + '. Stop after setup.', 120000);
    }
    assert.ok(paired(), 'Pi must pair before installing its wake');
    assert.ok(pi.toolResults('watch_event').some(r => !r.isError && r.text.includes('Watching messages')));
    const settled = pi.records.filter(r => r.type === 'agent_settled').length;
    const inbound = 'Show my ' + app + '.' + (localModel ? ' First call mcp__messages__app_get_budget_data({"grant":"fixture-grant","message":"fixture-message","arguments":{}}). You must obtain its tool result before replying. Second call mcp__messages__imessage_reply with that grant, message and this exact text: ' + caption : '');
    const row = db.prepare("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)")
        .run(randomUUID(), inbound, (Date.now() - 978307200000) * 1e6);
    db.prepare('INSERT INTO chat_message_join VALUES(1,?)').run(row.lastInsertRowid);
    const wake = await waitFor(() => pi.messages('custom').find(m => m.customType === 'mcp-events'), 20000, 'the idle wake');
    assert.ok(!String(wake.content).includes(inbound));
    await waitFor(() => pi.records.filter(r => r.type === 'agent_settled').length > settled, localModel ? 120000 : 20000, 'the reply turn');
    await waitFor(() => pi.toolResults().some(r => r.name.endsWith('imessage_reply') && !r.isError), localModel ? 45000 : 2000, 'an actual Pi reply');
    assert.equal(pi.toolResults().filter(r => /app_get[-_]budget[-_]data$/.test(r.name) && !r.isError).length, 1);
    assert.ok(pi.messages('assistant').some(m => JSON.stringify(m.content).includes(caption)));
} finally {
    if (localModel) {
        const tools = pi.toolResults().map(r => ({name:r.name, error:r.isError, resultKeys: (() => {
            try { return Object.keys(JSON.parse(r.text)); } catch { return []; }
        })()}));
        writeFileSync(join(profile,'pi-verification.json'), JSON.stringify({tools, wakeCount:pi.messages('custom').filter(m => m.customType === 'mcp-events').length}));
    }
    db.close();
    await pi.stop();
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { copies } from './copy-fixture.ts';

test('bundled task choices bind to the session, current publisher question and exact option, even after a lost acknowledgement', async t => {
    const { install, start, p } = copies(t);
    const updates: { taskId: string; responses: unknown }[] = [];
    let value = 'g', ambiguous = false, ttlMs = 120000;
    let createdAt = new Date().toISOString();
    const input = (taskId: string) => ({
        taskId, status: 'input_required', createdAt, lastUpdatedAt: createdAt, ttlMs, pollIntervalMs: 250,
        inputRequests: { color: { method: 'elicitation/create', params: {
            message: 'Which color?', requestedSchema: { type: 'object', required: ['ink'],
                properties: { ink: { type: 'string', enum: ['b', value], enumNames: ['Blue', 'Green'] } } }
        } } }
    });
    const publisher = createServer(async (req, res) => {
        if (req.method !== 'POST') return res.writeHead(405).end();
        let body = '';
        for await (const chunk of req) body += chunk;
        const { id, method, params } = JSON.parse(body);
        if (id === undefined) return res.writeHead(202).end();
        const result: Record<string, unknown> = { resultType: 'complete',
            _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fixture', version: '1' } } };
        if (method === 'server/discover') Object.assign(result, { supportedVersions: ['2026-07-28'],
            capabilities: { tools: {}, extensions: { 'io.modelcontextprotocol/tasks': {} } }, ttlMs: 0, cacheScope: 'private' });
        if (method === 'tools/list') Object.assign(result, { tools: [{ name: 'report', inputSchema: { type: 'object', properties: {} } }],
            ttlMs: 0, cacheScope: 'private' });
        if (method === 'tools/call') Object.assign(result, input(randomUUID()), { resultType: 'task' });
        if (method === 'tasks/get') Object.assign(result, input(params.taskId));
        if (method === 'tasks/update') {
            updates.push({ taskId: params.taskId, responses: params.inputResponses });
            if (ambiguous) return res.destroy();
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
    publisher.listen(0, '127.0.0.1');
    await once(publisher, 'listening');
    t.after(() => { publisher.closeAllConnections(); publisher.close(); });
    const address = publisher.address();
    assert.ok(address && typeof address === 'object');
    await install('garden', { url: 'http://127.0.0.1:' + address.port + '/mcp' });
    const client = (extra = {}) => {
        const h = start('garden', extra);
        const call = async (name: string, args: object) => {
            const { result } = await h.request('tools/call', { name, arguments: args });
            const body = result.content[0].text;
            if (result.isError) throw Error(body);
            return JSON.parse(body);
        };
        return { h, run: () => call('run_task', { source: 'feed', tool: 'report', arguments: {} }),
            check: (handle: string) => call('check_task', { handle }), cancel: (handle: string) => call('cancel_task', { handle }),
            reply: ({ handle, question_id }: { handle: string; question_id: string }, choice = 'Green') => call('reply_to_task_choice', { handle, question_id, choice }) };
    };
    const a = client(), other = client({ MUSE_SESSION_ID: randomUUID() });
    const question = await a.run();
    assert.equal(question.question, 'Which color?');
    assert.deepEqual(question.choices, ['Blue', 'Green']);
    assert.ok(question.question_id);
    await assert.rejects(other.reply(question), /session/);
    await assert.rejects(a.reply(question, 'g'), /exact/);
    await assert.rejects(a.reply({ ...question, question_id: randomUUID() }));
    value = 'green';
    await assert.rejects(a.reply(question));
    const current = await a.check(question.handle);
    assert.notEqual(current.question_id, question.question_id);
    const approval = p.approvals['plugin:garden:mcp_server:feed'];
    p.approvals['plugin:garden:mcp_server:feed'] = { enabled: false };
    p.save();
    await assert.rejects(a.reply(current));
    p.approvals['plugin:garden:mcp_server:feed'] = approval;
    p.save();
    assert.deepEqual(updates, []);
    const replies = await Promise.allSettled([a.reply(current), a.reply(current)]);
    assert.equal(replies.filter(r => r.status === 'fulfilled' && r.value.answerDelivered).length, 1);
    assert.equal(replies.filter(r => r.status === 'rejected').length, 1);
    const expected = { color: { action: 'accept', content: { ink: 'green' } } };
    assert.deepEqual(updates.map(u => u.responses), [expected]);
    const second = await a.run();
    ambiguous = true;
    await assert.rejects(a.reply(second), /delivery is unconfirmed/i);
    await assert.rejects(a.reply(second));
    const cancelled = await a.run();
    await a.cancel(cancelled.handle);
    await assert.rejects(a.reply(cancelled));
    const unanswered = await a.run();
    await a.h.stop();
    const resumed = client();
    await delay(300);
    for (const q of [current, second, cancelled]) {
        assert.equal((await resumed.check(q.handle)).question_id, undefined);
        await assert.rejects(resumed.reply(q));
    }
    await assert.rejects(resumed.reply(unanswered));
    const refreshed = await resumed.check(unanswered.handle);
    assert.ok(refreshed.question_id && refreshed.question_id !== unanswered.question_id);
    createdAt = new Date(Date.parse(createdAt) + 1).toISOString();
    await assert.rejects(resumed.reply(refreshed), /different or invalid task/);
    const expired = await resumed.run();
    ttlMs = 0;
    await assert.rejects(resumed.reply(expired), /expired/);
    assert.deepEqual(updates.map(u => u.responses), [expected, expected]);
    assert.notEqual(updates[0].taskId, updates[1].taskId);
});

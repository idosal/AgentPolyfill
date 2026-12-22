import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { copies } from './copy-fixture.ts';
import { tmpdir } from 'node:os';
import { TextInbox } from '../src/text-inbox.ts';
import { ChatChoices } from '../src/chat-choices.ts';
import type { TaskState } from '../../core/src/protocol.ts';

test('a question with a character that shows as nothing is not offered, and one with a no-break space is', () => {
    const offered = (label: string) => {
        const choices = new ChatChoices();
        choices.observe({ status: 'input_required', inputRequests: { q: { method: 'elicitation/create', params: {
            message: 'Continuer\u00a0?', requestedSchema: { type: 'object', required: ['go'], properties: { go: { type: 'string', enum: ['y'], enumNames: [label] } } }
        } } } } as unknown as TaskState);
        return choices.display()?.choices;
    };
    assert.deepEqual(offered('Oui\u00a0!'), ['Oui\u00a0!']);
    for (const point of [0x200b, 0x2800, 0xfff9, 0x1d173]) assert.equal(offered(`Oui${String.fromCodePoint(point)}`), undefined, point.toString(16));
});

test('a text question says which format it takes, and an answer that misses it is not sent', t => {
    const base = mkdtempSync(join(tmpdir(), 'muse-typed-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const inbox = new TextInbox(base, randomUUID());
    const waiting = (format: string) => ({ status: 'input_required', inputRequests: { q: { method: 'elicitation/create', params: {
        message: 'When?', requestedSchema: { type: 'object', required: ['when'], properties: { when: { type: 'string', format } } }
    } } } }) as unknown as TaskState;
    const choices = new ChatChoices([], inbox);
    choices.observe(waiting('date'));
    const shown = choices.display()!;
    assert.equal('format' in shown && shown.format, 'a date, as 2026-03-31');
    const say = (value: string) => inbox.record(`answer ${shown.question_id} ${value}`);
    say('31 March');
    assert.throws(() => choices.takeText(shown.question_id), /enter a date, as 2026-03-31\./);
    say('2026-03-31');
    assert.deepEqual(choices.takeText(shown.question_id), { q: { action: 'accept', content: { when: '2026-03-31' } } });
    const other = new ChatChoices([], inbox);
    other.observe(waiting('hostname'));
    assert.equal(other.display(), undefined);
});

test('a text question stays open as long as its handle, also when the server extends that', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'typed-answer-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const inbox = new TextInbox(dir, 'session'), choices = new ChatChoices([], inbox);
    const state = { status: 'input_required', inputRequests: { q: { method: 'elicitation/create', params: { message: 'Name?',
        requestedSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } } } } as unknown as TaskState;
    choices.observe(state, Date.now() + 100);
    const { question_id } = choices.display()!;
    choices.observe(state, Date.now() + 60000);
    assert.equal(choices.display()!.question_id, question_id);
    await delay(150);
    assert.ok(inbox.record(`answer ${question_id} Ada`));
    // Another look at the task leaves what the person typed.
    choices.observe(state, Date.now() + 60000);
    assert.deepEqual(choices.takeText(question_id), { q: { action: 'accept', content: { name: 'Ada' } } });
});

test('the prompt receipt preserves the entire typed string until dispatch', t => {
    const base = mkdtempSync(join(tmpdir(), 'muse-typed-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const inbox = new TextInbox(base, randomUUID());
    const id = '0123456789ab';
    const value = 'A\0B\nC 🪴';
    inbox.offer(id, Date.now() + 60000);
    assert.ok(inbox.record('answer ' + id + ' ' + value));
    assert.equal(inbox.take(id), value);
    assert.equal(inbox.take(id), undefined);
});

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

test('a text answer comes from a matching Muse prompt and cannot be supplied or replayed by a tool caller', async t => {
    const { install, start, say, p } = copies(t);
    await install('garden');
    p.terminal(true);
    const h = start('garden');
    const call = async (name: string, args: object) => {
        const { result } = await h.request('tools/call', { name, arguments: args });
        if (result.isError) throw Error(result.content[0].text);
        return JSON.parse(result.content[0].text);
    };
    const { handle } = await call('run_task', { source: 'feed', tool: 'ask', arguments: {} });
    let question;
    for (let i = 0; i < 20; i++) {
        await delay(250);
        question = await call('check_task', { handle });
        if (question.status === 'input_required') break;
    }
    assert.equal(question.question, 'What is your name?');
    const { question_id } = question;
    const reply = (extra = {}) => call('reply_to_task_text', { handle, question_id, ...extra });
    const updates = () => readFileSync(join(p.data('garden'), 'requests'), 'utf8').trim().split('\n')
        .map(s => JSON.parse(s)).filter(q => q.method === 'tasks/update');
    await assert.rejects(reply({ answer: 'Guessed' }));
    await assert.rejects(reply());
    say('garden', 'unrelated message');
    say('garden', question.replyPrefix + 'Other thread', randomUUID());
    await assert.rejects(reply());
    assert.deepEqual(updates(), []);
    say('garden', question.replyPrefix + 'Rowan');
    say('garden', question.replyPrefix + 'Changed after the first reply');
    await assert.rejects(reply({ answer: 'Guessed' }));
    assert.equal((await reply()).answerDelivered, true);
    await assert.rejects(reply());
    assert.deepEqual(updates().map(q => q.params.inputResponses), [{ k1: { action: 'accept', content: { name: 'Rowan' } } }]);
});

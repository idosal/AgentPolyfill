import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createRuntime } from '../src/runtime.ts';
import { NATIVE_EVENTS_TOOL } from '../src/native.ts';
import type { Context, Json, ToolCallContext } from '../src/opencode.ts';
import { host } from './bundle-host.ts';

const request = { server: 'personal', event: 'ticket.created', arguments: { priority: 'high' }, note: 'Summarize it' };

async function setup(t: TestContext) {
    const w = host(t);
    const ctx = w.context('test');
    const abort = new AbortController();
    const call = { sessionID: 'ses_test', messageID: 'msg_test', id: 'call', agent: 'build', signal: abort.signal };
    const published: Json[] = [{ server: request.server, event: request.event }];
    const automations: Json[] = [];
    const creates: Json[] = [];
    const tools = [
        { id: NATIVE_EVENTS_TOOL, async execute(input: Json, context: ToolCallContext) {
            assert.equal(context, call);
            assert.deepEqual(input, { server: request.server });
            return { output: { events: published } };
        } },
        { id: 'automation_list', async execute() { return { output: { automations } }; } },
        { id: 'automation_create', async execute(input: Json, context: ToolCallContext) {
            assert.equal(context, call);
            creates.push(input);
            const output = { id: 'aut_live', status: 'active', ...input };
            automations.push(output);
            return { output };
        } }
    ];
    ctx.tool.list = async () => tools;
    const runtime = await createRuntime(ctx, { ...process.env, MCP_EVENTS_ASK_BY_DEFAULT: '0' });
    w.stop.push(runtime.stop);
    const watch = (p: Json = request) => runtime.execute('watch_event', p, call);
    return { w, ctx, tools, watch, call, abort, creates, published, automations };
}

test('reroutes a watch only for the exact session, server, event and filters', async t => {
    const { watch, call, automations, creates, w } = await setup(t);
    const trigger = { type: 'event', server: request.server, event: request.event, args: request.arguments };
    const action = { type: 'prompt', prompt: request.note, to: { session: call.sessionID } };
    automations.push(
        { trigger, action: { ...action, to: { session: 'ses_other' } } },
        { trigger: { ...trigger, server: 'foreign' }, action },
        { trigger: { ...trigger, args: { priority: 'low' } }, action },
        { trigger, action, status: 'done' }
    );
    assert.match(await watch(), /created automation aut_live/);
    assert.deepEqual(creates, [{ name: 'Watch personal / ticket.created', trigger, action }]);
    assert.equal(w.asks[0]?.action, 'mcp_events_watch');
    assert.equal(w.asks[0]?.metadata?.target, call.sessionID);
    assert.match(await watch(), /already covers/);
    automations.at(-1)!.status = 'paused';
    assert.match(await watch({ ...request, note: 'Change it' }), /paused/);
    assert.equal(w.asks.length, 1);
    assert.equal(creates.length, 1);
});

test('a parallel retry cannot pass the duplicate check during approval', async t => {
    const { watch, creates } = await setup(t);
    const first = watch();
    assert.match(await watch(), /in progress/);
    assert.match(await first, /created automation/);
    assert.equal(creates.length, 1);
});

for (const unavailable of ['no automation tool', 'omitted schema', 'different server', 'replay limit']) {
    test('plugin delivery for ' + unavailable + ', preserved when the host later accepts the trigger', async t => {
        const { watch, tools, published, creates } = await setup(t);
        const create = tools[2]!;
        if (unavailable === 'no automation tool') tools.pop();
        if (unavailable === 'omitted schema') published.length = 0;
        if (unavailable === 'different server') published[0]!.server = 'foreign';
        const answer = await watch(unavailable === 'replay limit' ? { ...request, maxAgeMs: 3000 } : request);
        assert.match(answer, /Watching \[redacted\] \/ ticket\.created .*by poll/);
        if (!tools.includes(create)) tools.push(create);
        published[0] = { server: 'personal', event: 'ticket.created' };
        assert.match(await watch(), /Plugin watch w-.*already covers/);
        assert.equal(creates.length, 0);
    });
}

test('a denied plugin watch and an aborted call cannot create automations', async t => {
    const { ctx, watch, creates, abort } = await setup(t);
    ctx.permission.assert = async () => { throw Error('denied'); };
    await assert.rejects(watch(), /denied/);
    ctx.permission.assert = async () => abort.abort();
    assert.match(await watch(), /call ended/);
    assert.equal(creates.length, 0);
});

test('replacing the effective server during approval cancels dispatch', async t => {
    const { ctx, watch, creates } = await setup(t);
    ctx.permission.assert = async () => { ctx.mcp.list = async () => ({ data: [{ name: 'personal', status: 'disabled' }] }); };
    assert.match(await watch(), /server changed/);
    assert.equal(creates.length, 0);
});

test('a rejected catalog lookup or an uncertain creation cannot trigger a fallback', async t => {
    const { ctx, watch, tools, w } = await setup(t);
    const failed = { async execute() { throw Error('untrusted text'); } };
    const replace = (id: string): Context['tool']['list'] => async () => tools.map(t => t.id === id ? { id, ...failed } : t);
    ctx.tool.list = replace(NATIVE_EVENTS_TOOL);
    assert.match(await watch(), /could not list/);
    assert.equal(w.asks.length, 0);
    ctx.tool.list = replace('automation_create');
    assert.match(await watch(), /did not confirm/);
    assert.equal(w.asks.length, 1);
    assert.equal(w.wakes.length, 0);
});

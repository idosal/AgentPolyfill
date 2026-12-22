import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { start, type Join } from '../src/main.ts';

const fixture = fileURLToPath(new URL('../../codex/test/fixture-tasks-server.mjs', import.meta.url));

test('Copilot declines without a call and routes an accepted task and its answer through the joined session', { timeout: 20_000 }, async () => {
    const home = mkdtempSync(join(tmpdir(), 'copilot-tasks-'));
    const log = join(home, 'fixture.jsonl');
    writeFileSync(log, '');
    mkdirSync(join(home, 'state'));
    writeFileSync(join(home, 'mcp-config.json'), JSON.stringify({ mcpServers: { jobs: {
        type: 'local', command: process.execPath, args: [fixture], env: { FIXTURE_LOG: log, FIXTURE_TASK_MS: '1600' }
    } } }));
    const sessionId = randomUUID();
    type Admit = Parameters<Join>[0]['tools'];
    let tools: Admit;
    const wakes: Parameters<Awaited<ReturnType<Join>>['send']>[0][] = [];
    const questions: string[] = [];
    let allow = false;
    const runtime = await start(async (config) => {
        tools = config.tools;
        return {
            sessionId,
            on: () => () => {},
            send: async (message) => { wakes.push(message); return randomUUID(); },
            capabilities: { ui: { elicitation: true } },
            rpc: { mcp: { listConfigured: async () => ({ servers: [{ name: 'jobs', enabled: true, source: 'user' }] }) } },
            ui: { elicitation: async ({ message, requestedSchema }) => {
                questions.push(message);
                const decision = (requestedSchema.properties as { decision?: { enum: string[] } }).decision?.enum.at(-1);
                return allow ? { action: 'accept', content: decision ? { decision } : { name: 'Luca' } } : { action: 'decline' };
            } }
        };
    }, { MCP_TASKS_FALLBACK: '1', COPILOT_HOME: home, MCP_TASKS_STATE: join(home, 'state') });
    const run = (name: string, args: Record<string, unknown>, id = sessionId) => tools!.find((tool) => tool.name === name)!.handler(args, { sessionId: id });
    const requests = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
    try {
        const task = { server: 'jobs', tool: 'ask', arguments: { text: 'exact payload' } };
        assert.match((await run('start_task', task, randomUUID())).textResultForLlm, /joined Copilot session/);
        assert.match((await run('start_task', task)).textResultForLlm, /chose not to start/);
        assert.ok(!requests().some((request) => request.method === 'tools/call'));
        allow = true;
        const accepted = await run('start_task', task);
        const id = accepted.textResultForLlm.match(/t-[a-f0-9]{6}/)?.[0];
        assert.ok(id, accepted.textResultForLlm);
        const call = requests().find((request) => request.method === 'tools/call');
        assert.deepEqual(call?.params.arguments, task.arguments);
        assert.match(questions.join('\n'), /exact payload/);
        // The review breaks its lines between words.
        const read = questions.map((question) => question.split('\n').slice(1).join(' ')).join(' ').split(/\s+/).join(' ');
        assert.match(read, /calls this tool itself, on a connection of its own, so GitHub Copilot's own approval for jobs's tools doesn't apply to it: this question takes its place\./);
        const until = Date.now() + 8000;
        while (!wakes.length && Date.now() < until) await delay(100);
        assert.equal(wakes[0]?.source, 'automation-mcp-tasks');
        assert.match(wakes[0]?.prompt ?? '', /needs input/);
        assert.doesNotMatch(wakes[0]?.prompt ?? '', /exact payload/);
        const submitted = await run('provide_task_input', { task: id });
        assert.match(submitted.textResultForLlm, /Sent 1 answer/);
        const update = requests().find((request) => request.method === 'tasks/update');
        assert.deepEqual(update?.params.inputResponses.k1, { action: 'accept', content: { name: 'Luca' } });
        // Two finished tasks: one result is shown, the other call is stopped.
        const finish = async (signal?: AbortSignal) => {
            const started = await run('start_task', { server: 'jobs', tool: 'slow', arguments: { text: 'invoice' } });
            const task = started.textResultForLlm.match(/t-[a-f0-9]{6}/)![0];
            const result = tools!.find((tool) => tool.name === 'get_task_result')!;
            const end = Date.now() + 8000;
            while (!(await result.handler({ task }, { sessionId, signal })).textResultForLlm.includes('done: invoice') && Date.now() < end) await delay(100);
            return task;
        };
        const [shownTask, stoppedTask] = await Promise.all([finish(), finish(AbortSignal.abort())]);
        const toldBy = Date.now() + 5000;
        while (!wakes.some(({ prompt }) => prompt.includes(stoppedTask)) && Date.now() < toldBy) await delay(100);
        assert.ok(wakes.some(({ prompt }) => prompt.includes(stoppedTask)));
        assert.ok(!wakes.some(({ prompt }) => prompt.includes(shownTask)));
    } finally {
        await runtime.stop();
        rmSync(home, { force: true, recursive: true });
    }
});

test('stock Copilot receives no duplicate tools, hooks or server connections', async () => {
    const runtime = await start(async config => {
        assert.deepEqual(config, {});
        return { sessionId: 'native' } as never;
    }, {});
    await runtime.stop();
});

test('a plugin task keeps its tool filter and loses approval if the plugin is disabled during the question', async t => {
    const home = mkdtempSync(join(tmpdir(), 'copilot-plugin-tasks-'));
    t.after(() => rmSync(home, { force: true, recursive: true }));
    const root = join(home, 'jobs-plugin');
    mkdirSync(root);
    writeFileSync(join(root, 'server.mjs'), readFileSync(fixture));
    writeFileSync(join(root, 'plugin.json'), JSON.stringify({ name: 'queue', version: '1' }));
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ jobs: {
        command: 'node', args: ['server.mjs'], tools: ['echo'], env: { FIXTURE_LOG: 'requests.log' }
    } }));
    const plugin = { name: 'queue', marketplace: 'local', enabled: true, version: '1', rootPath: root };
    const row = { name: 'jobs', source: 'plugin', sourcePlugin: 'queue', sourcePluginVersion: '1', enabled: true };
    const sessionId = randomUUID();
    let tools: Parameters<Join>[0]['tools'];
    let revoke = false;
    const runtime = await start(async config => {
        tools = config.tools;
        return {
            sessionId, on: () => () => {}, send: async () => randomUUID(),
            rpc: { mcp: { listConfigured: async () => ({ servers: [row] }) }, plugins: { list: async () => ({ plugins: [plugin] }) } },
            capabilities: { ui: { elicitation: true } },
            ui: { elicitation: async ({ requestedSchema }) => {
                if (revoke) plugin.enabled = false;
                const choices = (requestedSchema.properties as { decision: { enum: string[] } }).decision.enum;
                return { action: 'accept', content: { decision: choices.at(-1) } };
            } }
        };
    }, { MCP_TASKS_FALLBACK: '1', COPILOT_HOME: home });
    t.after(() => runtime.stop());
    const run = (tool: string) => tools!.find(t => t.name === 'start_task')!.handler({ server: 'jobs', tool, arguments: {} }, { sessionId });
    assert.equal((await run('ask')).resultType, 'failure');
    assert.equal((await run('echo')).resultType, 'success');
    revoke = true;
    assert.match((await run('echo')).textResultForLlm, /configuration changed/);
    const list = await tools!.find(t => t.name === 'list_task_servers')!.handler({}, { sessionId });
    assert.doesNotMatch(list.textResultForLlm, /jobs: offers Tasks/);
    const requests = readFileSync(join(root, 'requests.log'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(requests.filter(r => r.method === 'tools/call').length, 1);
});

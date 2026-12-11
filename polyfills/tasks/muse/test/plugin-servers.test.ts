import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Helper } from '../../../events/codex/test/harness.ts';
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts';

test('Muse lists the approved publisher, runs only enabled jobs and retires a disabled publisher handle', async t => {
    const p = pluginProfile('mcp-task-monitor');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const name = 'plugin:garden:jobs';
    p.install('garden', [{ id: 'jobs', command: ['node', 'mcp/jobs.mjs'] }],
        { 'mcp/jobs.mjs': readFileSync(new URL('../../codex/test/fixture-tasks-server.mjs', import.meta.url), 'utf8') });
    p.command('plugins', 'approve', 'garden');
    const bundle = fileURLToPath(new URL('../plugin/dist/server.mjs', import.meta.url));
    const empty = new Helper(p.pluginEnv, bundle);
    try {
        await empty.initialize();
        const tools = (await empty.request('tools/list')).result as { tools: { name: string; inputSchema: { properties: { source: { enum?: string[] } } } }[] };
        assert.deepEqual(tools.tools.find(v => v.name === 'run_task')?.inputSchema.properties.source.enum, [name]);
        const denied = await empty.call('run_task', { source: name, tool: 'long', arguments: {} }, p.pluginEnv.MUSE_SESSION_ID);
        assert.ok(denied.isError);
    } finally { await empty.stop(); }
    writeFileSync(join(p.own, 'sources.json'), JSON.stringify({ sources: {}, tools: { [name]: ['long'] } }));
    const h = new Helper(p.pluginEnv, bundle);
    try {
        await h.initialize();
        const call = (tool: string, args: Record<string, unknown>) => h.call(tool, args, p.pluginEnv.MUSE_SESSION_ID);
        const list = await call('list_task_tools', { source: name });
        assert.deepEqual(JSON.parse(list.text).map((v: { name: string }) => v.name), ['long']);
        assert.ok((await call('run_task', { source: name, tool: 'echo', arguments: {} })).isError);
        const job = JSON.parse((await call('run_task', { source: name, tool: 'long', arguments: {} })).text);
        assert.ok(job.handle);
        p.command('plugins', 'disable', 'garden');
        assert.ok((await call('check_task', { handle: job.handle })).isError);
        assert.ok((await call('run_task', { source: name, tool: 'long', arguments: {} })).isError);
    } finally { await h.stop(); }
});

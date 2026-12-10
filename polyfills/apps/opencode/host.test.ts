// Exercises the packaged OpenCode server API with an isolated home and a scripted local model.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { World, waitFor } from '../../../tools/opencode/harness.ts';

test('the original OpenCode tool call and a permission-reviewed app RPC use the same MCP counter', {timeout:120_000}, async t => {
    const world = new World({
        plugins:[process.env.MCP_APPS_TEST_OPENCODE_PLUGIN ?? fileURLToPath(new URL('.', import.meta.url))],
        permissions:[{action:'mcp_app_counter_increment', resource:'counter', effect:'ask'}]
    });
    t.after(() => world.stop());
    await world.start();
    const sessionID = await world.createSession();
    async function prompt(text: string) {
        const since = (await world.session(sessionID)).time.idle ?? 0;
        await world.prompt(sessionID, text);
        await world.idle(sessionID, since);
    }
    async function rpc<T>(method: string, input: Record<string, string>) {
        const path = '/api/rpc/mcp-app-counter/' + method + '?location[directory]=' + encodeURIComponent(world.project);
        return (await world.api<{output:T}>('POST', path, {input})).output;
    }
    await prompt('Hello');
    const tools = world.llmRequests().at(-1)?.tools?.map(tool => tool.function?.name) ?? [];
    const name = tools.find(name => name?.endsWith('show_app_counter'));
    assert.ok(name, 'the model sees the counter opener');
    assert.ok(!tools.includes('increment'), 'the app-only tool stays private');
    await prompt('CALL ' + name + ' {}');
    const opened = await rpc<{receipt:string; result:{structuredContent:{count:number}}}>('latest', {sessionID});
    assert.equal(opened.result.structuredContent.count, 0);
    const request = {sessionID, receipt:opened.receipt};
    const resource = await rpc<{contents:{uri:string}[]}>('resource', {...request, method:'resources/read'});
    assert.equal(resource.contents[0].uri, 'ui://counter/main');
    const increment = rpc<{structuredContent:{count:number}}>('increment', request);
    const permission = await waitFor(async () => (await world.permissions(sessionID))
        .find(item => item.action === 'mcp_app_counter_increment'), 10000, 'counter permission');
    await world.reply(sessionID, permission.id, 'once');
    assert.equal((await increment).structuredContent.count, 1);
});

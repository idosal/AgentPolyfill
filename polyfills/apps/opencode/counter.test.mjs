import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { panelConnection } from './native.mjs';
import { counterSessions } from './sessions.mjs';

test('the resource from the original call renders zero, and its button updates it on the same MCP connection', async t => {
    const sessions = counterSessions();
    t.after(() => sessions.close());
    let approvals = 0;
    await sessions.open('one', () => { approvals++; });
    const item = sessions.latest('one');
    const panel = panelConnection(item, 'one', sessions, new AbortController().signal);
    const {resources} = await panel.resource('resources/list', {});
    assert.equal(resources[0].uri, item.definition._meta.ui.resourceUri);
    assert.deepEqual((await panel.resource('resources/templates/list', {})).resourceTemplates, []);
    assert.throws(() => panel.resource('resources/read', {uri:'ui://other'}));
    const {contents:[resource]} = await panel.resource('resources/read', {uri:resources[0].uri});
    assert.equal(resource.uri, item.definition._meta.ui.resourceUri);
    assert.deepEqual(item.tools.find(t => t.name === 'increment')._meta.ui.visibility, ['app']);
    const output = {}, button = {}, messages = [];
    const parent = {postMessage:msg => messages.push(msg)};
    let deliver;
    runInNewContext(resource.text.match(/<script>([\s\S]+)<\/script>/)[1], {
        parent, document:{querySelector:tag => tag === 'button' ? button : output},
        addEventListener:(_event, cb) => {deliver = msg => cb({source:parent, data:msg});}
    });
    assert.equal(messages.pop().method, 'ui/initialize');
    deliver({id:1, result:{}});
    assert.equal(messages.pop().method, 'ui/notifications/initialized');
    deliver({method:'ui/notifications/tool-result', params:item.result});
    assert.equal(output.textContent, 0);
    button.onclick();
    const call = messages.pop();
    assert.equal(call.method, 'tools/call');
    assert.equal(call.params.name, 'increment');
    deliver({id:call.id, result:await panel.toolCall(panel.definition(call.params.name), call.params.arguments)});
    assert.equal(output.textContent, 1);
    assert.equal(approvals, 1);
});

test('a second session, declined permission and replacement or deletion during review cannot increment', async t => {
    const sessions = counterSessions();
    t.after(() => sessions.close());
    for (const change of ['replace', 'delete']) {
        const approval = Promise.withResolvers();
        await sessions.open('one', () => approval.promise);
        const {receipt} = sessions.latest('one');
        await sessions.open('two', () => {});
        await assert.rejects(sessions.increment({sessionID:'two', receipt}));
        const pending = sessions.increment({sessionID:'one', receipt});
        if (change === 'delete') await sessions.remove('one');
        else await sessions.open('one', () => {});
        approval.resolve();
        await assert.rejects(pending);
    }
    await sessions.open('one', () => { throw Error('declined'); });
    await assert.rejects(sessions.increment({sessionID:'one', receipt:sessions.latest('one').receipt}), /declined/);
});

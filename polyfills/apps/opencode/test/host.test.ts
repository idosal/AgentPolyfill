// Runs the form's connection against a real OpenCode 2.5 server, its own
// client and a stdio MCP server with an app, in a throwaway home with a
// scripted model. Nothing here draws: browser.test.ts renders the view.
import assert from 'node:assert/strict';
import test from 'node:test';
import { waitFor } from '../../../../tools/opencode/harness.ts';
import { appsEnabled, viewConnection } from '../views.mjs';
import { boardWorld } from './world.ts';

test('with MCP Apps on, a view reads and calls its server only through OpenCode, under its rules', {timeout: 180_000}, async t => {
    const {world, client, sessionID, location, requests, showBoard} = await boardWorld(t, {apps: true, permissions: [
        {action: 'board_bump', resource: '*', effect: 'ask'},
        {action: 'opencode_read_mcp_resource', resource: '*', effect: 'ask'}
    ]});
    assert.equal(await appsEnabled(client, location), true);
    const found = await showBoard('first');
    assert.equal(found.length, 1);
    const [item] = found;
    assert.deepEqual({server: item.server, uri: item.resourceUri, tool: item.tool, input: item.input, result: item.result},
        {server: 'board', uri: 'ui://board/main', tool: 'show_board', input: {label: 'first'},
            result: {content: [{type: 'text', text: 'Board at 0'}], structuredContent: {count: 0}}});
    const initialize = requests().filter(entry => entry.method === 'initialize');
    assert.equal(initialize.length, 1, 'OpenCode holds one connection to the server');
    assert.deepEqual(initialize[0].extensions['io.modelcontextprotocol/ui'], {mimeTypes: ['text/html;profile=mcp-app']});

    const abort = new AbortController();
    t.after(() => abort.abort());
    const native = viewConnection({client, sessionID, item, location, signal: abort.signal});
    const view = await native.resource('resources/read', {uri: item.resourceUri});
    assert.equal(view.contents[0].uri, 'ui://board/main');
    assert.match(view.contents[0].text, /<h1>Board<\/h1>/);
    assert.deepEqual(view.contents[0]._meta, {ui: {csp: {connectDomains: []}}});
    assert.deepEqual((await native.resource('resources/list')).resources?.map((r: {uri: string}) => r.uri).sort(), ['board://notes', 'ui://board/main']);

    // The app's tool call waits for OpenCode's own permission request.
    const bump = native.toolCall(native.definition('bump'), {});
    const permission = await waitFor(async () => (await world.permissions(sessionID)).find(p => p.action === 'board_bump'), 15000, 'the app call’s permission');
    assert.equal(permission.metadata?.app, true);
    await world.reply(sessionID, permission.id, 'once');
    assert.deepEqual((await bump).structuredContent, {count: 1});

    // A tool the server shows only to the model is refused, and the server never sees the call.
    await assert.rejects(native.toolCall(native.definition('reset'), {}), /no tool "reset" its app can call/);
    // Any other resource asks as the model's own read does.
    const notes = assert.rejects(native.resource('resources/read', {uri: 'board://notes'}), /declined/);
    const read = await waitFor(async () => (await world.permissions(sessionID)).find(p => p.action === 'opencode_read_mcp_resource'), 15000, 'the read’s permission');
    await world.reply(sessionID, read.id, 'reject');
    await notes;
    const calls = requests().filter(entry => entry.method === 'tools/call').map(entry => entry.params.name);
    assert.deepEqual(calls, ['show_board', 'bump']);
    assert.ok(!requests().some(entry => entry.method === 'resources/read' && entry.params.uri === 'board://notes'));
    assert.equal(requests().filter(entry => entry.method === 'initialize').length, 1, 'still one connection');
});

test('with MCP Apps off, OpenCode keeps no view and refuses app requests', {timeout: 120_000}, async t => {
    const {client, sessionID, location, requests, showBoard} = await boardWorld(t, {apps: false});
    assert.equal(await appsEnabled(client, location), false);
    assert.deepEqual(await showBoard('off'), []);
    assert.equal(requests().find(entry => entry.method === 'initialize')?.extensions?.['io.modelcontextprotocol/ui'], undefined);
    const item = {key: 'k', server: 'board', resourceUri: 'ui://board/main', tool: 'show_board', input: {}, result: {content: []}};
    const native = viewConnection({client, sessionID, item, location, signal: new AbortController().signal});
    await assert.rejects(native.resource('resources/read', {uri: 'ui://board/main'}), /MCP Apps are not enabled/);
    await assert.rejects(native.toolCall(native.definition('bump'), {}), /MCP Apps are not enabled/);
});

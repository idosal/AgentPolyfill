import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolSchema } from '../../claude-code/mod/helper/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js';
import { appResults, appRequests, appsEnabled, hasApp, keyInput, pointerInput, reviewMessage, statusText, terminalTraits, toolName, viewConnection } from '../views.mjs';

const app = (extra = {}) => ({mcpApp:{server:'board', resourceUri:'ui://board/main', content:[{type:'text', text:'Board at 0'}],
    structuredContent:{count:0}, ...extra}});
const assistant = (id, content) => ({id, type:'assistant', content});
const tool = (id, name, state) => ({type:'tool', id, name, state});

test('finds direct and Code Mode calls with a view, oldest first, with stable keys', () => {
    const messages = [
        {id:'u1', type:'user', text:'hi'},
        assistant('m1', [
            {type:'text', text:'Looking'},
            tool('t1', 'board_show_board', {status:'completed', input:{label:'direct'}, content:[{type:'text', text:'x'}],
                metadata:app({meta:{receipt:'r'}})}),
            tool('t2', 'execute', {status:'completed', input:{code:'…'}, content:[{type:'text', text:'x'}], metadata:{toolCalls:[
                {tool:'board.show_board', status:'completed', input:{label:'script'}, metadata:app({structuredContent:{count:2}})},
                {tool:'board.reset', status:'completed', input:{}, metadata:{}},
                {tool:'board.show_board', status:'error', input:{}, metadata:app()}
            ]}})
        ]),
        assistant('m2', [
            tool('t3', 'board_show_board', {status:'running', input:{}, metadata:app()}),
            tool('t4', 'board_show_board', {status:'error', input:{}, error:{}, metadata:app()}),
            tool('t5', 'board_show_board', {status:'completed', input:{}, content:[], metadata:app({resourceUri:'https://board.example/'})}),
            tool('t6', 'board_show_board', {status:'completed', input:{}, content:[], metadata:{mcpApp:{resourceUri:'ui://x'}}})
        ])
    ];
    const found = appResults(messages);
    assert.deepEqual(found.map(item => item.key), ['m1/t1', 'm1/t2/0']);
    assert.deepEqual(found[0], {key:'m1/t1', server:'board', resourceUri:'ui://board/main', tool:'show_board', input:{label:'direct'},
        result:{content:[{type:'text', text:'Board at 0'}], structuredContent:{count:0}, _meta:{receipt:'r'}}});
    assert.equal(found[1].tool, 'show_board');
    assert.deepEqual(found[1].input, {label:'script'});
    assert.deepEqual(found[1].result.structuredContent, {count:2});
    assert.deepEqual(appResults(undefined), []);
});

test('detects a view in a finished call’s metadata', () => {
    assert.equal(hasApp(app()), true);
    assert.equal(hasApp({toolCalls:[{status:'completed', metadata:app()}]}), true);
    assert.equal(hasApp({toolCalls:[{status:'error', metadata:app()}]}), false);
    assert.equal(hasApp({}), false);
    assert.equal(hasApp(undefined), false);
});

test('recovers the server’s tool name from OpenCode’s names', () => {
    assert.equal(toolName('board', 'board_show_board'), 'show_board');
    assert.equal(toolName('board', 'board.show_board'), 'show_board');
    assert.equal(toolName('my.server', 'my_server_list'), 'list');
    assert.equal(toolName('my.server', 'my_server.list'), 'list');
    assert.equal(toolName('board', 'board["show-board"]'), 'show-board');
    assert.equal(toolName('board', 'elsewhere'), 'elsewhere');
    assert.equal(toolName('board', undefined), '');
});

// Keys as OpenTUI parses them, from a plain terminal and from the kitty keyboard protocol.
const press = (name, sequence, more = {}) => ({name, sequence, shift:false, ctrl:false, meta:false, option:false, ...more});

test('gives the app every key as a key, printable ones as the character typed', () => {
    const plain = key => ({kind:'key', key, shift:false, ctrl:false, meta:false});
    for (const [key, typed] of [
        [press('space', ' '), ' '], [press('w', 'w'), 'w'], [press('a', 'A', {shift:true}), 'A'], [press('1', '!', {shift:true}), '!'],
        [press('?', '?'), '?'], [press('é', 'é'), 'é'], [press('日', '日'), '日'], [press('😀', '😀'), '😀']
    ]) assert.deepEqual(keyInput(key), plain(typed));
    assert.deepEqual(keyInput(press('return', '\r')), plain('return'));
    assert.deepEqual(keyInput(press('enter', '\n')), plain('return'));
    assert.deepEqual(keyInput(press('return', '\x1b[13u')), plain('return'));
    assert.deepEqual(keyInput(press('backspace', '\x7f')), plain('backspace'));
    assert.deepEqual(keyInput(press('pageup', '\x1b[5~')), plain('pageup'));
    assert.deepEqual(keyInput(press('tab', '\x1b[Z', {shift:true})), {...plain('tab'), shift:true});
    assert.deepEqual(keyInput(press('a', '\x01', {ctrl:true})), {...plain('a'), ctrl:true});
    assert.deepEqual(keyInput(press('b', '\x1bb', {meta:true})), {...plain('b'), meta:true});
    assert.deepEqual(keyInput(press('space', ' ', {ctrl:true})), {...plain(' '), ctrl:true});
});

function fakeClient(log, replies = {}) {
    const record = name => async (input, options) => {
        log.push({name, input, signal:options?.signal});
        const reply = replies[name];
        if (reply instanceof Error) throw reply;
        return reply;
    };
    return {
        experimental:{
            mcp:{app:{resource:record('resource'), call:record('call')}},
            flag:{get:record('flag')}
        },
        mcp:{resource:{catalog:record('catalog')}}
    };
}

test('a view reads and calls only through OpenCode, bound to its session, server and location', async () => {
    const log = [];
    const location = {directory:'/work'};
    const client = fakeClient(log, {
        resource:{location, data:{server:'board', uri:'ui://board/main', contents:[
            {type:'text', uri:'ui://board/main', text:'<p>hi</p>', mimeType:'text/html;profile=mcp-app', _meta:{ui:{csp:{}}}}]}},
        catalog:{location, data:{
            resources:[{server:'board', name:'Board', uri:'ui://board/main'}, {server:'other', name:'Other', uri:'o://x'}],
            templates:[{server:'board', name:'Rows', uriTemplate:'board://rows/{id}'}]}},
        call:{isError:false, content:[{type:'text', text:'Board at 1'}], structuredContent:{count:1}}
    });
    const abort = new AbortController();
    let current = true;
    const item = appResults([assistant('m', [tool('t', 'board_show_board', {status:'completed', input:{}, content:[], metadata:app()})])])[0];
    const native = viewConnection({client, sessionID:'ses_1', item, location, signal:abort.signal, current:() => current});

    assert.deepEqual(native.tool, {name:'show_board', inputSchema:{type:'object'}, _meta:{ui:{resourceUri:'ui://board/main'}}});
    // The app gets it as its tool's definition: SDK-built apps refuse one that isn't a valid tool.
    assert.ok(ToolSchema.safeParse(native.tool).success);
    assert.equal(native.result, item.result);
    assert.deepEqual(await native.resource('resources/read', {uri:'ui://board/main'}), {contents:[
        {uri:'ui://board/main', text:'<p>hi</p>', mimeType:'text/html;profile=mcp-app', _meta:{ui:{csp:{}}}}]});
    assert.deepEqual(log.at(-1), {name:'resource', input:{server:'board', sessionID:'ses_1', location, uri:'ui://board/main'}, signal:abort.signal});
    assert.deepEqual(await native.resource('resources/list'), {resources:[{name:'Board', uri:'ui://board/main'}]});
    assert.deepEqual(await native.resource('resources/templates/list'), {resourceTemplates:[{name:'Rows', uriTemplate:'board://rows/{id}'}]});
    assert.deepEqual(log.at(-1).input, {location});
    await assert.rejects(native.resource('tools/list'), /does not offer tools\/list/);
    await assert.rejects(native.resource('resources/read', {}), /without a URI/);

    const own = new AbortController();
    const definition = native.definition('bump');
    assert.deepEqual(definition, {name:'bump', _meta:{ui:{visibility:['app']}}});
    assert.equal(native.definition(''), undefined);
    assert.deepEqual((await native.toolCall(definition, {by:1}, own.signal)).structuredContent, {count:1});
    assert.deepEqual(log.at(-1), {name:'call', input:{server:'board', sessionID:'ses_1', location, name:'bump', arguments:{by:1}}, signal:own.signal});

    assert.equal(native.current(), true);
    current = false;
    assert.equal(native.current(), false);
    current = true;
    abort.abort();
    assert.equal(native.current(), false);
});

test('OpenCode’s refusal reaches the view as an error', async () => {
    const client = fakeClient([], {call:Object.assign(new Error('MCP server "board" has no tool "reset" its app can call'), {_tag:'ForbiddenError'})});
    const item = appResults([assistant('m', [tool('t', 'board_show_board', {status:'completed', input:{}, content:[], metadata:app()})])])[0];
    const native = viewConnection({client, sessionID:'s', item, signal:new AbortController().signal});
    await assert.rejects(native.toolCall(native.definition('reset'), {}), /no tool "reset" its app can call/);
});

test('MCP Apps count as on only when OpenCode serves them and the flag is on', async () => {
    assert.equal(await appsEnabled(fakeClient([], {flag:{location:{directory:'/w'}, data:{mcp_apps:true}}})), true);
    assert.equal(await appsEnabled(fakeClient([], {flag:{mcp_apps:true}})), true);
    assert.equal(await appsEnabled(fakeClient([], {flag:{location:{directory:'/w'}, data:{mcp_apps:false}}})), false);
    assert.equal(await appsEnabled({experimental:{flag:{get:async () => ({mcp_apps:true})}}}), false);
    assert.equal(await appsEnabled(undefined), false);
});

test('host requests ask first, and model context is refused before anyone is asked', async () => {
    const asked = [], sent = [], copied = [], opened = [];
    let answer = true;
    const requests = appRequests({
        confirm:async (title, body) => { asked.push([title, body]); return answer; },
        send:text => sent.push(text), copy:text => copied.push(text),
        display:async mode => mode === 'pip' ? 'inline' : mode, launch:async url => opened.push(url)
    });
    await assert.rejects(requests.request('ui/update-model-context', {content:[{type:'text', text:'x'}]}), /cannot give app context/);
    assert.equal(asked.length, 0);
    await requests.request('ui/message', {role:'user', content:[{type:'text', text:'Show more rows'}]});
    assert.deepEqual(sent, ['Show more rows']);
    assert.equal(asked.at(-1)[0], 'Send this message to OpenCode?');
    await requests.request('ui/open-link', {url:'https://board.example/a'});
    assert.deepEqual(opened, ['https://board.example/a']);
    await requests.request('ui/copy', {text:'row 1'});
    assert.deepEqual(copied, ['row 1']);
    assert.deepEqual(await requests.request('ui/request-display-mode', {mode:'fullscreen'}), {mode:'fullscreen'});
    await assert.rejects(requests.request('ui/message', {role:'user', content:[{type:'image', data:'x'}]}), /OpenCode cannot review this content type/);
    answer = false;
    await assert.rejects(requests.request('ui/open-link', {url:'https://board.example/b'}), /Link declined/);
    assert.deepEqual(opened, ['https://board.example/a']);
    await assert.rejects(requests.request('ui/something', {}), /Unsupported OpenCode host request/);
});

test('the review names the server, the call and every destination', () => {
    const text = reviewMessage('board', 'show_board', {connectDomains:['https://api.board.example'], frameDomains:['blob:']}, {warnings:['Careful.']});
    assert.match(text, /^Open the app "board" returned for "show_board"\?/);
    assert.match(text, /Careful\./);
    assert.match(text, /embedded pages/);
    assert.match(text, /External destinations: "https:\/\/api\.board\.example"$/);
    assert.match(reviewMessage('board', 'show_board', {}), /External destinations: none\.$/);
    assert.throws(() => reviewMessage('board\u202e', 'x', {}), /cannot display/);
    assert.equal(statusText(new Error('bad\u001b[2Jthing')), 'bad [2Jthing');
});

test("takes colour support and hover from OpenCode's renderer", () => {
    assert.deepEqual(terminalTraits({capabilities: {rgb: true}, useMouse: true}), {trueColor: true, hover: true});
    assert.deepEqual(terminalTraits({capabilities: {rgb: false}, useMouse: false}), {trueColor: false, hover: false});
    // Before OpenCode has probed the terminal, colour is left to COLORTERM.
    assert.deepEqual(terminalTraits({capabilities: null, useMouse: true}), {trueColor: undefined, hover: true});
    assert.deepEqual(terminalTraits(undefined), {trueColor: undefined, hover: false});
});

test('turns mouse events over the cells into pointer input', () => {
    const pointer = pointerInput();
    const frame = {x:100, y:5, cols:40, rows:10};
    const at = (x, y) => ({x, y});
    assert.deepEqual(pointer({type:'move', button:0, ...at(99, 6)}, frame), []);
    assert.deepEqual(pointer({type:'down', button:0, ...at(99, 6)}, frame), []);
    assert.deepEqual(pointer({type:'move', button:0, ...at(102, 6)}, frame), [{kind:'pointer', type:'move', fine:{x:2.5, y:1.5}}]);
    assert.deepEqual(pointer({type:'down', button:0, ...at(103, 7)}, frame), [{kind:'pointer', type:'down', fine:{x:3.5, y:2.5}, button:'left'}]);
    // A drag past the edge stays on the edge, still holding the button.
    assert.deepEqual(pointer({type:'drag', button:0, ...at(150, 2)}, frame), [{kind:'pointer', type:'move', fine:{x:39.5, y:0.5}, button:'left'}]);
    assert.deepEqual(pointer({type:'up', button:0, ...at(150, 2)}, frame), [{kind:'pointer', type:'up', fine:{x:39.5, y:0.5}, button:'left'}]);
    assert.deepEqual(pointer({type:'up', button:0, ...at(103, 7)}, frame), []);
    assert.deepEqual(pointer({type:'scroll', button:0, scroll:{direction:'down', delta:1}, ...at(104, 8)}, frame),
        [{kind:'pointer', type:'move', fine:{x:4.5, y:3.5}}, {kind:'wheel', by:1}]);
    assert.deepEqual(pointer({type:'scroll', button:0, scroll:{direction:'up', delta:1}, ...at(104, 8)}, frame).at(-1), {kind:'wheel', by:-1});
    assert.deepEqual(pointer({type:'scroll', button:0, scroll:{direction:'left', delta:1}, ...at(104, 8)}, frame), []);
    assert.deepEqual(pointer({type:'scroll', button:0, scroll:{direction:'down', delta:1}, ...at(0, 0)}, frame), []);
    // A press whose release went elsewhere ends before the next one starts.
    pointer({type:'down', button:2, ...at(101, 5)}, frame);
    assert.deepEqual(pointer({type:'down', button:0, ...at(101, 5)}, frame), [
        {kind:'pointer', type:'up', fine:{x:1.5, y:0.5}, button:'right'},
        {kind:'pointer', type:'down', fine:{x:1.5, y:0.5}, button:'left'}
    ]);
    assert.deepEqual(pointer({type:'out', button:0, ...at(101, 5)}, frame), []);
});

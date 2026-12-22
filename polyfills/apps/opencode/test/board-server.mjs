// A stdio MCP server with one app, for the OpenCode Apps tests. It speaks
// JSON-RPC directly, so the test needs no MCP SDK. The view shows the count
// from the original result. Its buttons call the app-only `bump` tool, the
// model-only `reset` tool and read a non-view resource.
//
//   node board-server.mjs <log file>
//
// Every request is appended to the log file as one JSON line.
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';

const uri = 'ui://board/main';
const log = process.argv[2];
const write = data => { if (log) appendFileSync(log, JSON.stringify({pid:process.pid, ...data}) + '\n'); };
const object = {type:'object', properties:{}, additionalProperties:false};
const tools = [
    {name:'show_board', description:'Show the board.', inputSchema:{type:'object', properties:{label:{type:'string'}}},
        _meta:{ui:{resourceUri:uri}}},
    {name:'bump', description:'Add one to the board.', inputSchema:object, _meta:{ui:{visibility:['app']}}},
    {name:'reset', description:'Reset the board.', inputSchema:object, _meta:{ui:{visibility:['model']}}}
];
const html = `<!doctype html><title>Board</title>
<h1>Board</h1><p id="count">waiting</p><p id="status">ready</p><p id="hover">HOVER ?</p><p id="host"></p><p id="width"></p>
<button id="bump" autofocus>Bump</button> <button id="reset">Reset</button> <button id="notes">Notes</button>
<script>
const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*');
const show = (id, text) => { document.getElementById(id).textContent = text; };
const width = context => { if (context?.containerDimensions) show('width', 'WIDTH ' + context.containerDimensions.width + ' PX'); };
addEventListener('wheel', event => show('status', event.deltaY > 0 ? 'WHEEL DOWN' : 'WHEEL UP'), {passive:true});
const pending = new Map();
let next = 1;
const call = (method, params) => new Promise((ok, fail) => {
  const id = next++;
  pending.set(id, {ok, fail});
  send({id, method, params});
});
addEventListener('message', ({source, data:m}) => {
  if (source !== parent) return;
  const waiter = pending.get(m.id);
  if (waiter) { pending.delete(m.id); m.error ? waiter.fail(Error(m.error.message)) : waiter.ok(m.result); }
  if (m.method === 'ui/notifications/host-context-changed') width(m.params);
  if (m.method === 'ui/notifications/tool-input') show('status', 'input ' + JSON.stringify(m.params.arguments));
  if (m.method === 'ui/notifications/tool-result') show('count', 'COUNT ' + m.params.structuredContent.count);
});
const count = result => show('count', result.isError ? 'REFUSED' : 'COUNT ' + result.structuredContent.count);
document.getElementById('bump').onclick = () => call('tools/call', {name:'bump', arguments:{}}).then(count, () => show('count', 'DECLINED'));
document.getElementById('reset').onclick = () => call('tools/call', {name:'reset', arguments:{}}).then(count, () => show('count', 'DECLINED'));
document.getElementById('notes').onclick = () => call('resources/read', {uri:'board://notes'})
  .then(r => show('status', 'NOTES ' + r.contents[0].text), () => show('status', 'NOTES DECLINED'));
call('ui/initialize', {protocolVersion:'2026-01-26', appInfo:{name:'board', version:'1'}, appCapabilities:{}})
  .then(r => {
    show('hover', 'HOVER ' + (r.hostContext?.deviceCapabilities?.hover ? 'yes' : 'no'));
    show('host', 'MODES ' + r.hostContext?.availableDisplayModes + (r.hostCapabilities?.updateModelContext ? ' CONTEXT' : ' NO CONTEXT'));
    width(r.hostContext);
    send({method:'ui/notifications/initialized'});
  });
</script>`;

let count = 0;
const result = () => ({content:[{type:'text', text:'Board at ' + count}], structuredContent:{count}});
const handlers = {
    initialize: params => {
        write({method:'initialize', extensions:params?.capabilities?.extensions ?? null});
        return {protocolVersion:params?.protocolVersion ?? '2025-11-25', capabilities:{tools:{}, resources:{}}, serverInfo:{name:'board', version:'1'}};
    },
    ping: () => ({}),
    'tools/list': () => ({tools}),
    'tools/call': params => {
        if (params.name === 'bump') count++;
        else if (params.name === 'reset') count = 0;
        else if (params.name !== 'show_board') throw Error('Unknown tool');
        return result();
    },
    'resources/list': () => ({resources:[
        {uri, name:'Board', mimeType:'text/html;profile=mcp-app'},
        {uri:'board://notes', name:'Notes', mimeType:'text/plain'}
    ]}),
    'resources/templates/list': () => ({resourceTemplates:[]}),
    'resources/read': params => {
        if (params.uri === uri) return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:html,
            _meta:{ui:{csp:{connectDomains:[]}}}}]};
        if (params.uri === 'board://notes') return {contents:[{uri:params.uri, mimeType:'text/plain', text:'Board notes'}]};
        throw Error('Unknown resource');
    }
};

for await (const line of createInterface({input:process.stdin})) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined) continue;
    if (m.method !== 'initialize') write({method:m.method, params:m.params});
    const handler = handlers[m.method];
    let reply;
    try {
        reply = handler ? {result:handler(m.params ?? {})} : {error:{code:-32601, message:'Unsupported'}};
    } catch (error) {
        reply = {error:{code:-32602, message:error.message}};
    }
    console.log(JSON.stringify({jsonrpc:'2.0', id:m.id, ...reply}));
}

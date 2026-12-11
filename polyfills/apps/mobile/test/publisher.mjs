import { appendFileSync } from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const uri = 'ui://fixture/mobile';
const callInput = {type:'object'};
const app = {
    name:'open', inputSchema:callInput, outputSchema:{type:'object'},
    _meta:{ui:{resourceUri:uri}},
};
const catalog = [
    app,
    {name:'broken',inputSchema:callInput,_meta:{ui:{resourceUri:'ui://fixture/missing'}}},
    {name:'edit',inputSchema:callInput,_meta:{ui:{visibility:['app']}}},
    {name:'peek',inputSchema:callInput,annotations:{readOnlyHint:true},_meta:{ui:{visibility:['app']}}},
    {name:'model',inputSchema:callInput,_meta:{ui:{visibility:['model']}}},
    {name:'hidden',inputSchema:callInput},
];

const viewHTML = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<p>private-saved-view</p>
<p id="payload"></p>
<button id="share">Propose reply</button>
<button id="link">Propose link</button>
<script>
const send = (method,params,id) => parent.postMessage({jsonrpc:'2.0',method,params,...(id !== undefined && {id})},'*');
window.addEventListener('message',({data}) => {
    if (data.id === 1 && data.result) {
        send('ui/notifications/initialized',{});
        document.body.dataset.touch = String(data.result.hostContext.deviceCapabilities.touch);
    }
    if (data.method === 'ui/notifications/tool-input') window.original = data.params.arguments;
    if (data.method === 'ui/notifications/tool-result')
        document.querySelector('#payload').textContent = JSON.stringify([window.original,data.params._meta]);
    if (data.method === 'ui/notifications/host-context-changed' && data.params.theme)
        document.body.dataset.theme = data.params.theme;
    if (data.method === 'ui/resource-teardown') parent.postMessage({jsonrpc:'2.0',id:data.id,result:{}},'*');
});
document.querySelector('#share').onclick = () => send('ui/update-model-context',{
    content:[{type:'text',text:'context from the sandbox'}],
},2);
document.querySelector('#link').onclick = () => send('ui/open-link',{url:'https://example.com/'},3);
send('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'Fixture',version:'1'},appCapabilities:{
    availableDisplayModes:['inline','fullscreen'],
}},1);
</script>`;
const record = value => appendFileSync(process.argv[2],JSON.stringify(value) + '\n');

export function publisher() {
    let opened = false;
    const server = new Server({name:'mobile test fixture',version:'1'},{capabilities:{tools:{},resources:{}}});
    server.oninitialized = () => record({initialize:server.getClientCapabilities()});
    server.setRequestHandler(ListToolsRequestSchema,() => ({tools:catalog}));
    server.setRequestHandler(ReadResourceRequestSchema,({params}) => {
        record({read:params.uri});
        if (params.uri !== uri) return {contents:[]};
        return {contents:[{uri,mimeType:'text/html;profile=mcp-app',text:viewHTML,
            _meta:{ui:{csp:{connectDomains:['https://api.example'],resourceDomains:['https://cdn.example'],
                frameDomains:['https://frames.example'],baseUriDomains:['https://base.example']}}}}]};
    });
    server.setRequestHandler(CallToolRequestSchema,({params:{name,arguments:args}}) => {
        record({call:name,args});
        if (name === 'open') opened = true;
        if (name === 'edit' || name === 'peek') {
            return {content:[{type:'text',text:opened ? 'original connection' : 'wrong connection'}]};
        }
        return {content:[{type:'text',text:'public result',_meta:{onlyApp:true}},
            {type:'text',text:'user-only block',annotations:{audience:['user']}}],
            structuredContent:{private:'saved result'},_meta:{private:'for app only'}};
    });
    return server;
}

if (process.argv[2]) await publisher().connect(new StdioServerTransport());

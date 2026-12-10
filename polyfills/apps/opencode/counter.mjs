// A self-contained MCP server for the OpenCode panel experiment. Its model tool and its
// app-only tool share a real MCP session. Opening a fresh session resets its counter.
import { Client, Server, InMemoryTransport, ListToolsRequestSchema, CallToolRequestSchema,
    ReadResourceRequestSchema, ListResourcesRequestSchema, ListResourceTemplatesRequestSchema
} from '../claude-code/mod/helper/mcp-sdk.mjs';
const uri = 'ui://counter/main';
const schema = {type:'object', properties:{}, additionalProperties:false};
const html = `<title>Counter</title><h1>Counter</h1><output>…</output> <button autofocus>Increment</button>
<script>
const send = msg => parent.postMessage({jsonrpc:'2.0', ...msg}, '*');
let id = 2;
addEventListener('message', e => {
  if (e.source !== parent) return;
  const m = e.data;
  if (m.id === 1 && m.result) send({method:'ui/notifications/initialized'});
  const count = (m.method === 'ui/notifications/tool-result' ? m.params : m.result)?.structuredContent?.count;
  if (typeof count === 'number') document.querySelector('output').textContent = count;
});
document.querySelector('button').onclick = () => send({id:id++,method:'tools/call',params:{name:'increment',arguments:{}}});
send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'Counter',version:'1'},appCapabilities:{}}});
</script>`;
export async function openCounter() {
    const client = new Client({name:'opencode-apps', version:'1'}, {capabilities:{extensions:{'io.modelcontextprotocol/ui':{mimeTypes:['text/html;profile=mcp-app']}}}});
    const server = new Server({name:'counter', version:'1'}, {capabilities:{tools:{}, resources:{}}});
    let count = 0;
    server.setRequestHandler(ListToolsRequestSchema, () => ({tools:[
        {name:'show_counter', inputSchema:schema, _meta:{ui:{resourceUri:uri}}},
        {name:'increment', inputSchema:schema, _meta:{ui:{visibility:['app']}}}
    ]}));
    server.setRequestHandler(CallToolRequestSchema, ({params}) => {
        if (params.name === 'increment') count++;
        else if (params.name !== 'show_counter') throw Error('Unknown counter tool.');
        return {content:[{type:'text', text:String(count)}], structuredContent:{count}};
    });
    server.setRequestHandler(ListResourcesRequestSchema, () => ({resources:[
        {uri, name:'Counter', mimeType:'text/html;profile=mcp-app'}
    ]}));
    server.setRequestHandler(ListResourceTemplatesRequestSchema, () => ({resourceTemplates:[]}));
    server.setRequestHandler(ReadResourceRequestSchema, ({params}) => {
        if (params.uri !== uri) throw Error('Unknown counter resource.');
        return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:html}]};
    });
    const [a,b] = InMemoryTransport.createLinkedPair();
    try {
        await server.connect(b);
        await client.connect(a);
        const {tools} = await client.listTools();
        const definition = tools.find(t => t.name === 'show_counter');
        const result = await client.callTool({name:definition.name, arguments:{}});
        return {definition, result, tools, resource(method = 'resources/read') {
            switch (method) {
                case 'resources/list': return client.listResources();
                case 'resources/templates/list': return client.listResourceTemplates();
                case 'resources/read': return client.readResource({uri:definition._meta.ui.resourceUri});
                default: throw Error('Unknown counter resource method.');
            }
        },
            increment:() => client.callTool({name:'increment', arguments:{}}), close:() => Promise.all([client.close(), server.close()])};
    } catch (error) { await client.close(); await server.close(); throw error; }
}

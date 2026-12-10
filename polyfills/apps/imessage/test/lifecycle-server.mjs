import http from 'node:http';
import readline from 'node:readline';
import { appendFileSync } from 'node:fs';
const trace = (event) => appendFileSync(process.env.MCP_LIFECYCLE_TRACE, JSON.stringify(event) + '\n');
const observer = http.createServer((req, res) => {
    trace({ event: req.url });
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end('ok');
});
await new Promise((done) => observer.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + observer.address().port;
const uri = 'ui://lifecycle/check';
const html = `<!doctype html><meta name=viewport content="width=device-width"><h1>Lifecycle audit</h1><div id=status>Waiting</div><button id=close>Close through protocol</button>
<script>
const instance=Math.random().toString(36).slice(2);
function signal(step){const xhr=new XMLHttpRequest();xhr.open('GET',${JSON.stringify(origin)}+'/'+instance+'/'+step,false);xhr.send();}
function send(m){parent.postMessage({jsonrpc:'2.0',...m},'*');}
closeButton=document.querySelector('#close');
closeButton.onclick=()=>send({method:'ui/notifications/request-teardown',params:{}});
window.onmessage=e=>{const m=e.data;if(e.source!==parent||m?.jsonrpc!=='2.0')return;
if(m.id===1 && m.result){send({method:'ui/notifications/initialized'});}
if(m.method==='ui/notifications/tool-result'){signal('ready');document.querySelector('#status').textContent='Audit ready';}
if(m.method==='ui/resource-teardown'){signal('teardown');setTimeout(()=>{signal('cleanup');send({id:m.id,result:{}});},200);}
};
send({id:1,method:'ui/initialize',params:{appInfo:{name:'Lifecycle audit',version:'1'},appCapabilities:{availableDisplayModes:['inline']},protocolVersion:'2026-01-26'}});
</script>`;
const opts = {
    name: 'audit',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { resourceUri: uri } },
};
for await (const line of readline.createInterface({ input: process.stdin })) {
    const m = JSON.parse(line);
    if (m.id === undefined) continue;
    let result;
    if (m.method === 'initialize') {
        trace({ negotiation: m.params.capabilities });
        result = {
            protocolVersion: m.params.protocolVersion,
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: 'audit', version: '1' },
        };
    } else if (m.method === 'tools/list') result = { tools: [opts] };
    else if (m.method === 'tools/call') {
        trace({ tool: m.params.name });
        result = { content: [{ type: 'text', text: 'ok' }] };
    } else if (m.method === 'resources/read')
        result = {
            contents: [
                {
                    uri,
                    mimeType: 'text/html;profile=mcp-app',
                    text: html,
                    _meta: { ui: { csp: { connectDomains: [origin] } } },
                },
            ],
        };
    else if (m.method === 'resources/list') result = { resources: [] };
    else {
        console.log(
            JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unsupported' } }),
        );
        continue;
    }
    console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
}
observer.close();

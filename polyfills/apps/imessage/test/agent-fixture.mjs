import { appendFileSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createInterface } from 'node:readline';

const uri = 'ui://fixture/counter';
const parallelReviews = `<!doctype html><title>Reviews</title><button disabled>Request both</button><output></output>
<script>
const send = m => parent.postMessage({jsonrpc:'2.0',...m},'*');
const button = document.querySelector('button'), output = document.querySelector('output');
window.onmessage = ({source,data:m}) => {
    if (source !== parent || m.jsonrpc !== '2.0') return;
    if (m.id === 1 && m.result) send({method:'ui/notifications/initialized'});
    if (m.method === 'ui/notifications/tool-result') button.disabled = false;
    if (m.id >= 2 && (m.result || m.error)) output.textContent += m.id + (m.error ? ' denied ' : ' allowed ');
    if (m.method === 'ui/resource-teardown') send({id:m.id,result:{}});
};
let nextId = 2;
button.onclick = () => {
    for (let n=0; n<2; n++) {
        const id = nextId++;
        send({id,method:'tools/call',params:{name:'read-back',arguments:{choice:id,label:'A\u202eB\u200bC'}}});
    }
};
send({id:1,method:'ui/initialize',params:{appInfo:{name:'Reviews',version:'1'},appCapabilities:{},protocolVersion:'2026-01-26'}});
</script>`;
const tools = ['create', 'read-back', 'plain'].map((name) => ({
    name,
    inputSchema: { type: 'object' },
    ...(name !== 'plain' && {
        _meta: { ui: { resourceUri: uri, visibility: [name === 'create' ? 'model' : 'app'] } },
    }),
}));
let calls = 0;
for await (const line of createInterface({ input: process.stdin })) {
    const { method, params, id } = JSON.parse(line);
    if (id === undefined) continue;
    appendFileSync(process.argv[2], JSON.stringify({ method, name: params?.name, pid: process.pid }) + '\n');
    let result;
    if (method === 'initialize')
        result = {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: 'counter', version: '1' },
        };
    if (method === 'tools/list') result = { tools };
    if (method === 'resources/read')
        result = {
            contents: [
                {
                    uri,
                    ...(process.argv.includes('--blob-view') && {_meta:{ui:{csp:{frameDomains:['blob:']}}}}),
                    mimeType: 'text/html;profile=mcp-app',
                    text: process.argv.includes('--parallel-reviews') ? parallelReviews : '<!doctype html><title>Counter</title>',
                },
            ],
        };
    if (method === 'resources/list')
        result = { resources: [{ name: 'Counter', uri, _meta: { ui: {
            prefersBorder: true, csp: { connectDomains: ['https://listing-only.example'] },
        } } }] };
    if (method === 'tools/call' && params.name === 'chat_messages') {
        console.log(JSON.stringify({jsonrpc:'2.0',method:'notifications/claude/channel',params:{
            content:'Open the fixture',meta:{chat_id:params.arguments.chat_guid,user:'fixture',message_id:'pending-read'},
        }}));
    }
    if ((method === 'resources/read' && process.argv.includes('--pause-read')) ||
        (method === 'tools/call' && params.arguments?.waitForRelease)) {
        const deadline = Date.now() + 5000;
        while (!existsSync(process.argv[2] + '.release')) {
            if (Date.now() >= deadline) throw Error('Timed out waiting for test release.');
            await delay(10);
        }
    }
    if (method === 'tools/call')
        result = {
            content: [{ type: 'text', text: 'call ' + ++calls }],
            structuredContent: { pid: process.pid },
            _meta: { private: 'view-only' },
        };
    if (!result) throw Error('Unexpected method: ' + method);
    console.log(JSON.stringify({ id, jsonrpc: '2.0', result }));
}

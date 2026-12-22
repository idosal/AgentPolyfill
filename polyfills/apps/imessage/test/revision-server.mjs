// A small MCP server that speaks one revision only: `2025-11-25`, which opens
// with initialize, or `2026-07-28`, which has none and wants the revision in
// every request. Over HTTP (serveHttp), or over stdio when run:
//   node revision-server.mjs <revision> [exit]
// With `exit` it ends on a request it doesn't know, as some 2025 servers do.
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const info = {name:'Revisions', version:'1'};
const capabilities = {tools:{listChanged:true}, resources:{}};
const tools = [
    {name:'show', inputSchema:{type:'object'}, _meta:{ui:{resourceUri:'ui://revisions/app'}}},
    {name:'add', inputSchema:{type:'object'}, _meta:{ui:{visibility:['app']}}}
];
const subscription = 'io.modelcontextprotocol/subscriptionId';

/** The answer to one message, or undefined where there is none. `notify` sends a message of the server's own. */
export function answerer(revision) {
    const modern = revision === '2026-07-28';
    let ready = modern, listener;
    return ({id, method, params}, notify = () => {}) => {
        const error = (code, message, data) => ({jsonrpc:'2.0', id, error:{code, message, ...(data && {data})}});
        const result = value => ({jsonrpc:'2.0', id, result:{...value, ...(modern && {resultType:'complete'})}});
        const cached = value => result({...value, ...(modern && {ttlMs:60_000, cacheScope:'private'})});
        if (id === undefined) return undefined;
        if (modern) {
            const asked = params?._meta?.['io.modelcontextprotocol/protocolVersion'] ?? params?.protocolVersion;
            if (asked !== revision) return error(-32022, 'Unsupported protocol version: ' + asked, {requested:asked, supported:[revision]});
            if (method === 'server/discover') return cached({supportedVersions:[revision], capabilities, _meta:{'io.modelcontextprotocol/serverInfo':info}});
            if (method === 'subscriptions/listen') {
                listener = id;
                notify({jsonrpc:'2.0', method:'notifications/subscriptions/acknowledged',
                    params:{_meta:{[subscription]:id}, notifications:params.notifications}});
                return undefined;
            }
        } else if (method === 'initialize') {
            ready = true;
            return result({protocolVersion:revision, capabilities, serverInfo:info});
        }
        if (!ready) return error(-32600, 'Not initialized');
        switch (method) {
            // A page at a time, so that the second tool needs the cursor.
            case 'tools/list': return cached(params?.cursor ? {tools:[tools[1]]} : {tools:[tools[0]], nextCursor:'2'});
            case 'resources/list': return cached({resources:[{uri:'ui://revisions/app', name:'app'}]});
            case 'resources/read': return cached({contents:[{uri:params.uri, mimeType:'text/html;profile=mcp-app', text:'<p>' + revision + '</p>'}]});
            case 'tools/call':
                notify({jsonrpc:'2.0', method:'notifications/tools/list_changed', ...(modern && {params:{_meta:{[subscription]:listener}}})});
                return result({content:[{type:'text', text:params.name + ' ' + JSON.stringify(params.arguments)}], _meta:{private:true}});
        }
        return error(-32601, 'Method not found');
    };
}

/** Serves the revision over HTTP. With `sessions`, a 2025 server names one, also as it refuses a request that has none. */
export async function serveHttp(revision, sessions = true) {
    const answer = answerer(revision), methods = [];
    let last = 0;
    const server = createServer(async (req, res) => {
        if (req.method === 'DELETE') { methods.push('DELETE ' + req.headers['mcp-session-id']); res.writeHead(200).end(); return; }
        if (req.method !== 'POST') { res.writeHead(405).end(); return; }
        const chunks = []; for await (const chunk of req) chunks.push(chunk);
        const message = JSON.parse(Buffer.concat(chunks));
        methods.push(message.method);
        const headers = {'content-type':'application/json'};
        let status = 200, body;
        if (revision === '2026-07-28') {
            if (message.method === 'subscriptions/listen') {
                res.writeHead(200, {'content-type':'text/event-stream'});
                answer(message, event => res.write('data: ' + JSON.stringify(event) + '\n\n'));
                return;
            }
            const headed = req.headers['mcp-protocol-version'] === revision && req.headers['mcp-method'] === message.method;
            body = headed || message.method === 'initialize' ? answer(message) : {jsonrpc:'2.0', id:message.id, error:{code:-32020, message:'Header mismatch'}};
            if (body?.error) status = 400;
        } else if (!sessions) body = answer(message);
        else {
            const opening = message.method === 'initialize';
            if (opening || !req.headers['mcp-session-id']) headers['mcp-session-id'] = 'session-' + ++last;
            if (opening || req.headers['mcp-session-id'] === 'session-' + last) body = answer(message);
            else { status = 400; body = {jsonrpc:'2.0', id:message.id, error:{code:-32600, message:'Bad Request: Missing session ID'}}; }
        }
        if (!body) { res.writeHead(202).end(); return; }
        res.writeHead(status, headers).end(JSON.stringify(body));
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    return {url:'http://127.0.0.1:' + server.address().port + '/mcp', methods,
        close() { server.closeAllConnections(); server.close(); }};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const answer = answerer(process.argv[2]);
    const send = message => process.stdout.write(JSON.stringify(message) + '\n');
    for await (const line of createInterface({input:process.stdin})) {
        const reply = answer(JSON.parse(line), send);
        if (reply?.error && process.argv[3] === 'exit') process.exit(1);
        if (reply) send(reply);
    }
}

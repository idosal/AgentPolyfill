// Test fixture. One task result carries a view and a file. No resource read or
// second tools/call is needed to retrieve the finished report.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const report = { name:'slow', inputSchema:{ type:'object', properties:{} }, _meta:{ ui:{ resourceUri:'ui://demo/report' } } };
const extensions = { 'io.modelcontextprotocol/tasks':{}, 'io.modelcontextprotocol/files':{} };
const createdAt = new Date().toISOString();
const task = { taskId:'upstream', createdAt, lastUpdatedAt:createdAt, ttlMs:60000, pollIntervalMs:100 };
const downloads = [{name:'report.txt', mimeType:'text/plain', size:6, credentials:'omit', url:'http://127.0.0.1:44005/report?token=private-signature'}];
for await (const line of createInterface({ input:process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (process.argv[2]) appendFileSync(process.argv[2], method + '\n');
    if (id === undefined) continue;
    const offered = params?._meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions;
    if (process.argv[2] && (method === 'tools/call' || method === 'tasks/get')) {
        if (!offered?.['io.modelcontextprotocol/ui'] || !offered?.['io.modelcontextprotocol/files']?.download ||
            offered['io.modelcontextprotocol/files'].upload) throw Error('Missing or excessive result capabilities');
    }
    const base = {resultType:'complete', _meta:{'io.modelcontextprotocol/serverInfo':{name:'jobs', version:'1.0.0'}}};
    let result;
    switch (method) {
        case 'server/discover':
            result = {...base, supportedVersions:['2026-07-28'], capabilities:{tools:{}, extensions}, ttlMs:0, cacheScope:'private'};
            break;
        case 'tools/list':
            result = {...base, tools:[report], ttlMs:0, cacheScope:'private'};
            break;
        case 'tools/call':
            result = {...task, resultType:'task', status:'working', statusMessage:'Rendering report'};
            break;
        case 'tasks/get':
            result = {...base, ...task, status:'completed', result:{content:[{type:'text', text:'report'}],
                _meta:{'io.modelcontextprotocol/files':{downloads}}}};
            break;
        default:
            // What a server without this method answers. Tasks asks for subscriptions/listen, which is optional.
            console.log(JSON.stringify({jsonrpc:'2.0', id, error:{code:-32601, message:'Method not found'}}));
            continue;
    }
    console.log(JSON.stringify({jsonrpc:'2.0', id, result}));
}

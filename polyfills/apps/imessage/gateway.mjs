import http from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { approvalJSON } from './web/approval-text.mjs';
import { serveView } from './serve-view.mjs';
import { discoverApps, openApp } from './app-session.mjs';

const [configPath, name, toolName, argumentJSON = '{}'] = process.argv.slice(2);
if (!configPath || !name) throw Error('Usage: node gateway.mjs CONFIG SERVER [TOOL [JSON_ARGUMENTS]]');
const config = JSON.parse(await readFile(configPath, 'utf8')).mcpServers?.[name];
if (!config) throw Error('Unknown MCP server');
if (!toolName) {
    console.log(JSON.stringify(await discoverApps(config), null, 2));
    process.exit(0);
}

const listeners = [], roles = {};
let view, reviewers=0, stopped=false;
const reviewGuest = async (method, params) => {
    if (!process.stdin.isTTY || reviewers) return false;
    ++reviewers;
    const io = createInterface({input:process.stdin, output:process.stderr});
    try {
        const label = approvalJSON({server:name, method, params});
        if (label.length > 16000) return false;
        return await io.question('Allow a message recipient to run '+label+'? Type allow: ',
            {signal:AbortSignal.timeout(60000)}) === 'allow';
    } catch { return false; } finally { io.close(); --reviewers; }
};
async function listen(role, port) {
    const server = http.createServer((req,res) => {
        if (!view) {res.writeHead(503).end(); return;}
        view.handle(role,req,res).catch(() => { if (!res.headersSent) res.writeHead(400).end('{}'); else res.destroy(); });
    });
    server.listen(port, '127.0.0.1');
    await once(server,'listening');
    listeners.push(server);
    const supplied = process.env['IMESSAGE_'+role.toUpperCase()+'_ORIGIN'];
    const origin = supplied ? new URL(supplied).origin : 'http://127.0.0.1:'+server.address().port;
    if (supplied && (!origin.startsWith('https://') || supplied !== origin)) throw Error('Expected a distinct HTTPS origin');
    roles[role] = {origin};
}
async function close() {
    if (stopped) return;
    stopped = true;
    for (const server of listeners) { server.close(); server.closeAllConnections(); }
    await view?.close();
}
try {
    for (const role of ['host','proxy','view']) await listen(role,Number(process.env['IMESSAGE_'+role.toUpperCase()+'_PORT'] ?? 0));
    if (new Set(Object.values(roles).map(r=>r.origin)).size !== 3) throw Error('Use three distinct origins');
    const app = await openApp({...config,view_origin:roles.view.origin},toolName,JSON.parse(argumentJSON));
    view = serveView(app, name, roles, {reviewGuest, isolatedView: !process.env.IMESSAGE_VIEW_ORIGIN});
    app.onClose(close);
    process.once('SIGINT',close); process.once('SIGTERM',close);
    setTimeout(close,60*60*1000).unref();
    console.log('Open in MCP Apps in Messages:\n'+view.url);
} catch(error) { await close(); throw error; }

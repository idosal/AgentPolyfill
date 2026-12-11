import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
    CallToolRequestSchema, ListToolsRequestSchema, isInitializeRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { requestBody } from '../imessage/http-body.mjs';
import { toolDispatches } from './sessions.mjs';

function rpcError(res, status, message, id = null) {
    res.writeHead(status, {'content-type':'application/json'});
    res.end(JSON.stringify({jsonrpc:'2.0', id, error:{code:-32000, message}}));
}
const exact = (received, expected) => {
    const a = Buffer.from(received ?? ''), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
};

export function mobileConnector({origin, token, listTools, callTool, now = Date.now}) {
    const sessions = new Map();
    let initializing = 0, closed = false;
    const idleMs = 60 * 60_000;

    function prune() {
        for (const [id, session] of sessions) {
            if (session.lastSeen + idleMs <= now()) {
                sessions.delete(id);
                void session.transport.close();
            }
        }
    }
    return {
        prune,
        async close() {
            closed = true;
            await Promise.allSettled([...sessions.values()].map(session => session.transport.close()));
        },
        async handle(req, res) {
            if (req.headers.origin !== undefined && req.headers.origin !== origin) {
                return rpcError(res,403,'Origin unavailable.');
            }
            if (!exact(req.headers.authorization, 'Bearer ' + token)) {
                res.setHeader('WWW-Authenticate','Bearer');
                return rpcError(res,401,'Bearer authentication required.');
            }
            if (closed) return rpcError(res,503,'The connector is stopping.');
            prune();
            const id = req.headers['mcp-session-id'];
            let body;
            if (req.method === 'POST') {
                try { body = await requestBody(req); }
                catch { return rpcError(res,400,'Invalid MCP request body.'); }
                if (!body || typeof body !== 'object' || Array.isArray(body)) {
                    return rpcError(res,400,'Expected one JSON-RPC message.');
                }
            }
            if (id) {
                const session = sessions.get(id);
                if (!session) return rpcError(res,404,'MCP session unavailable.');
                session.lastSeen = now();
                if (req.method === 'POST' && body?.method === 'tools/call' &&
                    (typeof body.id === 'number' || typeof body.id === 'string')) {
                    let fresh;
                    try { fresh = session.dispatches.reserve(body.id); }
                    catch { return rpcError(res,429,'MCP session call limit reached.',body.id); }
                    if (!fresh) return rpcError(res,409,'This tool request ID was already used.',body.id);
                }
                return session.transport.handleRequest(req,res,body);
            }
            if (req.method !== 'POST' || !isInitializeRequest(body)) {
                return rpcError(res,400,'An initialized MCP session is required.');
            }
            if (sessions.size + initializing >= 32) return rpcError(res,503,'The connector is busy.');
            initializing++;
            const session = {lastSeen:now(), dispatches:toolDispatches()};
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator:() => randomBytes(32).toString('base64url'),
                enableJsonResponse:true,
                onsessioninitialized: id => { if (!closed) sessions.set(id,session); },
                onsessionclosed: id => sessions.delete(id),
            });
            session.transport = transport;
            const server = new Server({name:'AgentPolyfill Mobile Apps',version:'0.1.0'},
                {capabilities:{tools:{}}, instructions:'Use the returned launch link. To refresh an expired link, call reopen_app with its result ID. Use get_app_context only for context the user chose to send back.'});
            server.setRequestHandler(ListToolsRequestSchema, async () => ({tools:await listTools()}));
            server.setRequestHandler(CallToolRequestSchema, async ({params}) => {
                try { return await callTool(params.name, params.arguments ?? {}); }
                catch {
                    return {isError:true,content:[{type:'text',text:'The requested tool is unavailable or did not complete. This request was not retried.'}]};
                }
            });
            transport.onclose = () => sessions.delete(transport.sessionId);
            try {
                await server.connect(transport);
                await transport.handleRequest(req,res,body);
            } finally {
                initializing--;
                if (!sessions.has(transport.sessionId)) await transport.close();
            }
        },
    };
}

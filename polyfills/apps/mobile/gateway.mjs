import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectServer } from '../imessage/app-session.mjs';
import { captureAppSnapshot } from '../imessage/app-snapshot.mjs';
import { permissions, viewPolicies } from '../imessage/serve-view.mjs';
import { requestBody } from '../imessage/http-body.mjs';
import { sandboxPage } from '../pi/sandbox.mjs';
import { mobileConfig } from './config.mjs';
import { mobileConnector } from './connector.mjs';
import { retainedMobileResults } from './retention.mjs';
import { approvalTickets, mobileSessions } from './sessions.mjs';

const sandbox = 'allow-scripts allow-same-origin';
const json = 'application/json';
const html = 'text/html; charset=utf-8';
const idPattern = /^[a-f0-9]{32}$/;
const viewPath = /^\/frame\/([A-Za-z0-9_-]{43})$/;
const toolName = /^[A-Za-z0-9_.-]+$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const size = value => Buffer.byteLength(JSON.stringify(value));
const errorResult = text => ({isError:true, content:[{type:'text',text}]});
const textResult = text => ({content:[{type:'text',text}]});
const appTool = tool => typeof tool._meta?.ui?.resourceUri === 'string' && tool._meta.ui.resourceUri.startsWith('ui://');
const extraTool = (name, description) => ({name, description, annotations:{readOnlyHint:true},
    inputSchema:{type:'object',properties:{id:{type:'string',pattern:idPattern.source}},required:['id'],additionalProperties:false}});
const extraTools = [
    extraTool('reopen_app','Get a fresh one-time mobile launch link for a previous result ID without running the opening tool again.'),
    extraTool('get_app_context','Read context the user approved in Send back to agent for this result ID.'),
];

function respond(res, status, data, type = json) {
    res.writeHead(status, {'content-type':type});
    res.end(type === json ? JSON.stringify(data) : data);
}

function modelContent(result) {
    return (result.content ?? []).filter(block => !block.annotations?.audience || block.annotations.audience.includes('assistant'))
        .map(({_meta, ...block}) => {
            if (block.type !== 'resource') return block;
            const {_meta: resourceMeta, ...resource} = block.resource;
            return {...block, resource};
        });
}

function exposed(source, {name, title, description, inputSchema, annotations, outputSchema, ...tool}) {
    const publicName = source + '__' + name;
    if (!toolName.test(name) || publicName.length > 128) return;
    const hasView = appTool(tool);
    return {name:publicName, title, description, inputSchema, annotations, ...(!hasView && {outputSchema})};
}

function validatedContext(method, params) {
    const message = method === 'ui/message';
    const fields = message ? ['role','content'] : ['content','structuredContent'];
    if (!object(params) || Object.keys(params).some(key => !fields.includes(key)) || size(params) > 4096 ||
        (message && (params.role !== 'user' || !params.content?.length)) ||
        (params.content !== undefined && (!Array.isArray(params.content) ||
            params.content.some(block => !object(block) || block.type !== 'text' || typeof block.text !== 'string' ||
                Object.keys(block).some(key => key !== 'type' && key !== 'text')))) ||
        (params.structuredContent !== undefined && !object(params.structuredContent))) return;
    return {method, ...params};
}

export async function createMobileGateway(settings, {env = process.env, now = Date.now,
    claimMs, browserMs, liveMs = 30 * 60_000, connect = connectServer, snapshot = captureAppSnapshot} = {}) {
    const config = mobileConfig(settings,env);
    const [shell, script, css] = await Promise.all(['web/index.html','dist/host.js','web/host.css']
        .map(file => readFile(new URL(file,import.meta.url))));
    const store = retainedMobileResults(config);
    const sessions = mobileSessions({store, host:config.host.origin, now, claimMs, browserMs});
    const tickets = approvalTickets({now});
    const live = new Map(), running = new Set();
    let stopped = false, snapshots = 0, opening = 0;
    const previewAbort = new AbortController();
    const hostPolicy = viewPolicies({host:config.host, proxy:config.proxy, view:config.host},{}).host +
        "; form-action 'none'; object-src 'none'";
    const consistentCsp = csp => Object.fromEntries(Object.entries(csp).map(([key, sources]) => [key,
        sources.filter(source => source === 'blob:' || /^https:\/\//i.test(source) ||
            (key === 'connectDomains' && /^wss:\/\//i.test(source)))]));
    const sourceConfig = (source, id) => ({...config.servers.get(source), view_origin:config.viewOrigin(id)});
    const checkLive = id => {
        const entry = live.get(id);
        if (entry && entry.expires > now()) return entry;
        if (entry) {
            live.delete(id);
            void entry.close().catch(() => {});
        }
    };

    function prune() {
        sessions.prune();
        connector.prune();
        store.prune(now());
        for (const id of live.keys()) checkLive(id);
    }

    async function listTools() {
        const catalogs = await Promise.allSettled([...config.servers.keys()].map(async source => {
            const upstream = await connect(sourceConfig(source,'0'.repeat(32)));
            try { return (await upstream.modelTools()).map(tool => exposed(source, tool)).filter(Boolean); }
            finally { await upstream.close(); }
        }));
        return [...catalogs.flatMap(result => result.status === 'fulfilled' ? result.value : []), ...extraTools];
    }

    function launch(id, record, originalText = [], thumbnail) {
        const url = sessions.issue(id,record);
        const instruction = url ? 'Open app: ' + url + '\n' : 'A launch link is temporarily unavailable.\n';
        return {content:[
            ...originalText,
            ...(thumbnail ? [{type:'image',mimeType:thumbnail.mimeType,data:thumbnail.data}] : []),
            {type:'text', text:instruction + 'Result ID: ' + id +
                '\nUse reopen_app for a fresh link and get_app_context for a user-approved reply.'},
        ],structuredContent:{id,...(url && {url})}};
    }

    async function capture(source, name, args) {
        if (opening >= 8 || live.size + opening >= 32) return errorResult('The gateway is busy. No tool was run.');
        opening++;
        const id = randomBytes(16).toString('hex');
        let upstream, leased = false;
        try {
            upstream = await connect(sourceConfig(source,id));
            if (stopped) throw Error('Gateway stopped.');
            let dispatched = false;
            const app = await upstream.invoke(name,args,{dispatchTool: send => {
                if (stopped) throw Error('Gateway stopped.');
                // Follow-ups use the saved session, while only one dispatch is
                // allowed before the capture has finished.
                if (!leased && dispatched) throw Error('Opening tool already dispatched.');
                dispatched = true;
                return send();
            }});
            if (stopped) throw Error('Gateway stopped.');
            const content = modelContent(app.result);
            if (app.html === undefined) return {content, structuredContent:app.result.structuredContent, isError:app.result.isError};
            const {tool, args:originalArgs, result, html:originalHtml, warnings, prefersBorder, sha256} = app;
            const recorded = {tool, args:originalArgs, result, html:originalHtml, warnings, prefersBorder,
                csp:consistentCsp(app.csp), sha256, source};
            const time = now(), expires = time + config.retentionMs;
            try { store.save(id,expires,recorded,time); }
            catch { return {content:[...content.filter(block => block.type === 'text'),
                {type:'text',text:'The opening tool completed, but its app could not be retained.'}], isError:result.isError}; }
            live.set(id,{prepare:app.prepare, list:app.list, capabilities:app.capabilities, close:upstream.close,
                expires:Math.min(expires,time + liveMs)});
            upstream.onClose(() => live.delete(id));
            leased = true;
            let thumbnail;
            if (config.preview && snapshots < 2) {
                snapshots++;
                try { thumbnail = await snapshot({...recorded,csp:{}},source,previewAbort.signal); }
                catch { /* A preview is optional. The captured result is already saved. */ }
                finally { snapshots--; }
            }
            return {...launch(id,{expires},content.filter(block => block.type === 'text'),thumbnail),isError:result.isError};
        } finally {
            opening--;
            if (upstream && !leased) await upstream.close();
        }
    }

    async function callTool(name,args) {
        if (stopped) throw Error('Gateway stopped.');
        if (extraTools.some(tool => tool.name === name)) {
            const {id} = args;
            if (!idPattern.test(id ?? '') || Object.keys(args).length !== 1) return errorResult('A result ID is required.');
            const record = store.read(id,now());
            if (!record) return errorResult('This result expired or is unavailable.');
            if (name === 'reopen_app') return launch(id,record);
            if (!record.context) return textResult('The user has not approved a reply for this result.');
            return {...textResult('User-approved app reply for result ' + id + '\n' + JSON.stringify(record.context)),
                structuredContent:{id, ...record.context}};
        }
        const split = name.indexOf('__');
        const source = name.slice(0,split), upstreamName = name.slice(split+2);
        if (split < 1 || !config.servers.has(source) || !toolName.test(upstreamName) || name.length > 128 ||
            !config.servers.get(source).tools.includes(upstreamName) || !object(args)) return errorResult('Tool unavailable.');
        return capture(source,upstreamName,args);
    }

    const connector = mobileConnector({origin:config.host.origin, token:config.token, listTools, callTool, now});
    const timer = setInterval(prune, 30_000);
    timer.unref();

    function metadata(grant, record) {
        return {id:grant.id, source:record.source, tool:record.tool.name, title:record.tool.title,
            sha256:record.sha256, warnings:record.warnings, csp:record.csp, adapter:config.adapter,
            ...(config.returnUrl && {returnUrl:config.returnUrl}), ...(config.whatsapp && {whatsapp:true})};
    }

    async function wakeAgent(id, method) {
        const hook = config.hook;
        if (!hook) return;
        try {
            const response = await fetch(hook.url,{method:'POST',redirect:'error',credentials:'omit',
                signal:AbortSignal.timeout(5000),headers:{'content-type':json,
                    ...(hook.token && {authorization:'Bearer ' + hook.token})},
                body:JSON.stringify({event:'app_context_approved',adapter:config.adapter,id,method})});
            await response.body?.cancel().catch(() => {});
            return response.ok;
        } catch { return false; }
    }

    async function offer(grant, method, params, record) {
        if (!grant.csp || !object(params)) return;
        if (method === 'ui/update-model-context' || method === 'ui/message') {
            const context = validatedContext(method,params);
            if (!context) return;
            const ticket = tickets.offer(grant,async () => {
                if (!sessions.current(grant) || !store.saveContext(grant.id,context,now())) throw Error('Result unavailable.');
                console.error(JSON.stringify({source:record.source,method,approved:true}));
                const wake = await wakeAgent(grant.id,method);
                return {saved:true,...(wake !== undefined && {wake})};
            });
            if (ticket) return {ticket};
            return;
        }
        const entry = checkLive(grant.id);
        if (!entry || config.followups === 'off') return;
        const tools = entry.capabilities.serverTools, resources = entry.capabilities.serverResources;
        if ((method === 'tools/list' && tools) ||
            (['resources/list','resources/templates/list'].includes(method) && resources)) {
            if (Object.keys(params).some(key => key !== 'cursor') ||
                (params.cursor !== undefined && typeof params.cursor !== 'string')) return;
            return {result:await entry.list(method,params)};
        }
        const isTool = method === 'tools/call' && tools;
        const isRead = method === 'resources/read' && resources;
        if ((!isTool && !isRead) || size(params) > 16_000 ||
            (isTool && (typeof params.name !== 'string' || (params.arguments !== undefined && !object(params.arguments)) ||
                Object.keys(params).some(key => key !== 'name' && key !== 'arguments'))) ||
            (isRead && (typeof params.uri !== 'string' || Object.keys(params).length !== 1))) return;
        const checkDispatch = () => {
            if (!sessions.current(grant) || checkLive(grant.id) !== entry) throw Error('Original session unavailable.');
        };
        let auto = false;
        const execute = await entry.prepare(method,params,{checkDispatch,inspectTool(tool) {
            auto = tool.annotations?.readOnlyHint === true &&
                config.servers.get(record.source).autoReadOnlyTools?.includes(tool.name);
        }});
        checkDispatch();
        const dispatch = () => {
            checkDispatch();
            console.error(JSON.stringify({source:record.source,method,approved:true,automatic:auto}));
            return execute();
        };
        if (auto) return {result:await dispatch()};
        const ticket = tickets.offer(grant,dispatch);
        if (ticket) return {ticket};
    }

    async function browser(req,res,path) {
        if (req.method === 'GET') {
            if (path === '/app') return respond(res,200,shell,html);
            if (path === '/host.js') return respond(res,200,script,'text/javascript; charset=utf-8');
            if (path === '/host.css') return respond(res,200,css,'text/css; charset=utf-8');
        }
        if (req.method !== 'POST' || req.headers.origin !== config.host.origin ||
            req.headers['content-type']?.split(';')[0] !== json) return respond(res,403,{});
        let data;
        try { data = await requestBody(req); }
        catch { return respond(res,400,{}); }
        if (!object(data)) return respond(res,400,{});
        if (path === '/claim') {
            const claimed = sessions.claim(data.secret);
            if (!claimed) return respond(res,403,{});
            const {bearer,grant,record} = claimed;
            return respond(res,200,{bearer,...metadata(grant,record)});
        }
        const auth = req.headers.authorization;
        const grant = auth?.startsWith('Bearer ') && sessions.browser(auth.slice(7));
        if (!grant) return respond(res,403,{});
        if (path === '/close') {
            sessions.revoke(grant);
            return respond(res,200,{});
        }
        const record = store.read(grant.id,now());
        if (!record) return respond(res,404,{});
        if (path === '/mount') {
            if (grant.csp || typeof data.external !== 'boolean') return respond(res,409,{});
            grant.csp = data.external ? record.csp : {};
            const entry = config.followups === 'off' ? undefined : checkLive(grant.id);
            const {tool,args,result,html:originalHtml,prefersBorder} = record;
            return respond(res,200,{tool,args,result,html:originalHtml,prefersBorder,csp:grant.csp,
                proxy:config.proxy.origin + '/frame/' + grant.frame,
                capabilities:{
                    ...(entry?.capabilities.serverTools && {serverTools:{}}),
                    ...(entry?.capabilities.serverResources && {serverResources:{}}),
                }});
        }
        if (path === '/offer') {
            const proposed = await offer(grant,data.method,data.params,record);
            return respond(res,proposed ? 200 : 403,proposed ?? {});
        }
        if (path === '/decision') {
            const decided = await tickets.decide(grant,data.ticket,data.allow);
            return respond(res,decided ? 200 : 403,decided ?? {});
        }
        return respond(res,404,{});
    }

    async function route(req,res) {
        res.setHeader('cache-control','no-store');
        res.setHeader('x-content-type-options','nosniff');
        res.setHeader('referrer-policy','no-referrer');
        res.setHeader('permissions-policy',permissions);
        const name = req.headers.host, path = req.url;
        if (stopped) return respond(res,503,{});
        if (name === config.host.host) {
            res.setHeader('content-security-policy',hostPolicy);
            res.setHeader('x-frame-options','DENY');
            res.setHeader('cross-origin-resource-policy','same-origin');
            if (path === '/mcp') return connector.handle(req,res);
            return browser(req,res,path);
        }
        if (req.method !== 'GET' || !(name === config.proxy.host || config.expectedViewHost(name ?? ''))) return respond(res,404,{});
        const match = viewPath.exec(path);
        const grant = match && sessions.frame(match[1]);
        const record = grant?.csp && store.read(grant.id,now());
        if (!record) return respond(res,404,{});
        const view = new URL(config.viewOrigin(grant.id));
        const policies = viewPolicies({host:config.host,proxy:config.proxy,view},grant.csp,true);
        if (name === config.proxy.host) {
            res.setHeader('content-security-policy',policies.proxy + "; base-uri 'none'; form-action 'none'");
            return respond(res,200,sandboxPage(config.host.origin,view.origin + path,record.sha256,sandbox),html);
        }
        if (name !== view.host) return respond(res,404,{});
        res.setHeader('content-security-policy',policies.view + "; worker-src 'none'");
        return respond(res,200,record.html,html);
    }

    const server = createServer({requestTimeout:30_000},(req,res) => {
        const request = route(req,res).catch(() => {
            if (res.headersSent) res.end();
            else respond(res,400,{});
        });
        running.add(request);
        void request.finally(() => running.delete(request));
    });
    let closing;
    async function shutdown() {
        stopped = true;
        clearInterval(timer);
        previewAbort.abort();
        server.close();
        server.closeAllConnections();
        await connector.close();
        await Promise.allSettled([...running]);
        await Promise.allSettled([...live.values()].map(entry => entry.close()));
        store.close();
    }
    return {server, close:() => closing ??= shutdown()};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const [, , configFile, option, source] = process.argv;
    if (!configFile || (option && option !== '--stdio-passthrough')) {
        throw Error('Usage: node gateway.mjs CONFIG.json [--stdio-passthrough SOURCE]');
    }
    const settings = JSON.parse(await readFile(configFile,'utf8'));
    if (option === '--stdio-passthrough') {
        const upstream = Object.hasOwn(settings.servers ?? {},source) && settings.servers[source];
        if (!upstream?.command || upstream.url) throw Error('Choose a configured stdio source.');
        const child = spawn(upstream.command,upstream.args ?? [],{cwd:upstream.cwd,stdio:'inherit',
            env:{...getDefaultEnvironment(),...upstream.env}});
        for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => child.kill(signal));
        child.on('exit',code => { process.exitCode = code ?? 1; });
    } else {
        const port = settings.port ?? 8765;
        const gateway = await createMobileGateway(settings);
        gateway.server.listen(port,'127.0.0.1',() => console.error('Mobile gateway listening on 127.0.0.1:' + port));
        for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => { void gateway.close(); });
    }
}

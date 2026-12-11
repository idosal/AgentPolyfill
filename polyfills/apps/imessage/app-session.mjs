import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { ToolListChangedNotificationSchema, ResourceListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { modelVisible, resourceUri } from '../pi/native.mjs';
import { piDomainSources } from '../pi/policy.mjs';

const mime = 'text/html;profile=mcp-app';
const appUri = (config, tool) => config.stableAppsOnly ? tool._meta?.ui?.resourceUri : resourceUri(tool);
const catalogTimeoutMs = 10_000;
const maxPages = 100, maxEntries = 2000;
const appVisible = tool => tool._meta?.ui?.visibility === undefined ||
    (Array.isArray(tool._meta.ui.visibility) && tool._meta.ui.visibility.includes('app'));

async function pages(list, field) {
    const rows = [], seen = new Set();
    const deadline = performance.now() + catalogTimeoutMs;
    let cursor;
    for (let n = 0; n < maxPages; n++) {
        const timeout = Math.ceil(deadline - performance.now());
        if (timeout <= 0) throw Error('Catalog discovery timed out.');
        const page = await list(cursor ? { cursor } : {}, {timeout});
        if (page[field].length > maxEntries - rows.length) throw Error('Catalog entry limit exceeded.');
        rows.push(...page[field]);
        cursor = page.nextCursor;
        if (!cursor) return rows;
        if (seen.has(cursor)) throw Error('Invalid catalog cursor.');
        seen.add(cursor);
    }
    throw Error('Catalog page limit exceeded.');
}

async function connect(config) {
    const client = new Client({ name: config.clientName ?? 'agentpolyfill-imessage', version: '0.1.0' }, {
        capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [mime] } } },
    });
    let httpSession;
    async function fetchSession(input, init) {
        const response = await fetch(input, init);
        const next = response.headers.get('mcp-session-id');
        if (httpSession && ((next && next !== httpSession) || response.status === 404)) {
            void response.body?.cancel().catch(() => {});
            await client.close();
            throw Error('The original HTTP session ended.');
        }
        if (next) httpSession = next;
        return response;
    }
    const transport = config.url
        ? new StreamableHTTPClientTransport(new URL(config.url), {fetch:fetchSession, requestInit: {
            headers: config.headers, redirect: 'error', credentials: 'omit',
        }})
        : new StdioClientTransport({command: config.command, args: config.args ?? [], cwd: config.cwd,
            env: config.env, stderr: 'ignore'});
    // Initialization also sends a notification. Close the transport if either
    // part of the handshake stalls before discovery can start.
    const handshake = setTimeout(() => { void client.close(); }, catalogTimeoutMs);
    try {
        await client.connect(transport, {timeout:catalogTimeoutMs});
        const close = async () => {
            if (!transport.sessionId) return client.close();
            // Closing the transport aborts a server that stalls while processing DELETE.
            const timeout = setTimeout(() => { void client.close(); }, 2000);
            try { await transport.terminateSession(); }
            finally { clearTimeout(timeout); await client.close(); }
        };
        return {client, close, sessionBound: () => Boolean(httpSession)};
    } catch (error) {
        await client.close();
        throw error;
    } finally { clearTimeout(handshake); }
}

function permitted(config, tools) {
    return config.tools ? tools.filter(tool => config.tools.includes(tool.name)) : tools;
}

async function catalog(client, config) {
    return permitted(config, await pages((params, options) => client.listTools(params, options), 'tools'));
}

export async function discoverApps(config) {
    const {client, close} = await connect(config);
    try {
        const apps = (await catalog(client, config)).filter(tool =>
            modelVisible(tool) && typeof appUri(config, tool) === 'string' && appUri(config, tool).startsWith('ui://'));
        return apps.map(({name, description, inputSchema}) => ({name, description, inputSchema}));
    } finally { await close(); }
}

export async function connectServer(config) {
    const {client, close, sessionBound} = await connect(config);
    try {
        const caps = client.getServerCapabilities() ?? {};
        const tools = () => catalog(client, config);
        const revisions = {tools:0, resources:0};
        const watch = (kind, schema) => {
            if (!caps[kind]?.listChanged) return {};
            client.setNotificationHandler(schema, () => { revisions[kind]++; });
            return {listChanged:true};
        };
        const capabilities = {...(caps.tools && {serverTools:watch('tools', ToolListChangedNotificationSchema)}),
            ...(caps.resources && {serverResources:watch('resources', ResourceListChangedNotificationSchema)})};
        return {close, onClose(fn) {client.onclose=fn;}, async modelTools() {return (await tools()).filter(modelVisible);},
            async invoke(name, args, {expectedTool, requireView=false, directEligible=config.directEligible, dispatchTool = send => send()}={}) {
                if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('Expected tool arguments.');
                const callTool = (name, args) => dispatchTool(() => client.callTool({name,arguments:args}));
                const tool = (await tools()).find(t => t.name === name && modelVisible(t));
                if (!tool) throw Error('Tool unavailable.');
                const uri = appUri(config, tool);
                if (expectedTool && !isDeepStrictEqual(expectedTool, tool)) throw Error('Tool definition changed before execution.');
                const hasAppUri = typeof uri === 'string' && uri.startsWith('ui://');
                if (config.stableAppsOnly && hasAppUri && !caps.resources) throw Error('The app server has no resource capability.');
                if ((config.directCapture && (!directEligible || sessionBound())) || !hasAppUri || !caps.resources) {
                    if (requireView) throw Error('Tool has no app resource.');
                    return {result:await callTool(name,args)};
                }
                // UI-only resources may be absent from resources/list. Read the linked URI directly.
                const readView = async () => {
                    const contents = (await client.readResource({uri})).contents;
                    const resource = contents.find(r => r.uri === uri && r.mimeType === mime);
                    if (!resource) throw Error('Missing MCP Apps HTML.');
                    const html = resource.text ?? Buffer.from(resource.blob, 'base64').toString('utf8');
                    if (!html || Buffer.byteLength(html) > (config.maxHtmlBytes ?? 48 * 1024 * 1024)) throw Error('Invalid MCP Apps HTML.');
                    const digest = createHash('sha256').update(html).digest('hex');
                    const warnings = [];
                    if (/<meta\b[^>]*http-equiv\s*=\s*["']?refresh\b/i.test(html)) warnings.push('This view declares automatic navigation.');
                    if (/<(?:object|embed)\b/i.test(html)) warnings.push('This view declares embedded document content.');
                    if (config.blockedHashes?.includes(digest) || (config.allowedHashes && !config.allowedHashes.includes(digest)))
                        throw Error('UI resource rejected by the configured hash policy.');
                    let meta = resource._meta?.ui;
                    if (!meta) {
                        try {
                            const listed = await pages((params, options) => client.listResources(params, options), 'resources');
                            meta = listed.find(r => r.uri === uri)?._meta?.ui ?? {};
                        } catch (error) {
                            if (error.code !== -32601) throw error;
                            meta = {};
                        }
                    }
                    // The response being rendered governs network access. A cached or listed
                    // descriptor cannot add permissions omitted from this resources/read.
                    const csp = piDomainSources(resource._meta?.ui?.csp);
                    if (meta.domain && (config.directCapture || ![config.view_origin, new URL(config.view_origin).host].includes(meta.domain)))
                        throw Error('App requires a different view origin.');
                    console.error(JSON.stringify({method:'resources/read',phase:'before-tool',tool:name,sha256:digest,csp,warnings}));
                    return {html, digest, csp, warnings, meta, directUnsupported:Object.keys(meta).length > 0 || Object.keys(resource._meta?.ui ?? {}).length > 0};
                };
                let view;
                try { view = await readView(); }
                catch (error) {
                    if (!config.directCapture) throw error;
                    return {result:await callTool(name,args)};
                }
                const {html,digest,csp,warnings,meta,directUnsupported}=view;
                const target = async name => (await tools()).find(t => t.name === name && appVisible(t));
                const result = await callTool(name,args);
                return {
                    tool, args, result, html, sha256:digest, csp, warnings, directUnsupported, viewOrigin: config.view_origin, domain: meta.domain, prefersBorder: meta.prefersBorder,
                    revisions,
                    capabilities,
                    async prepare(method, params, {inspectTool, checkDispatch = () => {}} = {}) {
                        if (method === 'tools/call') {
                            const record = await target(params.name);
                            if (!record) throw Error('Unavailable app tool.');
                            inspectTool?.(record);
                            return async () => {
                                if (!isDeepStrictEqual(record, await target(params.name))) throw Error('Tool definition changed.');
                                checkDispatch();
                                return callTool(params.name, params.arguments ?? {});
                            };
                        }
                        if (method === 'resources/read') return () => {
                            checkDispatch();
                            return client.readResource({uri: params.uri});
                        };
                        throw Error('Unsupported app request.');
                    },
                    async list(method, params) {
                        if (method === 'tools/list') {
                            const page = await client.listTools(params);
                            return {...page, tools:permitted(config, page.tools.filter(appVisible))};
                        }
                        if (method === 'resources/list') return client.listResources(params);
                        if (method === 'resources/templates/list') return client.listResourceTemplates(params);
                        throw Error('Unsupported catalog.');
                    },
                };
            }
        };
    } catch (error) { await close(); throw error; }
}

export async function openApp(config, name, args) {
    const server = await connectServer(config);
    try {
        const app = await server.invoke(name,args,{requireView:true});
        return {...app,close:server.close,onClose:server.onClose};
    } catch (error) {await server.close(); throw error;}
}

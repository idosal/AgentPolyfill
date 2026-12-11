import { requestBody } from './http-body.mjs';
export { requestBody };
import { randomBytes, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { sandboxPage } from '../pi/sandbox.mjs';
import { piContentSecurityPolicy } from '../pi/policy.mjs';

const auditLevels = new Set([
    'debug',
    'info',
    'notice',
    'warning',
    'error',
    'critical',
    'alert',
    'emergency',
]);
const token = () => randomBytes(32).toString('base64url');
const htmlShell = await readFile(new URL('web/index.html', import.meta.url));
const hostJS = await readFile(new URL('dist/host.js', import.meta.url));
export const permissions = 'camera=(), microphone=(), geolocation=(), clipboard-write=(), display-capture=()';

export function viewPolicies(roles, csp, isolatedView = false) {
    // A blob document inherits its creator's CSP. Only a view on an exclusive
    // origin may include its own origin in that child's ancestor chain.
    const ancestors = [roles.proxy.origin, roles.host.origin];
    if (isolatedView && csp.frameDomains?.includes('blob:')) ancestors.push(roles.view.origin);
    return {
        view: piContentSecurityPolicy(csp) + '; frame-ancestors ' + ancestors.join(' '),
        proxy: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src " +
            roles.view.origin + '; frame-ancestors ' + roles.host.origin,
        host: "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src " +
            roles.proxy.origin + "; frame-ancestors 'none'; base-uri 'none'",
    };
}

// Five in-memory responses for an offline browser context. None of these origins
// resolve to the live gateway and the plan contains no owner or pairing credential.
export function snapshotDocuments(app, server) {
    const roles = {
        host: {origin:'https://host.invalid'}, proxy: {origin:'https://proxy.invalid'}, view: {origin:'https://app.invalid'},
    };
    const policies = viewPolicies(roles, app.csp);
    const documents = new Map();
    function add(method, role, path, type, body) {
        documents.set(method + ' ' + roles[role].origin + path, {body, headers:{
            'content-type':type, 'content-security-policy':policies[role], 'permissions-policy':permissions,
            'cache-control':'no-store', 'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer',
        }});
    }
    const html = 'text/html; charset=utf-8';
    const appURL = roles.view.origin + '/view';
    const proxyURL = roles.proxy.origin + '/proxy';
    add('GET','host','/app',html,htmlShell);
    add('GET','host','/host.js','text/javascript',hostJS);
    const digest = createHash('sha256').update(app.html).digest('hex');
    add('GET','proxy','/proxy',html,sandboxPage(roles.host.origin, appURL, digest, 'allow-scripts allow-same-origin'));
    add('GET','view','/view',html,app.html);
    const {tool, args, result, csp, prefersBorder} = app;
    add('POST','host','/session','application/json',JSON.stringify({tool, args, result, csp, prefersBorder,
        html:app.html, server, proxy:proxyURL, capabilities:{}, paired:true, snapshot:true}));
    return {url:roles.host.origin + '/app', documents};
}
function send(res, status, type, data) {
    res.writeHead(status, { 'content-type': type });
    res.end(data);
}
export function serveView(
    app,
    name,
    roles,
    { prefix = '', paired = false, reviewGuest = async () => false, updateContext, retained = false, isolatedView = false } = {},
) {
    const owner = token(),
        guest = token(),
        proxyPath = '/' + token(),
        viewPath = '/' + token();
    const policies = viewPolicies(roles, app.csp, isolatedView);
    const methods = new Set([
        'tools/call',
        'resources/read',
        'resources/list',
        'resources/templates/list',
        'tools/list',
    ]);
    let guestEnabled = false,
        stopped = false;
    const tickets = new Map();
    const hash = createHash('sha256').update(app.html).digest('hex');
    const proxyHTML = sandboxPage(
        roles.host.origin,
        roles.view.origin + prefix + viewPath,
        hash,
        'allow-scripts allow-same-origin',
    );
    async function handle(role, req, res) {
        res.setHeader('cache-control', 'no-store');
        res.setHeader('x-content-type-options', 'nosniff');
        res.setHeader('referrer-policy', 'no-referrer');
        res.setHeader('permissions-policy', permissions);
        const { origin } = roles[role];
        if (req.headers.host !== new URL(origin).host || stopped)
            return send(res, 404, 'text/plain', 'Unavailable');
        const path = req.url.slice(prefix.length);
        const html = 'text/html; charset=utf-8',
            json = 'application/json';
        if (role === 'view' && req.method === 'GET' && path === viewPath) {
            res.setHeader('content-security-policy', policies.view);
            return send(res, 200, html, app.html);
        }
        if (role === 'proxy' && req.method === 'GET' && path === proxyPath) {
            res.setHeader('content-security-policy', policies.proxy);
            return send(res, 200, html, proxyHTML);
        }
        if (role !== 'host') return send(res, 404, 'text/plain', 'Unavailable');
        res.setHeader('content-security-policy', policies.host);
        if (req.method === 'GET' && path === '/app') return send(res, 200, html, htmlShell);
        if (req.method === 'GET' && path === '/host.js') return send(res, 200, 'text/javascript', hostJS);
        if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['content-type'] !== json)
            return send(res, 403, json, '{}');
        const auth = req.headers.authorization;
        const isOwner = auth === 'Bearer ' + owner;
        if (!isOwner && !(guestEnabled && auth === 'Bearer ' + guest)) return send(res, 403, json, '{}');
        const { method, params = {}, ticket, allow, level } = await requestBody(req);
        if (path === '/context') {
            if (!isOwner || !updateContext) return send(res, 403, json, '{}');
            if (!params || typeof params !== 'object' || Array.isArray(params) ||
                Object.keys(params).some(key => !['content', 'structuredContent'].includes(key)) ||
                (params.content !== undefined && (!Array.isArray(params.content) ||
                    params.content.some(block => block?.type !== 'text' || typeof block.text !== 'string'))) ||
                (params.structuredContent !== undefined && (!params.structuredContent ||
                    typeof params.structuredContent !== 'object' || Array.isArray(params.structuredContent))) ||
                Buffer.byteLength(JSON.stringify(params)) > 4096) return send(res, 400, json, '{}');
            updateContext(params);
            return send(res, 200, json, '{}');
        }
        if (path === '/audit') {
            const label =
                typeof method === 'string' && /^[a-zA-Z][a-zA-Z0-9_./-]{0,95}$/.test(method)
                    ? method
                    : 'unknown';
            console.error(
                JSON.stringify({
                    server: name,
                    role: isOwner ? 'owner' : 'recipient',
                    source: 'view',
                    method: label,
                    ...(label === 'notifications/message' && auditLevels.has(level) && { level }),
                }),
            );
            return send(res, 200, json, '{}');
        }
        if (path === '/session') {
            const { tool, args, result, csp, capabilities, html, prefersBorder, warnings } = app;
            return send(
                res,
                200,
                json,
                JSON.stringify({
                    tool,
                    args,
                    result,
                    csp,
                    capabilities: {...capabilities, ...(isOwner && updateContext && {
                        updateModelContext: {text: {}, structuredContent: {}},
                    })},
                    html,
                    prefersBorder,
                    warnings,
                    proxy: roles.proxy.origin + prefix + proxyPath,
                    server: name,
                    paired: paired && isOwner,
                    ...(retained && {retained:true}),
                }),
            );
        }
        if (path === '/share') {
            if (isOwner) guestEnabled = true;
            return send(res, 200, json, JSON.stringify({ url: origin + prefix + '/app#' + guest }));
        }
        if (path === '/changes') return send(res, 200, json, JSON.stringify(app.revisions));
        if (retained && (path === '/rpc' || path === '/decision')) return send(res, 403, json, '{}');
        if (path === '/decision') {
            const request = tickets.get(ticket);
            if (!request || request.auth !== auth || request.expires < Date.now())
                return send(res, 403, json, '{}');
            tickets.delete(ticket);
            const approved =
                allow === true &&
                !stopped &&
                (isOwner || (await reviewGuest(request.method, request.params)));
            console.error(
                JSON.stringify({
                    server: name,
                    method: request.method,
                    role: isOwner ? 'owner' : 'recipient',
                    approved,
                }),
            );
            if (!approved || stopped) return send(res, 403, json, '{}');
            return send(res, 200, json, JSON.stringify(await request.execute()));
        }
        if (path !== '/rpc' || !methods.has(method)) return send(res, 404, json, '{}');
        console.error(JSON.stringify({ server: name, role: isOwner ? 'owner' : 'recipient', method }));
        if (method === 'tools/call' || method === 'resources/read') {
            const execute = await app.prepare(method, params);
            for (const [id, item] of tickets) if (item.expires <= Date.now()) tickets.delete(id);
            if (tickets.size >= 32) return send(res, 429, json, '{}');
            const ticket = token();
            tickets.set(ticket, { auth, method, params, execute, expires: Date.now() + 90000 });
            return send(res, 200, json, JSON.stringify({ ticket }));
        }
        if (!isOwner && (!await reviewGuest(method, params) || stopped)) return send(res, 403, json, '{}');
        return send(res, 200, json, JSON.stringify(await app.list(method, params)));
    }
    return {
        url: roles.host.origin + prefix + '/app#' + owner,
        handle,
        async close() {
            stopped = true;
            tickets.clear();
            await app.close();
        },
    };
}

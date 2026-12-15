import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
const random = () => randomBytes(24).toString('base64url');

// A one-use code and a rotating refresh token, both scoped to the requested resource.
export async function oauthFixture(respond = async () => ({}), guard) {
    const counts = {metadata:0, register:0, refresh:0, revoke:0, consent:0};
    const clients = new Map(), codes = new Map(), refreshes = new Map(), accesses = new Map();
    const issued = new Set();
    let origin, resourceOrigin, resource;
    const serve = async (req,res) => {
        const json = (value, status = 200, headers = {}) => res.writeHead(status, {'content-type':'application/json', ...headers}).end(JSON.stringify(value));
        const u = new URL(req.url, origin);
        const isResource = req.socket.localPort === resourceServer.address().port;
        if (isResource !== ['/mcp','/resource'].includes(u.pathname)) return json({},404);
        if (!isResource && req.headers.authorization?.startsWith('Bearer ')) return json({},403);
        try {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const raw = Buffer.concat(chunks).toString();
            if (u.pathname === '/mcp') {
                if (guard && req.headers['x-scratch-keychain'] !== guard) return json({},401);
                const token = req.headers.authorization?.replace(/^Bearer /,'');
                if (!accesses.has(token)) return json({},401,{'www-authenticate':'Bearer resource_metadata="'+resourceOrigin+'/resource", scope="read"'});
                if (req.method !== 'POST') return json({},405);
                const result = await respond(raw ? JSON.parse(raw) : {}, req);
                if (result === undefined) return res.writeHead(202).end();
                return json(result);
            }
            if (u.pathname === '/resource') { counts.metadata++; return json({resource,authorization_servers:[origin],scopes_supported:['read']}); }
            if (u.pathname === '/.well-known/oauth-authorization-server') return json({
                issuer:origin, authorization_endpoint:origin+'/authorize', token_endpoint:origin+'/token', registration_endpoint:origin+'/register',
                revocation_endpoint:origin+'/revoke', revocation_endpoint_auth_methods_supported:['none'], response_types_supported:['code'],
                grant_types_supported:['authorization_code','refresh_token'], token_endpoint_auth_methods_supported:['none'], code_challenge_methods_supported:['S256']
            });
            if (u.pathname === '/register' && req.method === 'POST') {
                const info = JSON.parse(raw), id = random();
                clients.set(id,info); counts.register++;
                return json({...info,client_id:id},201);
            }
            if (u.pathname === '/authorize') {
                const q = u.searchParams, id = q.get('client_id'), redirect = q.get('redirect_uri');
                if (!clients.get(id)?.redirect_uris.includes(redirect) || q.get('resource') !== resource || q.get('code_challenge_method') !== 'S256') return json({},400);
                const code = random(), target = new URL(redirect);
                codes.set(code, {id,redirect,challenge:q.get('code_challenge')});
                target.search = new URLSearchParams({code,state:q.get('state'),iss:origin});
                counts.consent++;
                return res.writeHead(302,{location:target.href}).end();
            }
            const p = new URLSearchParams(raw), id = p.get('client_id');
            if (u.pathname === '/token' && req.method === 'POST') {
                if (!clients.has(id) || p.get('resource') !== resource) return json({error:'invalid_client'},400);
                if (p.get('grant_type') === 'authorization_code') {
                    const c = codes.get(p.get('code'));
                    if (!c || c.id !== id || c.redirect !== p.get('redirect_uri') || c.challenge !== createHash('sha256').update(p.get('code_verifier')).digest('base64url')) return json({error:'invalid_grant'},400);
                    codes.delete(p.get('code'));
                } else {
                    const old = p.get('refresh_token');
                    if (p.get('grant_type') !== 'refresh_token' || refreshes.get(old) !== id) return json({error:'invalid_grant'},400);
                    refreshes.delete(old); counts.refresh++;
                }
                const a = random(), r = random();
                issued.add(a); issued.add(r);
                accesses.set(a,id); refreshes.set(r,id);
                return json({access_token:a,refresh_token:r,token_type:'Bearer',scope:'read',expires_in:3600});
            }
            if (u.pathname === '/revoke' && req.method === 'POST') {
                const tokens = p.get('token_type_hint') === 'refresh_token' ? refreshes : accesses;
                if (tokens.get(p.get('token')) === id) tokens.delete(p.get('token'));
                counts.revoke++;
                return json({});
            }
            return json({},404);
        } catch { return json({},500); }
    };
    const issuerServer = createServer(serve), resourceServer = createServer(serve);
    try {
        for (const server of [issuerServer, resourceServer]) {
            server.listen(0,'127.0.0.1'); await once(server,'listening');
        }
    } catch (error) {
        if (issuerServer.listening) issuerServer.close();
        throw error;
    }
    origin = 'http://127.0.0.1:'+issuerServer.address().port;
    resourceOrigin = 'http://127.0.0.1:'+resourceServer.address().port;
    resource = resourceOrigin+'/mcp';
    return {origin, resource, counts, issued, open:async url => { const r = await fetch(url); if (!r.ok) throw Error('Fixture consent failed.'); },
        expire:() => accesses.clear(), revoke:() => {accesses.clear();refreshes.clear();},
        close:() => { for (const server of [issuerServer,resourceServer]) {server.closeAllConnections();server.close();} }};
}

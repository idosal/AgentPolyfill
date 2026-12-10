// Local-only synthetic OAuth issuer and protected MCP server for the macOS integration test.
import { createServer } from 'node:https';
import { once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

export async function privateTickets(tls) {
    const clients = new Map(),
        codes = new Map();
    const access = new Set(),
        refresh = new Set(),
        events = [];
    const receipts = [];
    let revocationAvailable = true;
    let eventTypes = ['ticket.created'];
    const counts = { consents: 0, tokenRequests: 0, refreshes: 0, polls: 0, initialPolls: 0, revocations: [] };
    const s = createServer(tls, async (req, res) => {
        const json = (obj, status = 200) => {
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(obj));
        };
        try {
            const { pathname, searchParams: p } = new URL(req.url, origin);
            const chunks = [];
            for await (const c of req) chunks.push(c);
            const body = Buffer.concat(chunks).toString();
            if (pathname === '/routine') {
                assert.equal(req.method, 'POST');
                assert.match(req.headers.authorization ?? '', /^Bearer [a-f0-9-]{36}$/);
                receipts.push(JSON.parse(body));
                console.log(
                    'Grok test receiver accepted ' +
                        receipts
                            .at(-1)
                            .events.map((e) => e.ticketId)
                            .join(', ')
                );
                return json({});
            }
            if (pathname.startsWith('/.well-known/oauth-protected-resource'))
                return json({ resource, authorization_servers: [origin], scopes_supported: ['events.read', 'events.write'] });
            if (pathname === '/.well-known/oauth-authorization-server')
                return json({
                    issuer: origin,
                    authorization_endpoint: origin + '/auth',
                    token_endpoint: origin + '/token',
                    registration_endpoint: origin + '/register',
                    revocation_endpoint: origin + '/revoke',
                    revocation_endpoint_auth_methods_supported: ['none'],
                    response_types_supported: ['code'],
                    code_challenge_methods_supported: ['S256'],
                    token_endpoint_auth_methods_supported: ['none']
                });
            if (pathname === '/revoke') {
                assert.equal(req.method, 'POST');
                if (!revocationAvailable) return json({}, 503);
                const params = new URLSearchParams(body);
                assert.ok(clients.has(params.get('client_id')));
                const hint = params.get('token_type_hint');
                assert.ok(['access_token', 'refresh_token'].includes(hint));
                const tokens = hint === 'refresh_token' ? refresh : access;
                counts.revocations.push({ hint, existed: tokens.delete(params.get('token')) });
                return json({});
            }
            if (pathname === '/register') {
                const meta = JSON.parse(body),
                    id = randomUUID(),
                    cb = new URL(meta.redirect_uris[0]);
                assert.equal(cb.hostname, '127.0.0.1');
                assert.equal(cb.pathname, '/callback');
                assert.equal(cb.protocol, 'http:');
                clients.set(id, cb.href);
                return json({ ...meta, client_id: id }, 201);
            }
            if (pathname === '/auth') {
                assert.equal(p.get('scope'), 'events.read');
                assert.equal(p.get('resource'), resource);
                assert.equal(p.get('code_challenge_method'), 'S256');
                assert.ok(p.get('state'));
                assert.equal(clients.get(p.get('client_id')), p.get('redirect_uri'));
                const code = randomUUID(),
                    cb = new URL(p.get('redirect_uri'));
                codes.set(code, p);
                counts.consents++;
                for (const [k, v] of Object.entries({ code, iss: origin, state: p.get('state') }))
                    cb.searchParams.set(k, v);
                res.writeHead(302, { location: cb.href });
                return res.end();
            }
            if (pathname === '/token') {
                counts.tokenRequests++;
                const f = new URLSearchParams(body);
                assert.equal(f.get('resource'), resource);
                assert.ok(clients.has(f.get('client_id')));
                if (f.get('grant_type') === 'authorization_code') {
                    const auth = codes.get(f.get('code'));
                    codes.delete(f.get('code'));
                    assert.equal(auth.get('client_id'), f.get('client_id'));
                    assert.equal(auth.get('redirect_uri'), f.get('redirect_uri'));
                    assert.equal(
                        createHash('sha256').update(f.get('code_verifier')).digest('base64url'),
                        auth.get('code_challenge')
                    );
                } else {
                    assert.equal(f.get('grant_type'), 'refresh_token');
                    assert.ok(refresh.delete(f.get('refresh_token')));
                    counts.refreshes++;
                }
                const a = randomUUID(),
                    r = randomUUID();
                access.add(a);
                refresh.add(r);
                return json({
                    access_token: a,
                    refresh_token: r,
                    token_type: 'Bearer',
                    scope: 'events.read',
                    expires_in: 3600
                });
            }
            assert.equal(pathname, '/mcp');
            const { method, id, params } = JSON.parse(body);
            const reply = (result) => json({ jsonrpc: '2.0', id, result });
            if (method === 'server/discover')
                return reply({
                    resultType: 'complete',
                    supportedVersions: ['2026-07-28'],
                    capabilities: { extensions: { 'io.modelcontextprotocol/events': { listChanged: false } } },
                    _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fixture-tickets', version: '1' } },
                    ttlMs: 0,
                    cacheScope: 'private'
                });
            if (!access.has(req.headers.authorization?.slice(7))) {
                res.setHeader(
                    'www-authenticate',
                    'Bearer resource_metadata="' +
                        origin +
                        '/.well-known/oauth-protected-resource", scope="events.read"'
                );
                return json({}, 401);
            }
            if (method === 'events/list')
                return reply({
                    resultType: 'complete',
                    events: eventTypes.map(name => ({
                        name,
                        description: 'A test ticket event',
                        delivery: ['poll'],
                        inputSchema: { type: 'object' },
                        payloadSchema: { type: 'object' }
                    }))
                });
            assert.equal(method, 'events/poll');
            assert.equal(params.name, 'ticket.created');
            counts.polls++;
            if (params.cursor == null) counts.initialPolls++;
            return reply({
                resultType: 'complete',
                events: events.slice(params.cursor == null ? events.length : Number(params.cursor)),
                cursor: String(events.length),
                truncated: false,
                hasMore: false,
                nextPollMs: 250
            });
        } catch {
            if (!res.headersSent) json({ error: 'invalid_request' }, 400);
            else res.end();
        }
    });
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
    const origin = 'https://127.0.0.1:' + s.address().port,
        resource = origin + '/mcp';
    return {
        resource,
        counts,
        receipts,
        async open(url) {
            assert.equal(url.origin, origin);
            assert.equal(url.pathname, '/auth');
            const response = await fetch(url, { redirect: 'manual' });
            assert.equal(response.status, 302);
            const cb = new URL(response.headers.get('location'));
            assert.equal(cb.origin, new URL(url.searchParams.get('redirect_uri')).origin);
            assert.equal(cb.hostname, '127.0.0.1');
            assert.equal(cb.pathname, '/callback');
            assert.ok((await fetch(cb, { redirect: 'error' })).ok);
        },
        emit(id) {
            events.push({ eventId: id, name: 'ticket.created', data: { id }, timestamp: new Date().toISOString() });
        },
        expire() {
            access.clear();
        },
        setEventTypes(names) { eventTypes = [...names]; },
        disableRevocation() { revocationAvailable = false; },
        revoke() {
            access.clear();
            refresh.clear();
        },
        async stop() {
            s.closeAllConnections();
            await new Promise((done) => s.close(done));
        }
    };
}

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { callbackListener, login } from './login.mjs';
import { acceptedTokens, authorizedSession, discover, profileOf } from './session.mjs';

function fixture(host, issuerHost) {
    const resource = 'https://' + host + '/skills',
        issuer = 'https://' + issuerHost;
    const profile = profileOf({ sources: { publisher: resource }, ownerLogin: { issuer, scopes: ['skills.read'] } });
    const meta = {
        issuer,
        registration_endpoint: issuer + '/register',
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none']
    };
    const grants = [];
    let stored,
        challenge,
        redirect,
        reads = 0;
    const store = {
        async read() {
            return structuredClone(stored);
        },
        async write(r) {
            stored = structuredClone(r);
        }
    };
    const json = (v) => Response.json(v);
    const transport = async (input, init) => {
        const url = String(input);
        assert.equal(init.redirect, 'error');
        const h = new Headers(init.headers);
        if (url === resource) {
            if (!h.has('authorization'))
                return new Response(null, {
                    status: 401,
                    headers: { 'www-authenticate': 'Bearer resource_metadata="' + resource + '/.well-known/meta"' }
                });
            assert.equal(h.get('authorization'), 'Bearer access-2');
            reads++;
            return json({ ok: true });
        }
        if (url.startsWith(resource + '/.well-known/'))
            return json({ resource, authorization_servers: [issuer], scopes_supported: ['skills.read'] });
        if (url.startsWith(issuer + '/.well-known/')) return json(meta);
        if (url === meta.registration_endpoint) {
            const m = JSON.parse(init.body);
            [redirect] = m.redirect_uris;
            assert.equal(m.scope, 'skills.read');
            return json({ ...m, client_id: 'test-native' });
        }
        if (url === meta.token_endpoint) {
            const params = new URLSearchParams(init.body);
            assert.equal(params.get('resource'), resource);
            grants.push(params.get('grant_type'));
            if (grants.length === 1) {
                assert.equal(params.get('code'), 'one-time-code');
                assert.equal(params.get('redirect_uri'), redirect);
                assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'), challenge);
                return json({
                    token_type: 'Bearer',
                    access_token: 'access-1',
                    refresh_token: 'refresh-1',
                    expires_in: 1,
                    scope: 'skills.read'
                });
            }
            assert.equal(params.get('refresh_token'), 'refresh-1');
            return json({
                token_type: 'Bearer',
                access_token: 'access-2',
                refresh_token: 'refresh-2',
                expires_in: 3600,
                scope: 'skills.read'
            });
        }
        throw Error('Unexpected fixture request');
    };
    const open = async (url) => {
        assert.equal(url.origin, issuer);
        assert.equal(url.searchParams.get('scope'), 'skills.read');
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        challenge = url.searchParams.get('code_challenge');
        const callback = new URL(redirect);
        callback.searchParams.set('state', url.searchParams.get('state'));
        callback.searchParams.set('code', 'one-time-code');
        callback.searchParams.set('iss', issuer);
        assert.equal((await fetch(callback)).status, 200);
    };
    return { profile, meta, store, transport, open, grants, readCount: () => reads };
}

for (const [host, issuer] of [
    ['publisher.example', 'publisher.example'],
    ['another.example', 'identity.example']
]) {
    test('one login, restart and concurrent renewal for ' + host, async () => {
        const f = fixture(host, issuer);
        await login(f.profile, f.store, f);
        const record = await f.store.read();
        assert.equal(record.tokens.refresh, 'refresh-1');
        assert.equal(record.connectorKey, undefined);
        assert.equal(f.readCount(), 0);
        const session = await authorizedSession(f.profile, f.store, f.transport);
        await Promise.all([session.fetch(f.profile.resource), session.fetch(f.profile.resource)]);
        assert.deepEqual(f.grants, ['authorization_code', 'refresh_token']);
        assert.equal((await f.store.read()).tokens.refresh, 'refresh-2');
        await assert.rejects(session.fetch('https://unrelated.example/skills'));
        await assert.rejects(
            authorizedSession({ ...f.profile, resource: 'https://unrelated.example/skills' }, f.store)
        );
    });
}

test('callback is bound to the transaction, issuer and loopback host, and consumed once', async () => {
    const c = await callbackListener('a'.repeat(43), 'https://issuer.example');
    try {
        const good = c.url + '?code=one&state=' + 'a'.repeat(43);
        assert.equal((await fetch(good + '&iss=https://other.example')).status, 400);
        assert.equal((await fetch(good + '&state=duplicate')).status, 400);
        assert.equal((await fetch(good.replaceAll('aaaa', 'bbbb'))).status, 400);
        assert.equal((await fetch(good, { headers: { origin: 'https://other.example' } })).status, 400);
        assert.equal((await fetch(good)).status, 200);
        assert.deepEqual(await c.result, { code: 'one', iss: undefined });
        assert.equal((await fetch(good)).status, 400);
    } finally {
        c.close();
    }
});

test('untrusted token destinations and expanded permissions fail closed', async () => {
    const f = fixture('pub.example', 'auth.example');
    f.meta.token_endpoint = 'https://different.example/token';
    await assert.rejects(discover(f.profile, f.transport), /outside/);
    assert.throws(
        () =>
            acceptedTokens(f.profile, {
                token_type: 'Bearer',
                access_token: 'stub',
                scope: 'skills.read private.write'
            }),
        /beyond/
    );
});

import { bridgeKey, ownerRoutes, routesOf } from './registry.mjs';
test('one running connector follows independent public and signed-in publishers, and isolates their credentials', async () => {
    const a = fixture('red.example', 'red.example'),
        b = fixture('blue.example', 'id.blue.example');
    await login(a.profile, a.store, a);
    await login(b.profile, b.store, b);
    const red = await a.store.read(),
        blue = await b.store.read();
    red.tokens = { access: 'red-only', expiresAt: null };
    blue.tokens = { access: 'blue-only', expiresAt: null };
    await a.store.write(red);
    await b.store.write(blue);
    const cfg = { sources: {}, ownerLogins: {} };
    const seen = [];
    const router = ownerRoutes(
        () => cfg,
        (p) => (p.key === a.profile.key ? a.store : b.store),
        async (input, init) => {
            seen.push([String(input), new Headers(init.headers).get('authorization')]);
            return Response.json({});
        }
    );
    const attach = (label, f) => {
        cfg.sources[label] = f.profile.resource;
        cfg.ownerLogins[label] = { issuer: f.profile.issuer, scopes: ['skills.read'] };
    };
    assert.deepEqual(router.labels(), []);
    attach('red', a);
    attach('blue', b);
    cfg.sources.public = 'https://third.example/mcp';
    for (const label of router.labels()) {
        assert.equal(router.publicForChat(label), false);
        await assert.rejects(router.fetch(label, router.resource(label), router.identity(label), router.resource(label), {}, true));
    }
    assert.deepEqual(seen, []);
    for (const label of router.labels()) {
        const resource = router.resource(label);
        await router.fetch(label, resource, router.identity(label), resource, {
            headers: { authorization: 'never-forward-this' }
        });
    }
    assert.deepEqual(seen, [
        [a.profile.resource, 'Bearer red-only'],
        [b.profile.resource, 'Bearer blue-only'],
        [cfg.sources.public, null]
    ]);
    const identity = router.identity('red');
    delete cfg.ownerLogins.red;
    await assert.rejects(router.fetch('red', a.profile.resource, identity, a.profile.resource));
    delete cfg.sources.red;
    await assert.rejects(router.fetch('red', a.profile.resource, identity, a.profile.resource));
    assert.equal(seen.length, 3);
});
test('the installation keeps one downstream key as its publisher roster changes', async () => {
    const items = new Map();
    const stores = (p) => ({
        async read() {
            return items.get(p.key);
        },
        async write(v) {
            items.set(p.key, v);
        }
    });
    const config = { sources: {}, ownerLogins: {} };
    const key = await bridgeKey('/private/tmp/test-bridge-fixture.json', config, stores);
    config.sources.second = 'https://second.example/mcp';
    assert.equal(await bridgeKey('/private/tmp/test-bridge-fixture.json', config, stores), key);
    assert.notEqual(await bridgeKey('/private/tmp/other-test-bridge.json', config, stores), key);
    assert.throws(() => routesOf({ sources: { a: 'http://private.example/mcp' } }));
});

test('public Events catalogs can use standard protected-resource metadata and streaming discovery', async () => {
    const { protectedMetadata } = await import('./session.mjs');
    const url = 'https://tickets.example/mcp';
    const seen = [];
    const reply = {jsonrpc:'2.0',id:1,result:{capabilities:{extensions:{'io.modelcontextprotocol/events':{}}}}};
    const {advertised,challenge} = await protectedMetadata(url, async (input, init) => {
        if (String(input) !== url) {
            assert.equal(new URL(input).origin, new URL(url).origin);
            return Response.json({resource:url,authorization_servers:['https://tickets.example'],scopes_supported:['events.read']});
        }
        const {method} = JSON.parse(init.body);
        seen.push(method);
        if (method === 'events/list') return Response.json({jsonrpc:'2.0',id:1,result:{events:[]}});
        const stream = new ReadableStream({ start(controller) {
            controller.enqueue(new TextEncoder().encode(': heartbeat\r\n\r\ndata: {"jsonrpc":"2.0","method":"progress"}\r\n\r\n'));
            controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(reply)+'\r\n\r\n'));
        }});
        return new Response(stream,{headers:{'content-type':'text/event-stream; charset=utf-8'}});
    },true);
    assert.deepEqual(seen,['server/discover','events/list']);
    assert.equal(advertised.resource,url);
    assert.equal(challenge.scope,undefined);
});

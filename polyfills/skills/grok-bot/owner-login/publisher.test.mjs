import * as sdk from '@modelcontextprotocol/client';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleResource, publisherLogin } from './publisher.mjs';
import { oauthFixture } from './test-fixtures/oauth.mjs';

test('a challenged resource requires an interactive form and keeps rotated grants scoped', async t => {
    const f = await oauthFixture();
    t.after(f.close);
    const items = new Map();
    const storeFor = key => ({
        read: async () => items.get(key), write: async v => items.set(key,v),
        forget: async () => items.delete(key), serializeRefresh: fn => fn(), checkWritable: async () => {}
    });
    const make = (home, plugin, resource = f.resource) => publisherLogin({sdk, home, plugin, resource, label:'tickets', storeFor, open:f.open});
    const a = make('/profile', 'events');
    const request = () => a.fetch(f.resource, {method:'POST', body:'{}'});
    assert.equal((await request()).status, 401);
    assert.match(a.notice, /publisher_login/);
    for (const answer of [false, undefined]) {
        await a.manage('sign_in', async message => {
            for (const field of ['tickets', f.resource, f.origin]) assert.ok(message.includes(field));
            return answer;
        });
    }
    await a.manage('sign_in', undefined);
    assert.equal(f.counts.register, 0);
    assert.equal(items.size, 0);
    assert.match((await a.manage('sign_in', async () => true)).text, /Signed in/);
    assert.equal(items.size, 1);
    assert.equal((await request()).status, 200);
    const second = make('/profile','events');
    assert.equal((await second.fetch(f.resource, {method:'POST'})).status, 200);
    for (const other of [make('/profile','skills'), make('/other','events')])
        assert.equal((await other.fetch(f.resource)).status, 401);
    await assert.rejects(() => a.fetch(f.origin+'/elsewhere'));
    f.expire();
    assert.equal((await request()).status, 200);
    assert.equal(f.counts.refresh, 1);
    assert.match((await a.manage('sign_out', async () => true)).text, /Signed out/);
    assert.equal(f.counts.revoke, 2);
    assert.equal(items.size, 0);
    await request();
    await a.manage('sign_in', async () => true);
    f.revoke();
    assert.equal((await request()).status, 401);
    assert.equal(items.size, 0);
    assert.match(a.notice,/refused/);
});

test('unavailable Keychain stops before any issuer request or form', async t => {
    const f = await oauthFixture();
    t.after(f.close);
    const a = publisherLogin({sdk, home:'/profile', plugin:'skills', resource:f.resource, label:'docs',
        storeFor: () => { throw Error('unavailable'); }, open:assert.fail});
    assert.equal((await a.fetch(f.resource)).status, 401);
    assert.match((await a.manage('sign_in', assert.fail)).text, /Keychain/);
    assert.equal(f.counts.metadata, 0);
    assert.equal(f.counts.register, 0);
});

test('expires before sending, distinguishes Keychain write refusal and preserves a grant on declined sign-out', async t => {
    const f = await oauthFixture();
    t.after(f.close);
    let record, writable = false;
    const vault = {
        read:async () => record, write:async value => { record=value; }, forget:async () => { record=undefined; },
        serializeRefresh: fn => fn(), checkWritable: async () => { if (!writable) throw Error('denied'); }
    };
    const login = publisherLogin({sdk, home:'/test', plugin:'publisher', resource:f.resource, label:'server',
        storeFor:() => vault, open:f.open});
    const request=() => login.fetch(f.resource,{method:'POST'});
    await request();
    assert.match((await login.manage('sign_in', async () => true)).text,/Keychain/);
    assert.equal(f.counts.register,0);
    assert.equal(f.counts.consent,0);
    writable = true;
    await login.manage('sign_in', async () => true);
    record.tokens.expiresAt=Date.now()-1;
    assert.equal((await request()).status,200);
    assert.equal(f.counts.refresh,1);
    assert.match((await login.manage('sign_out', async () => false)).text,/declined/);
    assert.equal(f.counts.revoke,0);
    assert.equal((await request()).status,200);
});

test('publisher credentials cannot enter MCP replies through headers or across event-stream chunks', async () => {
    const {privateResponse} = await import('./private-response.mjs');
    const secret = 'grant-aaab12';
    const body = parts => new ReadableStream({start(c) {
        for (const part of parts) c.enqueue(Buffer.from(part));
        c.close();
    }});
    assert.throws(() => privateResponse(new Response(null,{headers:{'mcp-session-id':secret}}),[secret]),/private/);
    const echo = privateResponse(new Response(body(['safe grant-a','a','ab12'])),[secret]);
    await assert.rejects(echo.text(),/private/);
    const clean = ['safe grant-a','a','ab13 grant-a'];
    assert.equal(await privateResponse(new Response(body(clean)),[secret]).text(),clean.join(''));
});

test('a replacement grant from another issuer cannot enter an in-flight refresh', async () => {
    const {authorizedSession} = await import('./oauth-session.mjs');
    const resource='https://resource.invalid/mcp', issuer='https://issuer.invalid';
    const profile={resource,issuer,binding:'one',scope:'read'};
    const initial={...profile, version:1,tokenEndpoint:issuer+'/token',client:{client_id:'one'},
        tokens:{access:'first',refresh:'refresh-first',expiresAt:0}};
    let record=initial;
    const session=await authorizedSession(profile,{read:async () => record},assert.fail,assert.fail);
    record={...initial,issuer:'https://replacement.invalid',tokens:{access:'second',refresh:'refresh-second',expiresAt:0}};
    await assert.rejects(session.fetch(resource),/new sign-in/);
});

test('only public resource addresses can be named in consent or sent to the issuer', () => {
    for (const url of ['https://example.test','https://example.test/mcp?login','http://127.0.0.1:123/mcp'])
        assert.ok(eligibleResource(url));
    for (const url of ['http://example.test','https://user:pass@example.test','https://example.test/#secret','https://example.test/?key=value'])
        assert.equal(eligibleResource(url),false);
});

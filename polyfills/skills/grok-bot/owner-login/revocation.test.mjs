import assert from 'node:assert/strict';
import test from 'node:test';
import { revokePublisherGrant } from './revocation.mjs';
import { newRecord, saveIssuedGrant } from './session.mjs';

const profile = { issuer: 'https://issuer.example/tenant', resource: 'https://tickets.example/mcp', scope: 'events.read', events: true };
function record(method = 'none') {
    const client = { client_id:'client+id', token_endpoint_auth_method:method };
    if (method !== 'none') client.client_secret = 's:e cret';
    return newRecord(profile, {
        token_endpoint: 'https://issuer.example/token', revocation_endpoint: 'https://issuer.example/revoke',
        revocation_endpoint_auth_methods_supported: [method]
    }, client, {access_token:'test-access',refresh_token:'test-refresh',token_type:'bearer'});
}

for (const method of ['none', 'client_secret_basic', 'client_secret_post']) {
    test('revoke the saved tokens with registered client method ' + method, async () => {
        const seen = [];
        const result = await revokePublisherGrant(profile,record(method),async (url,init) => {
            assert.equal(url.href,'https://issuer.example/revoke');
            assert.equal(init.method,'POST');
            assert.equal(init.redirect,'error');
            const hint = init.body.get('token_type_hint');
            assert.equal(init.body.get('token'),hint === 'refresh_token' ? 'test-refresh' : 'test-access');
            seen.push(hint);
            assert.equal(init.headers.get('authorization'),method === 'client_secret_basic'
                ? 'Basic ' + Buffer.from('client%2Bid:s%3Ae+cret').toString('base64') : null);
            assert.equal(init.body.get('client_id'),method === 'client_secret_basic' ? null : 'client+id');
            assert.equal(init.body.get('client_secret'),method === 'client_secret_post' ? 's:e cret' : null);
            return new Response('',{status:200});
        });
        assert.deepEqual(seen,['refresh_token','access_token']);
        assert.match(result,/acknowledged the access token/);
        assert.doesNotMatch(result,/unconfirmed|test-access|test-refresh/);
    });
}

test('report provider outcomes independently even when one request fails', async () => {
    for (const status of [404, 503, 0]) {
        const r = await revokePublisherGrant(profile, record(), async (_url,init) => {
            if (init.body.get('token_type_hint')==='access_token') return new Response('',{status:200});
            if (!status) throw Error('offline');
            return new Response('',{status});
        });
        assert.match(r,/refresh token revocation is unconfirmed/);
        assert.match(r,/acknowledged the access token/);
    }
});

test('withhold tokens for incompatible bindings, methods and addresses', async () => {
    const cases = [{issuer:'https://different.example'}, {resource:'https://other.example'}, {scope:'write'},
        {revocation:{endpoint:null}}, {revocation:{endpoint:'https://other.example/revoke',methods:['none']}},
        {revocation:{endpoint:'https://issuer.example/revoke',methods:['private_key_jwt']}}];
    for(const changed of cases) {
        let requests=0;
        const result=await revokePublisherGrant(profile,{...record(),...changed},async()=>{requests++;throw Error('Unexpected request')});
        assert.equal(requests,0);
        assert.doesNotMatch(result,/acknowledged/);
    }
});

test('an overbroad issued grant is refused before persistence and sent back only to its issuer for revocation', async () => {
    let stored = false;
    const revoked = [];
    const metadata = { revocation_endpoint: 'https://issuer.example/revoke', revocation_endpoint_auth_methods_supported: ['none'] };
    const client = { client_id: 'test-client', token_endpoint_auth_method: 'none' };
    const tokens = { access_token: 'fixture-access', refresh_token: 'fixture-refresh', token_type: 'bearer', scope: 'events.read events.write' };
    await assert.rejects(saveIssuedGrant(profile, metadata, client, tokens, { write() { stored = true; } },
        grant => revokePublisherGrant(profile, grant, async (url, request) => {
            assert.equal(url.href, metadata.revocation_endpoint);
            revoked.push(request.body.get('token'));
            return new Response(null, { status: 200 });
        })), /beyond the selected set/);
    assert.equal(stored, false);
    assert.deepEqual(revoked, ['fixture-refresh', 'fixture-access']);
});

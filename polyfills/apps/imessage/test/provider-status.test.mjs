import assert from 'node:assert/strict';
import test from 'node:test';
import { deliveryTracking, providerReceipt } from '../sendblue-status.mjs';
import { sendblueSender } from '../bubble-reply.mjs';

test('authenticated per-card callback can settle a lost acknowledgment; duplicates and older states cannot regress delivery', async () => {
    const items=new Map(), chatId='iMessage;-;+18885551212', origin='https://host.example';
    const config={fromNumber:'+12025550102',statusCallbackSecretEnv:'TEST_WEBHOOK'};
    let polls=0;
    const tracking=deliveryTracking({config,origin,chatId,secret:'pair',env:{TEST_WEBHOOK:'provider-secret'},
        reference:id=>'https://example.test/'+id,read:id=>items.get(id),save:(id,r)=>items.set(id,r),lookup:async handle=>{ polls++; return {handle,status:'delivered'}; }});
    const key='card-A', token=tracking.address(key).split('/').at(-1);
    assert.ok(tracking.authorize(key,token,'provider-secret'));
    for (const args of [[key,token,'wrong'],['card-B',token,'provider-secret'],[key,'wrong','provider-secret']])
        assert.equal(tracking.authorize(...args),false);
    const body={is_outbound:true,from_number:config.fromNumber,number:'+18885551212',message_handle:'message-A',status:'ACCEPTED'};
    assert.equal(tracking.callback(key,body),false);
    tracking.start(key);
    assert.equal(await tracking.status(key),'unconfirmed');
    for (const invalid of [{is_outbound:false},{number:'+10000000000'},{from_number:'another'},{status:'bogus'},{app_card:{url:'https://example.test/card-B'}}])
        assert.equal(tracking.callback(key,{...body,...invalid}),false);
    assert.ok(tracking.callback(key,body));
    assert.ok(tracking.callback(key,body));
    assert.equal(tracking.callback(key,{...body,message_handle:'message-B'}),false);
    const both=await Promise.all([tracking.status(key),tracking.status(key)]);
    assert.deepEqual(both,['delivered','delivered']); assert.equal(polls,1);
    assert.ok(tracking.callback(key,{...body,status:'PENDING'}));
    tracking.acknowledge(key,undefined);
    assert.equal(await tracking.status(key),'delivered');
    tracking.start('unknown');
    tracking.acknowledge('unknown',providerReceipt({message_handle:'unknown-handle',status:'UNKNOWN'}));
    assert.deepEqual(items.get('unknown'),{handle:'unknown-handle',status:'unconfirmed'});
    assert.equal(await tracking.status('unknown'),'delivered');
    assert.ok(tracking.callback(key,{...body,status:'UNKNOWN'}));
    assert.equal(await tracking.status(key),'delivered');
    tracking.start('card-B');
    tracking.acknowledge('card-B',providerReceipt({message_handle:'other',status:'DECLINED'}));
    assert.equal(await tracking.status('card-B'),'declined');
    assert.equal(polls,2);
});

test('Sendblue reads the original handle with credentials and accepts a definitive provider decline', async () => {
    const config={fromNumber:'+12025550102', teamId:'ABCDE12345',bundleId:'test.imessage'};
    const env={SENDBLUE_API_KEY_ID:'id',SENDBLUE_API_SECRET_KEY:'secret'};
    let sends=0;
    const sender=sendblueSender(config,'iMessage;-;+18885551212',{env,request:async (input,init)=>{
        const url=new URL(input);
        assert.equal(init.headers['sb-api-secret-key'],'secret');
        if (url.pathname==='/api/status') {
            assert.equal(url.searchParams.get('handle'),'handle-1');
            assert.equal(init.body,undefined);
            return Response.json({message_handle:'handle-1',status:'DELIVERED'});
        }
        sends++;
        assert.equal(JSON.parse(init.body).status_callback,'https://host.example/card');
        return Response.json({message_handle:'handle-1',status:'DECLINED'},{status:422});
    }});
    const receipt=await sender({id:'a',label:'hello',url:'https://example.test',statusCallback:'https://host.example/card'});
    assert.deepEqual(receipt,{handle:'handle-1',status:'declined'});
    assert.deepEqual(await sender.lookup(receipt.handle),{handle:'handle-1',status:'delivered'});
    assert.equal(sends,1);
});

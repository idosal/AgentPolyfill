import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {isReceiverConfirmation, receiverEnrollment} from '../receiver-enrollment.mjs';

const board = 'a'.repeat(32), peer = '+18885551212', chat = 'iMessage;-;' + peer, origin = 'https://messages.example';

function device() {
    const {privateKey, publicKey} = generateKeyPairSync('ec',{namedCurve:'P-256'});
    const {x,y} = publicKey.export({format:'jwk'});
    const bytes = Buffer.concat([Buffer.from([4]),Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]);
    const kid = createHash('sha256').update(bytes).digest('hex');
    return {point:bytes.toString('base64url'), request(at, path = '/v/result/preview') {
        const nonce = randomBytes(16).toString('hex'), seconds = String(Math.floor(at/1000));
        const digest = createHash('sha256').update('').digest('hex');
        const fields = ['mcp-receiver-v1',board,'GET',origin+path,seconds,nonce,digest].join('\n');
        const signature = sign('sha256',Buffer.from(fields),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
        return {method:'GET',url:path,headers:{authorization:'MCPDevice '+[kid,seconds,nonce,signature].join('.')}};
    }};
}

test('only the admitted DM activates its device, once, for an existing result', t => {
    const db = new DatabaseSync(':memory:'); t.after(()=>db.close());
    let now = Date.now();
    let store = receiverEnrollment(db,board,chat,()=>now);
    const owner = device(), other = device(), exists = id => id === 'result';
    const confirmation = store.begin('result',owner.point);
    assert.ok(isReceiverConfirmation(confirmation));
    assert.equal(isReceiverConfirmation('Connect MCP Apps to my calendar'),false);
    assert.equal(store.authorized(owner.request(now),origin),false);
    assert.equal(store.confirm(confirmation,'+15555648583',exists),false);
    assert.equal(store.confirm(confirmation,peer,()=>false),false);
    assert.equal(store.confirm(confirmation,peer,exists),true);
    assert.equal(store.confirm(confirmation,peer,exists),false);
    assert.equal(store.authorized(other.request(now),origin),false);
    const request = owner.request(now);
    assert.equal(store.authorized({...request,url:'/inbox'},origin),false);
    assert.equal(store.authorized(request,origin),true);
    store = receiverEnrollment(db,board,chat,()=>now);
    assert.equal(store.authorized(request,origin),false);
    assert.equal(store.authorized(owner.request(now),origin),true);
    const unused = store.begin('result',other.point);
    now += 301_000;
    assert.equal(store.confirm(unused,peer,exists),false);
    assert.equal(store.authorized(owner.request(now-301_000),origin),false);
    receiverEnrollment(db,'b'.repeat(32),chat,()=>now);
    assert.equal(store.authorized(owner.request(now),origin),false);
});

test('pending enrollment reuses a result and key and limits each result to four slots', t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    let now = 1000;
    const store = receiverEnrollment(db, board, chat, () => now);
    const keys = Array.from({length:5}, () => device().point);
    const codes = keys.slice(0,4).map(point => store.begin('one',point));
    assert.equal(new Set(codes).size, 4);
    for (const code of codes) assert.ok(isReceiverConfirmation(code));
    assert.equal(store.begin('one',keys[0]), codes[0]);
    assert.equal(store.begin('one',keys[4]), undefined);
    const other = store.begin('two',keys[0]);
    assert.ok(isReceiverConfirmation(other));
    assert.notEqual(other, codes[0]);
    now += 299_999;
    assert.equal(store.begin('one',keys[0]), codes[0]);
    now++;
    assert.ok(isReceiverConfirmation(store.begin('one',keys[4])));
    assert.equal(store.confirm(codes[0],peer,() => true), false);
});

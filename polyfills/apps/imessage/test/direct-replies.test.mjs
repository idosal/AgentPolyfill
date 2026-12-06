import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createHmac,hkdfSync,createDecipheriv,randomBytes} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {directEndpoint,directReplies} from '../direct-replies.mjs';
import {envelopeMIME} from '../direct-envelope.mjs';

const actor='+18885551212', source='https://budget.example/mcp';
const config={chatId:'iMessage;-;'+actor,mcpServers:{budget:{url:source,direct:true}},blooio:{channelId:'qa',bundleId:'qa',teamId:'qa'}};
const app={tool:{name:'budget',_meta:{ui:{resourceUri:'ui://budget/app'}}},args:{income:2500},
    html:'<main>Budget</main>',csp:{},warnings:[],result:{content:[],structuredContent:{amount:2500},_meta:{private:'only the view'}}};
function make(now=Date.now,send) {
    const cards=[],db=new DatabaseSync(':memory:');
    const state=directReplies(db,config,send ?? (async card=>{cards.push(card);}),now);
    return {cards,db,state};
}
function accept(card,device=createECDH('prime256v1')) {
    const offer=JSON.parse(Buffer.from(new URL(card.url).hash.slice(1),'base64url'));
    device.generateKeys();
    const point=device.getPublicKey().toString('base64url');
    const context=['Messages direct v1',offer.binding,offer.source,offer.sender,point].join('\n');
    const key=Buffer.from(hkdfSync('sha256',device.computeSecret(Buffer.from(offer.sender,'base64url')),Buffer.from(offer.binding),Buffer.from(context),32));
    const mac=createHmac('sha256',key).update('confirm\n'+offer.challenge).digest('base64url');
    return {key,text:['Connect MCP Direct',offer.challenge,point,mac].join(' ')};
}
function open(card,key) {
    const bytes=Buffer.from(new URL(card.url).hash.slice(1),'base64url');
    const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    decipher.setAAD(Buffer.from(envelopeMIME));decipher.setAuthTag(bytes.subarray(-16));
    const plain=Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]);
    return JSON.parse(inflateRawSync(plain.subarray(4)));
}
test('admitted conversation enrolls once, resumes the original, and opens the next result directly',async()=>{
    const {state,cards,db}=make();
    state.capture('turn','budget',app,'Budget');
    await state.reply('turn','Here is your budget.');
    const enrolled=accept(cards[0]);
    assert.doesNotMatch(Buffer.from(new URL(cards[0].url).hash.slice(1),'base64url').toString(),/2500|only the view/);
    assert.equal(await state.confirm(enrolled.text,'other'),false);
    assert.equal(await state.confirm(enrolled.text.replace(/ [^ ]+$/,' '+'a'.repeat(43)),actor),false);
    assert.equal(await state.confirm(enrolled.text,actor),true);
    assert.equal(await state.confirm(enrolled.text,actor),false);
    assert.deepEqual(open(cards[1],enrolled.key).result,app.result);
    assert.deepEqual(open(cards[1],enrolled.key).args,app.args);
    assert.equal(cards.length,2);
    await state.reply('turn','Here is your budget.');
    assert.equal(cards.length,2);
    assert.deepEqual(await state.reply('turn','Another question'),{handled:false});
    const resumed=directReplies(db,config,async c=>cards.push(c));
    resumed.capture('later','budget',app,'Budget');
    await resumed.reply('later','Your revised budget.');
    assert.match(cards[2].url,/\.invalid\/d\//);
    assert.deepEqual(open(cards[2],enrolled.key).result,app.result);
    assert.throws(()=>open(cards[2],randomBytes(32)));
    assert.equal(resumed.reset('unknown'),false);
    assert.equal(resumed.reset('budget'),true);
    resumed.capture('replace','budget',app,'Budget');
    await resumed.reply('replace','New device');
    assert.match(cards[3].url,/\.invalid\/i\//);
    const stale=accept(cards[3]);
    resumed.reset('budget');
    assert.equal(await resumed.confirm(stale.text,actor),false);
    db.close();
});
test('expired confirmations and unsupported resources leave the original alone',async()=>{
    let now=Date.now();const {state,cards,db}=make(()=>now);
    state.capture('turn','budget',app,'Budget'); await state.reply('turn','Budget');
    const {text}=accept(cards[0]);now+=11*60000;assert.equal(await state.confirm(text,actor),false);
    for (const candidate of [{...app,csp:{resourceDomains:['https://assets.example']}},{...app,directUnsupported:true},
        {...app,result:{content:[{type:'text',text:randomBytes(5000).toString('base64')}]}}])
        assert.equal(state.capture('fallback','budget',candidate,'Budget'),undefined);
    assert.deepEqual(await state.reply('fallback','Ordinary reply'),{handled:false});
    for(const server of [{command:'local'},{url:source,headers:{Authorization:'secret'}},{url:source,oauth:{}},
        {url:'https://me:secret@budget.example/mcp'},{url:source+'?access_token=secret'},{url:'http://127.0.0.1:5000/mcp'}])
        assert.equal(directEndpoint({...server,direct:true}),undefined);
    db.close();
});
test('a lost acknowledgement never submits a second invitation',async()=>{
    let count=0;const {state,db}=make(Date.now,async()=>{count++;throw Error('lost acknowledgement')});
    state.capture('turn','budget',app,'Budget');
    const expected={handled:true,status:'unconfirmed'};
    assert.deepEqual(await state.reply('turn','My budget'),expected);
    assert.deepEqual(await state.reply('turn','My budget'),expected);
    assert.equal(count,1);db.close();
});

test('concurrent native replies share a batch and a lost receipt leaves later cards unclaimed',async()=>{
    let finish;const first=new Promise(resolve=>{finish=resolve});
    const cards=[],db=new DatabaseSync(':memory:');
    const options={...config,blooio:undefined,sendblue:{fromNumber:actor,bundleId:'qa',teamId:'qa'}};
    const state=directReplies(db,options,async card=>{cards.push(card);return first;});
    for (let i=0;i<3;i++) state.capture('batch','budget',app,'Budget');
    const a=state.reply('batch','Final answer'),b=state.reply('batch','Final answer');
    assert.equal(cards.length,1);
    assert.match(cards[0].url,/^data:\?ver=1&mcp=\/i\//);
    assert.deepEqual(await state.reply('batch','Other answer'),{handled:true,status:'unconfirmed'});
    finish({handle:'qa',status:'unconfirmed'});
    for (const result of await Promise.all([a,b])) assert.deepEqual(result,{handled:true,status:'unconfirmed'});
    assert.deepEqual(db.prepare('select state from direct_jobs order by rowid').all().map(r=>r.state),['sending','ready','ready']);
    const reopened=directReplies(db,options,async()=>assert.fail('Should never resend an uncertain request'));
    assert.deepEqual(await reopened.reply('batch','Final answer'),{handled:true,status:'unconfirmed'});
    reopened.capture('long','budget',app,'Budget');
    assert.deepEqual(await reopened.reply('long','a'.repeat(1025)),{handled:false});db.close();
});
test('retention changes and successful delivery discard captured bodies',async t=>{
    const keyEnv='MCP_DIRECT_RETENTION_TEST';process.env[keyEnv]='aa'.repeat(32);
    t.after(()=>{delete process.env[keyEnv]});
    let now=Date.now();const db=new DatabaseSync(':memory:'),cards=[];
    const retained={...config,resultRetention:{hours:24,keyEnv}};
    const sender=async card=>{cards.push(card);};
    let state=directReplies(db,retained,sender,()=>now);
    state.capture('old','budget',app,'Budget');now+=2*3600000;
    state=directReplies(db,{...retained,resultRetention:{hours:1,keyEnv}},sender,()=>now);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);
    state.capture('new','budget',app,'Budget');await state.reply('new','Budget');
    assert.equal(await state.confirm(accept(cards[0]).text,actor),true);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);
    state.capture('another','budget',app,'Budget');directReplies(db,config,sender,()=>now);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);db.close();
});

test('Sendblue needs an affirmative receipt; missing handles never trigger retries',async()=>{
    const db=new DatabaseSync(':memory:');let sends=0;
    const state=directReplies(db,{...config,blooio:undefined,sendblue:{fromNumber:actor,teamId:'qa',bundleId:'qa'}},
        async()=>{sends++;});
    state.capture('turn','budget',app,'Budget');
    for(let i=0;i<2;i++) assert.deepEqual(await state.reply('turn','Budget'),{handled:true,status:'unconfirmed'});
    assert.equal(sends,1);db.close();
});

test('an unmarked server takes the ordinary reply', async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    for (const direct of [undefined, false, 'true']) {
        const server = {url:source + '/private-path', ...(direct !== undefined && {direct})};
        const state = directReplies(db, {...config, mcpServers:{budget:server}}, () => assert.fail('Unexpected card'));
        assert.equal(state.capture('turn','budget',app,'Budget'), undefined);
        assert.deepEqual(await state.reply('turn','Budget'), {handled:false});
    }
});

test('reset retires peers and invitations across configuration changes and rollback', async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const cards = [];
    const configure = url => directReplies(db, {...config, mcpServers:{budget:{url,direct:true}}},
        async card => { cards.push(card); });
    async function deliver(state, turn) {
        state.capture(turn,'budget',app,'Budget');
        await state.reply(turn,'Budget');
        return cards.at(-1);
    }
    let state = configure(source);
    const pending = accept(await deliver(state,'pending'));
    assert.equal(await state.confirm(accept(await deliver(state,'enroll')).text, actor), true);
    assert.match((await deliver(state,'paired')).url, /\.invalid\/d\//);
    state = configure(source + '/v2');
    const second = accept(await deliver(state,'v2'));
    assert.equal(state.reset('budget'), true);
    assert.equal(await state.confirm(second.text,actor), false);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_jobs WHERE challenge IS NOT NULL').get().n, 0);
    state = configure(source);
    assert.match((await deliver(state,'rollback')).url, /\.invalid\/i\//);
    assert.equal(await state.confirm(pending.text,actor), false);
});

test('reset migrates unnamed bindings and preserves unrelated known servers and conversations', t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec(`CREATE TABLE direct_peers(binding TEXT PRIMARY KEY, private BLOB NOT NULL, peer TEXT);
        CREATE TABLE direct_jobs(id TEXT PRIMARY KEY, scope TEXT NOT NULL, turn TEXT NOT NULL,
          binding TEXT NOT NULL, until INTEGER NOT NULL, state TEXT NOT NULL, answer TEXT,
          challenge TEXT UNIQUE, inviteUntil INTEGER);
        INSERT INTO direct_peers VALUES ('unknown',X'01','old'), ('other-chat',X'01','other');
        INSERT INTO direct_jobs(id,scope,turn,binding,until,state,challenge)
          VALUES ('offer','other-scope','turn','other-chat',9999999999999,'invited','other-challenge');`);
    const servers = {budget:{url:source,direct:true}, second:{url:source,direct:true}};
    const state = directReplies(db,{...config,mcpServers:servers},async () => {});
    db.prepare("UPDATE direct_peers SET peer='second' WHERE server='second'").run();
    assert.equal(state.reset('budget'), true);
    assert.equal(db.prepare("SELECT peer FROM direct_peers WHERE binding='unknown'").get().peer, null);
    assert.equal(db.prepare("SELECT peer FROM direct_peers WHERE binding='other-chat'").get().peer, 'other');
    assert.equal(db.prepare("SELECT peer FROM direct_peers WHERE server='second'").get().peer, 'second');
    assert.equal(db.prepare("SELECT challenge FROM direct_jobs WHERE id='offer'").get().challenge, 'other-challenge');
});

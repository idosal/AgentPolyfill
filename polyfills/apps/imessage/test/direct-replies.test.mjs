import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createHmac,hkdfSync,createDecipheriv,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {inflateRawSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {directEndpoint,directReplies} from '../direct-replies.mjs';
import {envelopeMIME} from '../direct-envelope.mjs';

const actor='+18885551212', source='https://93.184.216.34/mcp';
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
    const id = new URL(card.url).pathname.split('/').at(-1);
    decipher.setAAD(Buffer.from([envelopeMIME,id,card.label].join('\n')));decipher.setAuthTag(bytes.subarray(-16));
    const plain=Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]);
    return JSON.parse(inflateRawSync(plain.subarray(4)));
}
test('admitted conversation enrolls once, resumes the original, and opens the next result directly',async()=>{
    const {state,cards,db}=make();
    await state.capture('turn','budget',app,'Budget');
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
    await resumed.capture('later','budget',app,'Budget');
    await resumed.reply('later','Your revised budget.');
    assert.match(cards[2].url,/\.invalid\/d\//);
    assert.deepEqual(open(cards[2],enrolled.key).result,app.result);
    assert.throws(()=>open(cards[2],randomBytes(32)));
    assert.equal(resumed.reset('unknown'),false);
    assert.equal(resumed.reset('budget'),true);
    await resumed.capture('replace','budget',app,'Budget');
    await resumed.reply('replace','New device');
    assert.match(cards[3].url,/\.invalid\/i\//);
    const stale=accept(cards[3]);
    resumed.reset('budget');
    assert.equal(await resumed.confirm(stale.text,actor),false);
    db.close();
});
test('expired confirmations and unsupported resources leave the original alone',async()=>{
    let now=Date.now();const {state,cards,db}=make(()=>now);
    await state.capture('turn','budget',app,'Budget'); await state.reply('turn','Budget');
    const {text}=accept(cards[0]);now+=11*60000;assert.equal(await state.confirm(text,actor),false);
    for (const candidate of [{...app,csp:{resourceDomains:['https://assets.example']}},{...app,directUnsupported:true},
        {...app,result:{content:[{type:'text',text:randomBytes(5000).toString('base64')}]}}])
        assert.equal(await state.capture('fallback','budget',candidate,'Budget'),undefined);
    assert.deepEqual(await state.reply('fallback','Ordinary reply'),{handled:false});
    for(const server of [{command:'local'},{url:source,headers:{Authorization:'secret'}},{url:source,oauth:{}},
        {url:'https://me:secret@budget.example/mcp'},{url:source+'?access_token=secret'},{url:'http://127.0.0.1:5000/mcp'}])
        assert.equal(await directEndpoint({...server,direct:true}),undefined);
    db.close();
});
test('a lost acknowledgement never submits a second invitation',async()=>{
    let count=0;const {state,db}=make(Date.now,async()=>{count++;throw Error('lost acknowledgement')});
    await state.capture('turn','budget',app,'Budget');
    const expected={handled:true,status:'unconfirmed'};
    assert.deepEqual(await state.reply('turn','My budget'),expected);
    assert.deepEqual(await state.reply('turn','My budget'),expected);
    assert.equal(count,1);db.close();
});

test('concurrent native replies share a batch and a lost receipt leaves later cards unclaimed',async()=>{
    let finish,started;
    const first=new Promise(resolve=>{finish=resolve}), sending=new Promise(resolve=>{started=resolve});
    const cards=[],db=new DatabaseSync(':memory:');
    const options={...config,blooio:undefined,sendblue:{fromNumber:actor,bundleId:'qa',teamId:'qa'}};
    const state=directReplies(db,options,async card=>{cards.push(card);started();return first;});
    for (let i=0;i<3;i++) await state.capture('batch','budget',app,'Budget');
    const a=state.reply('batch','Final answer'),b=state.reply('batch','Final answer');
    await sending;
    assert.equal(cards.length,1);
    assert.match(cards[0].url,/^data:\?ver=1&mcp=\/i\//);
    assert.deepEqual(await state.reply('batch','Other answer'),{handled:true,status:'unconfirmed'});
    finish({handle:'qa',status:'unconfirmed'});
    for (const result of await Promise.all([a,b])) assert.deepEqual(result,{handled:true,status:'unconfirmed'});
    assert.deepEqual(db.prepare('select state from direct_jobs order by rowid').all().map(r=>r.state),['sending','ready','ready']);
    const reopened=directReplies(db,options,async()=>assert.fail('Should never resend an uncertain request'));
    assert.deepEqual(await reopened.reply('batch','Final answer'),{handled:true,status:'unconfirmed'});
    await reopened.capture('long','budget',app,'Budget');
    assert.deepEqual(await reopened.reply('long','a'.repeat(1025)),{handled:false});db.close();
});
test('retention changes and successful delivery discard captured bodies',async t=>{
    const keyEnv='MCP_DIRECT_RETENTION_TEST';process.env[keyEnv]='aa'.repeat(32);
    t.after(()=>{delete process.env[keyEnv]});
    let now=Date.now();const db=new DatabaseSync(':memory:'),cards=[];
    const retained={...config,resultRetention:{hours:24,keyEnv}};
    const sender=async card=>{cards.push(card);};
    let state=directReplies(db,retained,sender,()=>now);
    await state.capture('old','budget',app,'Budget');now+=2*3600000;
    state=directReplies(db,{...retained,resultRetention:{hours:1,keyEnv}},sender,()=>now);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);
    await state.capture('new','budget',app,'Budget');await state.reply('new','Budget');
    assert.equal(await state.confirm(accept(cards[0]).text,actor),true);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);
    await state.capture('another','budget',app,'Budget');directReplies(db,config,sender,()=>now);
    assert.equal(db.prepare('SELECT count(*) AS n FROM direct_saved').get().n,0);db.close();
});

test('Sendblue needs an affirmative receipt; missing handles never trigger retries',async()=>{
    const db=new DatabaseSync(':memory:');let sends=0;
    const state=directReplies(db,{...config,blooio:undefined,sendblue:{fromNumber:actor,teamId:'qa',bundleId:'qa'}},
        async()=>{sends++;});
    await state.capture('turn','budget',app,'Budget');
    for(let i=0;i<2;i++) assert.deepEqual(await state.reply('turn','Budget'),{handled:true,status:'unconfirmed'});
    assert.equal(sends,1);db.close();
});

test('an unmarked server takes the ordinary reply', async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    for (const direct of [undefined, false, 'true']) {
        const server = {url:source + '/private-path', ...(direct !== undefined && {direct})};
        const state = directReplies(db, {...config, mcpServers:{budget:server}}, () => assert.fail('Unexpected card'));
        assert.equal(await state.capture('turn','budget',app,'Budget'), undefined);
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
        await state.capture(turn,'budget',app,'Budget');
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

test('a result opens only with its own ID and exact caption, including the result sent after enrollment',async t=>{
    const {state,cards,db}=make();
    t.after(()=>db.close());
    await state.capture('first','budget',app,'Budget');
    await state.reply('first','Budget 🌱\n2027');
    const {key,text}=accept(cards[0]);
    assert.equal(await state.confirm(text,actor),true);
    await state.capture('second','budget',app,'Budget');
    await state.reply('second','Second caption');
    for (const [card,other] of [[cards[1],cards[2]],[cards[2],cards[1]]]) {
        assert.equal(open(card,key).v,2);
        const swapped=new URL(card.url);
        swapped.pathname=new URL(other.url).pathname;
        assert.throws(()=>open({...card,url:swapped.href},key));
        assert.throws(()=>open({...card,label:other.label},key));
    }
});

test('only public unicast addresses qualify, including every address returned for a name', async ()=>{
    for (const host of ['0.0.0.0','127.1','0x7f000001','10.0.0.1','172.31.255.255','192.168.1.1',
        '169.254.169.254','100.64.0.0','100.127.255.255','198.19.1.2','192.0.2.1','224.0.0.1','255.255.255.255',
        '[::]','[::1]','[::ffff:127.1.2.3]','[fe80::1]','[fd00::1]','[ff02::1]','[2001:db8::1]',
        '[64:ff9b::a00:1]','[2002:a00:1::]','[3fff::1]','localhost.','sub.localhost']) {
        assert.equal(await directEndpoint({url:'https://'+host+'/mcp',direct:true}),undefined,host);
    }
    const server={url:'https://budget.example/mcp',direct:true};
    for (const addresses of [[],['8.8.8.8','10.0.0.2'],['2606:4700::1111','fc00::1'],['invalid']]) {
        assert.equal(await directEndpoint(server,async(host,opts)=>{
            assert.equal(host,'budget.example'); assert.deepEqual(opts,{all:true});
            return addresses.map(address=>({address}));
        }),undefined);
    }
    assert.equal(await directEndpoint(server,async()=>{throw Error('DNS unavailable')}),undefined);
    assert.equal(await directEndpoint(server,async()=>['8.8.8.8','2606:4700::1111'].map(address=>({address}))),server.url);
});

test('a DNS change before delivery or confirmation withholds the card',async t=>{
    const cards=[],db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const configWithName={...config,mcpServers:{budget:{url:'https://budget.example/mcp',direct:true}}};
    let address='8.8.8.8';
    const state=directReplies(db,configWithName,async card=>cards.push(card),Date.now,async()=>[{address}]);
    await state.capture('turn','budget',app,'Budget');
    address='10.0.0.1';
    assert.deepEqual(await state.reply('turn','Budget'),{handled:false});
    assert.equal(cards.length,0);
    assert.equal(await state.capture('private','budget',app,'Budget'),undefined);
    address='8.8.8.8';
    await state.reply('turn','Budget');
    const {text}=accept(cards[0]);
    address='fd00::1';
    assert.equal(await state.confirm(text,actor),false);
    assert.equal(cards.length,1);
});

test('Swift opens both carrier formats and refuses swapped identity and non-public literals', {skip:process.platform!=='darwin'}, async t=>{
    const dir=mkdtempSync(join(tmpdir(),'imsg-swift-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const root=fileURLToPath(new URL('../',import.meta.url)), binary=join(dir,'receiver');
    const built=spawnSync('xcrun',['swiftc','-module-cache-path',join(dir,'cache'),'ios/DirectEnvelope.swift',
        'test/DirectNativeReceiver.swift','-o',binary],{cwd:root,encoding:'utf8'});
    assert.equal(built.status,0,built.stderr);
    const {state,cards,db}=make();
    t.after(()=>db.close());
    await state.capture('fixture','budget',app,'Budget');
    await state.reply('fixture','Café 🌱\nBudget');
    const {text,key}=accept(cards[0]);
    assert.equal(await state.confirm(text,actor),true);
    const card=cards[1], url=new URL(card.url);
    function receive(url,caption) {
        return spawnSync(binary,[],{cwd:dir,encoding:'utf8',input:JSON.stringify({url,caption,
            endpoint:source,key:key.toString('base64'),publicEndpoints:[source,'https://budget.example','https://[2606:4700::1111]'],
            privateEndpoints:['http://127.0.0.1','https://127.1','https://2130706433','https://0x7f000001','https://127.0.0.1.',
                'https://10.0.0.1','https://172.31.0.1','https://192.168.0.1','https://100.64.2.3','https://169.254.2.3',
                'https://[::1]','https://[::ffff:c0a8:101]','https://[fe80::1]','https://[fc00::1]','https://[ff02::1]','https://[2001:db8::1]']})});
    }
    for (const address of [url.href,'data:?ver=1&mcp='+url.pathname+'&state='+url.hash.slice(1)]) {
        const result=receive(address,card.label);
        assert.equal(result.status,0,result.stderr);
        assert.deepEqual(JSON.parse(result.stdout),app.result);
        assert.notEqual(receive(address.replace(card.id,'z'.repeat(32)),card.label).status,0);
        assert.notEqual(receive(address,card.label.normalize('NFD')).status,0);
    }
});

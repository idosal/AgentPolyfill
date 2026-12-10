import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { agentRequest } from '../agent-client.mjs';
import { ownBrokerDirectory } from '../broker-socket.mjs';
import { retainedResults } from '../retained-results.mjs';

test('broker ownership preserves live sockets, symlinks and regular files', async t => {
    const dir = await mkdtemp(join(tmpdir(),'imsg-lock-')), socket = join(dir,'agent.sock');
    t.after(() => rm(dir,{recursive:true,force:true}));
    const lock = await ownBrokerDirectory(socket);
    try { await assert.rejects(ownBrokerDirectory(socket)); } finally { lock.close(); }
    const server = net.createServer(peer => peer.end());
    server.listen(socket);
    await once(server,'listening');
    try {
        await assert.rejects(ownBrokerDirectory(socket));
        assert.ok((await lstat(socket)).isSocket());
    } finally { await new Promise(resolve => server.close(resolve)); }
    await writeFile(socket,'occupied');
    await assert.rejects(ownBrokerDirectory(socket));
    assert.equal(await readFile(socket,'utf8'),'occupied');
    const link = join(dir,'link');
    await symlink(socket,link);
    await assert.rejects(ownBrokerDirectory(link));
    assert.ok((await lstat(link)).isSymbolicLink());
});

test('native recovery has a fixed hour, seals turn associations and honors revocation and opt-out', () => {
    const db = new DatabaseSync(':memory:');
    const cfg = {socket:'/private/test.sock',chatId:'chat',mcpServers:{a:{},b:{retainResults:false}},
        resultRetention:{hours:3,keyEnv:'KEY'}};
    let clock = 0;
    const start = () => retainedResults(db,cfg,['a','b'],{KEY:'ab'.repeat(32)},()=>clock);
    const turn = 'hermes:private-event', app = {tool:{},html:'private payload',result:{},warnings:[],csp:{}};
    try {
        const store = start(), journal = store.replies;
        store.saveIdentity({secret:'pair'});
        journal.begin(turn,'operation-one');
        store.save('first-reference','a','A',app,{}, {turn,operation:'operation-one'});
        clock += 3599000;
        journal.begin(turn,'operation-two');
        store.save('second-reference','b','B',app,{}, {turn,operation:'operation-two'});
        assert.equal(store.read('second-reference'),undefined);
        assert.deepEqual(start().replies.get(turn).items.map(item => item.id),['first-reference','second-reference']);
        const {tag,body} = db.prepare('SELECT tag,body FROM native_replies').get();
        assert.notEqual(tag,turn);
        for (const literal of [turn,'first-reference','second-reference']) assert.ok(!Buffer.from(body).includes(literal));
        clock += 1000;
        assert.equal(journal.get(turn),undefined);
        assert.ok(store.has('first-reference'));
        journal.prune();
        assert.equal(db.prepare('SELECT count(*) AS n FROM native_replies').get().n,0);
        journal.begin(turn,'third');
        cfg.approvedDomains = ['https://new.example'];
        const changed = start();
        assert.equal(changed.replies.get(turn),undefined);
        changed.replies.begin(turn,'fourth');
        changed.revoke();
        assert.equal(start().replies.get(turn),undefined);
    } finally { db.close(); }
});

for (const provider of ['blooio','sendblue']) test(provider + ' final reply survives SIGKILL and suppresses duplicate, ambiguous and incomplete batches', {timeout:30000}, async t => {
    const dir = await mkdtemp(join(tmpdir(),'imsg-final-')), socket = join(dir,'agent.sock');
    const path = name => fileURLToPath(new URL(name,import.meta.url));
    const capture = join(dir,'provider.jsonl'), trace = join(dir,'calls'), config = join(dir,'service.json');
    const chatId = 'iMessage;-;+18885551212', agentSession = 'hermes:fixture', unknown = 'Lost acknowledgement';
    const portProbe = net.createServer();
    portProbe.listen(0,'127.0.0.1');
    await once(portProbe,'listening');
    const port = portProbe.address().port;
    await new Promise(resolve => portProbe.close(resolve));
    const routing = provider === 'blooio' ? {nativeDelivery:'gateway',blooio:{channelId:'ch_fixture'}} : {
        nativeDelivery:'gateway', sendblue:{fromNumber:'+12025550102',statusCallbackSecretEnv:'WEBHOOK'},
        endpoints:{host:{origin:'https://receipts.example',port}},
    };
    Object.assign(routing[provider],{teamId:'ABCDE12345',bundleId:'test.counter.extension'});
    await writeFile(config,JSON.stringify({socket,chatId,serverName:'counter',
        mcpServers:{counter:{command:process.execPath,args:[path('agent-fixture.mjs'),trace]}},
        resultRetention:{hours:2,keyEnv:'KEY'},
        ...routing}));
    let child;
    async function stop(signal) {
        if (child && child.exitCode === null && child.signalCode === null) {
            const done = once(child,'exit');
            child.kill(signal);
            await done;
        }
    }
    t.after(async () => { await stop('SIGTERM'); await rm(dir,{recursive:true,force:true}); });
    async function start() {
        child = spawn(process.execPath,['--import',path('capture-bubble.mjs'),path('../agent-service.mjs'),config],
            {stdio:['ignore','pipe','inherit'],env:{...process.env,KEY:'a1'.repeat(32),BLOOIO_API_KEY:'fixture-only',
                WEBHOOK:'callback-secret',SENDBLUE_API_KEY_ID:'fixture-id',SENDBLUE_API_SECRET_KEY:'fixture-secret',
                MCP_BUBBLE_CAPTURE:capture,MCP_TEST_LOST_ACK_CAPTION:unknown}});
        for await (const line of createInterface({input:child.stdout})) if (line === 'Messages gateway ready.') return;
        throw Error('Broker failed to start');
    }
    const restart = async () => { await stop('SIGKILL'); await start(); };
    const records = async file => (await readFile(file,'utf8')).trim().split('\n').map(line => JSON.parse(line));
    async function waitFor(check) {
        const deadline = Date.now()+5000;
        while (!await check()) { assert.ok(Date.now()<deadline,'Expected test event'); await delay(10); }
    }
    const request = (path,body) => agentRequest(socket,path,{chatId,...body});
    await start();
    const {tools} = await request('/catalog',{});
    const descriptor = tools.find(tool => tool.name === 'create');
    const invoke = (turn,callId,args={}) => request('/invoke',{turn,callId,agentSession,tool:'create',descriptor,args});
    const prepare = async turn => (await request('/prepare-reply',{turn})).ids;
    const reply = (turn,text,prepared) => request('/reply',{turn,text,prepared});
    const turn = 'hermes:one', text = 'Two apps', accepted = {handled:true,status:'submitted'};
    const uncertain = {handled:true,status:'unconfirmed'};
    const first = await invoke(turn,'a'), second = await invoke(turn,'b');
    const ids = [first.invocation.id,second.invocation.id];
    assert.deepEqual(await prepare(turn),ids);
    await restart();
    assert.deepEqual(await prepare(turn),ids);
    await assert.rejects(request('/prepare-reply',{chatId:'another chat',turn}));
    await assert.rejects(reply('hermes:different',text,ids));
    await assert.rejects(reply(turn,text,[...ids].reverse()));
    assert.deepEqual(await Promise.all([reply(turn,text,ids),reply(turn,text,ids)]),[accepted,accepted]);
    const cards = (await records(capture)).map(record => record.imessage_app ?? {...record.app_card.layout,url:record.app_card.url});
    assert.deepEqual(cards.map(card => card.caption),[first.invocation.label,text]);
    assert.deepEqual(cards.map(card => new URL(card.url).pathname.split('/').pop()),ids);
    await restart();
    assert.deepEqual(await reply(turn,text),accepted);
    assert.deepEqual(await reply(turn,'A later answer'),{handled:false});
    assert.equal((await records(capture)).length,2);

    const lostTurn = 'hermes:two';
    await invoke(lostTurn,'c');
    const unacknowledged = reply(lostTurn,unknown).catch(() => {});
    await waitFor(async () => (await records(capture)).length === 3);
    await restart();
    await unacknowledged;
    assert.deepEqual(await reply(lostTurn,unknown),uncertain);
    assert.deepEqual(await reply(lostTurn,'Changed answer'),uncertain);
    await invoke(lostTurn,'added-after-lost-ack');
    assert.deepEqual(await reply(lostTurn,unknown),uncertain);
    assert.equal((await records(capture)).length,3);

    const interrupted = 'hermes:three';
    await invoke(interrupted,'d');
    const unfinished = invoke(interrupted,'e',{waitForRelease:true}).catch(() => {});
    const toolCalls = async () => (await records(trace)).filter(event => event.method === 'tools/call').length;
    await waitFor(async () => await toolCalls() === 6);
    await restart();
    await unfinished;
    assert.deepEqual(await reply(interrupted,'Partial turn'),uncertain);
    await assert.rejects(invoke(interrupted,'e',{waitForRelease:true}));
    assert.equal((await records(capture)).length,3);
    assert.equal(await toolCalls(),6);

    const lateTurn = 'hermes:expired';
    const {invocation} = await invoke(lateTurn,'f');
    const db = new DatabaseSync(join(dir,'invocations.sqlite'));
    try { db.exec('UPDATE native_replies SET expires=0'); } finally { db.close(); }
    assert.deepEqual(await prepare(lateTurn),[]);
    await assert.rejects(reply(lateTurn,'Expired prepared answer',[invocation.id]));
    assert.equal((await records(capture)).length,3);

    if (provider === 'sendblue') {
        const turn = 'hermes:callback';
        await invoke(turn,'g');
        const pending = reply(turn,unknown).catch(() => {});
        await waitFor(async () => (await records(capture)).length === 4);
        await restart();
        await pending;
        const last = (await records(capture)).at(-1);
        const callback = new URL(last.status_callback);
        const body = {message_handle:'original-card',status:'DELIVERED',from_number:last.from_number,
            number:last.number,is_outbound:true,app_card:{url:last.app_card.url}};
        const post = (secret, path = callback.pathname, payload = body) => new Promise((resolve,reject) => {
            const req = http.request({hostname:'127.0.0.1',port,path,method:'POST',headers:{
                host:callback.host,'content-type':'application/json','sb-signing-secret':secret}}, res => {
                res.resume(); resolve(res.statusCode);
            });
            req.on('error',reject);
            req.end(JSON.stringify(payload));
        });
        const status = () => request('/reply-status',{turn});
        assert.deepEqual(await status(),{cards:['unconfirmed']});
        assert.equal(await post('wrong'),403);
        assert.equal(await post('callback-secret',callback.pathname,{...body,number:'+10000000000'}),404);
        assert.deepEqual(await status(),{cards:['unconfirmed']});
        assert.equal(await post('callback-secret'),200);
        assert.equal(await post('callback-secret'),200);
        await restart();
        assert.deepEqual(await status(),{cards:['delivered']});
        await assert.rejects(request('/reply-status',{chatId:'another chat',turn}));
        assert.deepEqual(await reply(turn,unknown),{handled:true,status:'delivered'});
        assert.deepEqual(await reply(turn,'Ordinary follow-up'),{handled:false});
        assert.equal((await records(capture)).length,4);
        assert.equal(await toolCalls(),8);
    }
});

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { agentRequest } from '../agent-client.mjs';
import { retainedResults } from '../retained-results.mjs';
import { changePoll, reviewQueue } from '../web/availability.mjs';

test('reviews are FIFO, independent, bounded and cancelled on teardown', async () => {
    const queue = reviewQueue(), choices = [], show = name => queue.run(() =>
        new Promise(resolve => choices.push({name,resolve})));
    const first = show('tool A'), second = show('tool B');
    assert.deepEqual(choices.map(c=>c.name), ['tool A']);
    choices[0].resolve(false);
    assert.equal(await first, false);
    assert.equal(choices[1].name,'tool B');
    const abandoned = Array.from({length:16}, () => show('after close'));
    await assert.rejects(show('overflow'));
    queue.close();
    await Promise.all(abandoned.map(p => assert.rejects(p)));
    choices[1].resolve(true);
    assert.equal(await second, true);
    await assert.rejects(show('closed'));
    assert.equal(choices.length,2);
});

test('only transient changes reads retry, recovery clears the notice, loss of access closes immediately', async () => {
    let failure, clock=0, schedule, message;
    const states=[];
    const poll=changePoll(async()=>{ if (failure) throw failure; }, {
        status:s=>states.push(s), schedule:(_,ms)=>{schedule=ms;}, stop:m=>{message=m;},
    },()=>clock);
    failure = Error('disconnected'); await poll();
    assert.ok(states.at(-1)); assert.equal(schedule,10000);
    failure = {status:503}; await poll(); assert.equal(schedule,15000);
    failure = null; await poll(); assert.equal(states.at(-1),false); assert.equal(schedule,5000);
    failure = {status:429}; await poll();
    clock=61000; await poll(); assert.match(message,/reconnect/);
    for (const status of [403,404,410]) {
        failure = {status}; message=undefined; await poll(); assert.match(message,/Access ended/);
    }
});

test('retention is opt-in, scoped, authenticated, revocable and expires on read', () => {
    const db=new DatabaseSync(':memory:');
    try {
        const cfg={socket:'/tmp/test.sock',chatId:'first',mcpServers:{a:{},b:{retainResults:false}}};
        const env={TEST_KEY:'a1'.repeat(32)}, names=['a','b'];
        assert.equal(retainedResults(db,cfg,names,env),undefined);
        cfg.resultRetention={keyEnv:'TEST_KEY',hours:2};
        let clock=0;
        const start=()=>retainedResults(db,cfg,names,env,()=>clock);
        const a=start();
        a.saveIdentity({secret:'original'});
        const app={tool:{name:'open'}, html:'private html', args:{private:1}, result:{}, csp:{}, warnings:[]};
        a.save('one','a','One',app,{}); a.save('two','b','Two',app,{});
        assert.equal(a.has('two'),false);
        a.update('one',{caption:'private caption'});
        const row=db.prepare('SELECT original,details FROM saved_results').get();
        assert.ok(!Buffer.from(row.original).includes('private html'));
        assert.ok(!Buffer.from(row.details).includes('private caption'));
        assert.throws(()=>retainedResults(db,cfg,names,{TEST_KEY:'ab'.repeat(32)}));
        assert.throws(()=>retainedResults(db,{...cfg,chatId:'other'},names,env));
        cfg.resultRetention.hours=1;
        const recovered=start();
        assert.equal(recovered.identity.secret,'original');
        assert.deepEqual(recovered.read('one').app,app);
        cfg.resultRetention.hours=2;
        const extended=start();
        clock=3600000;
        assert.equal(extended.read('one'),undefined);
        assert.equal(recovered.read('one'),undefined);
        assert.deepEqual(recovered.list(),[]);
        recovered.save('new','a','New',app,{});
        db.prepare("UPDATE saved_results SET original=zeroblob(length(original))").run();
        assert.equal(recovered.read('new'),undefined);
        cfg.approvedDomains=['https://new.example'];
        const changed=start();
        assert.equal(changed.identity,undefined); assert.deepEqual(changed.list(),[]);
        changed.saveIdentity({secret:'fresh'}); changed.save('new','a','New',app,{});
        changed.revoke(); assert.equal(start().identity,undefined); assert.deepEqual(start().list(),[]);
    } finally { db.close(); }
});

test('two servers, one pairing, delayed thumbnail, original received reference and no redispatch after restart', {timeout:25000}, async t => {
    const dir=await mkdtemp(join(tmpdir(),'imsg-reopen-')), socket=join(dir,'agent.sock');
    const path=name=>fileURLToPath(new URL(name,import.meta.url));
    const chatId='iMessage;-;+18885551212', capture=join(dir,'provider.jsonl');
    const cfg={socket,chatId, serverNames:['first','second'],resultRetention:{hours:2,keyEnv:'TEST_KEY'},
        nativeDelivery:'gateway', sendblue:{fromNumber:'+12025550102',teamId:'ABCDE12345',bundleId:'test.counter.extension'},
        mcpServers:Object.fromEntries(['first','second'].map(n=>[n,{command:process.execPath,
            args:[path('agent-fixture.mjs'),join(dir,n),'--parallel-reviews']}]))};
    const config=join(dir,'service.json'); await writeFile(config,JSON.stringify(cfg));
    let child;
    async function stop(signal='SIGTERM') {
        if (child && child.exitCode === null && child.signalCode === null) {
            const done=once(child,'exit'); child.kill(signal); await done;
        }
    }
    t.after(async()=>{await stop(); await rm(dir,{recursive:true,force:true});});
    async function start() {
        child=spawn(process.execPath,['--experimental-test-module-mocks','--import',path('deferred-thumbnail.mjs'),
            path('../agent-service.mjs'),config],{stdio:['ignore','pipe','inherit'],env:{...process.env,TEST_KEY:'f1'.repeat(32),
            TEST_THUMBNAIL_DIR:dir,MCP_BUBBLE_CAPTURE:capture,SENDBLUE_API_KEY_ID:'fixture-id',SENDBLUE_API_SECRET_KEY:'fixture-secret'}});
        for await (const line of createInterface({input:child.stdout})) if(line === 'Messages gateway ready.') return new URL((await agentRequest(socket,'/owner-pairing-link',{chatId})).url);
        throw Error('Startup failed');
    }
    const pair=await start(), {tools}=await agentRequest(socket,'/catalog',{});
    const headers={authorization:'Bearer '+pair.hash.slice(1)};
    const get=async(path,extra={})=>fetch(pair.origin+path,{headers:{...headers,...extra}});
    const invoke=(descriptor,callId)=>agentRequest(socket,'/invoke',{chatId,turn:callId,callId,descriptor,tool:descriptor.name,args:{x:99}});
    const entries=tools.filter(d=>d.name.endsWith('__create'));
    assert.deepEqual(entries.map(d=>d.name),['first__create','second__create']);
    const [a,b]=await Promise.all(entries.map((d,i)=>invoke(d,'turn'+i)));
    const ref='/v/'+a.invocation.id, second='/v/'+b.invocation.id;
    assert.equal((await (await get('/inbox')).json()).items.length,2);
    const db=new DatabaseSync(join(dir,'invocations.sqlite'));
    try {
        const oldKey=(source,id)=>createHash('sha256').update(JSON.stringify([chatId,source,id])).digest('hex');
        const lookup=db.prepare('SELECT id FROM invocations WHERE id=?');
        assert.ok(lookup.get(oldKey('first','turn0')), 'A rollback must still recognize the original dispatch');
        db.prepare('INSERT INTO invocations VALUES (?)').run(oldKey('second','legacy'));
        await assert.rejects(invoke(entries[0],'legacy'), 'An old receipt must prevent dispatch on another server');
    } finally { db.close(); }
    const reply=await agentRequest(socket,'/reply',{chatId,turn:'turn0',text:'Live answer'});
    assert.equal(reply.status,'submitted'); // Renderer still blocked on the release file.
    assert.equal((await (await get(ref+'/preview')).json()).image,undefined);
    const card=JSON.parse(await readFile(capture,'utf8')).app_card;
    assert.ok(card.url.endsWith('/'+a.invocation.id));
    const open=async prefix=>new URL((await (await get(prefix+'/open')).json()).url);
    const rpc=(prefix,view,path,body={})=>fetch(pair.origin+prefix+path,{method:'POST',body:JSON.stringify(body),
        headers:{origin:pair.origin,authorization:'Bearer '+view.hash.slice(1),'content-type':'application/json'}});
    const owner=await open(ref), ownerB=await open(second);
    const original=await (await rpc(ref,owner,'/session')).json();
    assert.equal(original.server,'first'); assert.equal(original.tool.name,'create');
    assert.equal((await (await rpc(second,ownerB,'/session')).json()).server,'second');
    const guest=new URL((await (await rpc(ref,owner,'/share')).json()).url);
    const {ticket}=await (await rpc(ref,owner,'/rpc',{method:'tools/call',params:{name:'read-back'}})).json();
    const {mirrorKey}=await (await get(second+'/open')).json();
    const pixel=await readFile(new URL('preview-pixel.jpg', import.meta.url));
    const mirrored=await fetch(pair.origin+second+'/preview-frame',{method:'PUT',body:pixel,
        headers:{...headers,'x-preview-key':mirrorKey,'content-type':'image/jpeg'}});
    assert.equal(mirrored.status,200);
    await writeFile(join(dir,'release'),'');
    for(let n=0;n<50 && !(await (await get(ref+'/preview')).json()).image;n++) await wait(25);
    assert.equal((await (await get(ref+'/preview')).json()).image.data,'c25hcHNob3Q=');
    assert.equal((await (await get(second+'/preview')).json()).image.data,pixel.toString('base64'));
    const browserTest = await import('./review-browser.mjs');
    await t.test('the web approval prompt shows invisible argument characters as escapes', () =>
        browserTest.verifyConcurrentReviews(owner, guest));
    const trace=async n=>(await readFile(join(dir,n),'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual((await trace('first')).filter(r=>r.method==='tools/call').map(r=>r.name),['create','read-back','read-back','read-back']);
    assert.deepEqual((await trace('second')).filter(r=>r.method==='tools/call').map(r=>r.name),['create']);
    const before=await Promise.all(['first','second'].map(trace));
    await stop(); assert.equal((await start()).href,pair.href);
    const recovered=await open(ref), session=await (await rpc(ref,recovered,'/session')).json();
    assert.notEqual(recovered.href,owner.href); assert.deepEqual(session.result,original.result);
    assert.equal(session.html,original.html); assert.deepEqual(session.args,original.args);
    assert.deepEqual(session.capabilities,{}); assert.ok(session.retained);
    for(const old of [owner,guest]) assert.equal((await rpc(ref,old,'/session')).status,403);
    assert.equal((await rpc(ref,recovered,'/decision',{ticket,allow:true})).status,403);
    assert.equal((await rpc(ref,recovered,'/rpc',{method:'tools/list'})).status,403);
    const saved=await (await get(ref+'/preview')).json();
    assert.equal(saved.caption,'Live answer'); assert.equal(saved.image.data,'c25hcHNob3Q=');
    assert.deepEqual(await Promise.all(['first','second'].map(trace)),before);
    await assert.rejects(invoke(entries[1],'turn0'));
    await stop('SIGUSR2'); const fresh=await start();
    assert.notEqual(fresh.hash,pair.hash);
    assert.equal((await fetch(fresh.origin+ref+'/open',{headers})).status,403);
    assert.equal((await fetch(fresh.origin+ref+'/open',{headers:{authorization:'Bearer '+fresh.hash.slice(1)}})).status,404);
});

test('a paired preview poll admits overflow once and queued snapshots yield to receiver images', {timeout:15000}, async t => {
    const dir = await mkdtemp(join(tmpdir(),'imsg-preview-'));
    const socket = join(dir,'agent.sock'), chatId = 'iMessage;-;+18885551212';
    const file = name => fileURLToPath(new URL(name,import.meta.url));
    const config = {socket, chatId, serverName:'fixture', mcpServers:{fixture:{
        command:process.execPath, args:[file('agent-fixture.mjs'), join(dir,'wire')],
    }}, nativeDelivery:'gateway', sendblue:{fromNumber:'+12025550102', teamId:'ABCDE12345', bundleId:'test.counter.extension'}};
    await writeFile(join(dir,'service.json'),JSON.stringify(config));
    const child = spawn(process.execPath,['--experimental-test-module-mocks','--import',file('deferred-thumbnail.mjs'),
        file('../agent-service.mjs'),join(dir,'service.json')],{stdio:['ignore','pipe','inherit'],env:{
        ...process.env, TEST_THUMBNAIL_DIR:dir, TEST_BROWSER_RETRY:"1", SENDBLUE_API_KEY_ID:'fixture-id', SENDBLUE_API_SECRET_KEY:'fixture-secret',
    }});
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) {
            const done = once(child,'exit'); child.kill(); await done;
        }
        await rm(dir,{recursive:true,force:true});
    });
    let pair;
    for await (const line of createInterface({input:child.stdout})) {
        if (line === 'Messages gateway ready.') { pair = new URL((await agentRequest(socket,'/owner-pairing-link',{chatId})).url); break; }
    }
    assert.ok(pair);
    const {tools} = await agentRequest(socket,'/catalog',{});
    const descriptor = tools.find(tool=>tool.name === 'create');
    const headers = {authorization:'Bearer '+pair.hash.slice(1)};
    const roots = [];
    async function invoke(ordinal) {
        const {invocation} = await agentRequest(socket,'/invoke',{tool:descriptor.name, descriptor,
            chatId, turn:'test', callId:String(ordinal), args:{ordinal}});
        roots[ordinal] = pair.origin+'/v/'+invocation.id;
    }
    const events = async () => (await readFile(join(dir,'renders.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
    const preview = (n,extra={}) => fetch(roots[n]+'/preview',{headers:{...headers,...extra}});
    async function waitForImage(n) {
        const until = Date.now()+4000;
        do {
            const {image} = await (await preview(n)).json();
            if (image) return image;
            await wait(25);
        } while (Date.now() < until);
        assert.fail('No snapshot for invocation '+n);
    }

    for (let n=0; n<11; n++) await invoke(n);
    assert.deepEqual((await events()).map(e=>e.ordinal),[0,1]);
    const firstRead = await preview(10);
    const tag = firstRead.headers.get('etag');
    assert.equal((await firstRead.json()).image,undefined);

    const {mirrorKey} = await (await fetch(roots[2]+'/open',{headers})).json();
    const jpeg = await readFile(new URL('preview-pixel.jpg',import.meta.url));
    const frame = await fetch(roots[2]+'/preview-frame',{method:'PUT',body:jpeg,
        headers:{...headers,'x-preview-key':mirrorKey,'content-type':'image/jpeg'}});
    assert.equal(frame.status,200);
    await invoke(11);
    await writeFile(join(dir,'release'),'');
    await waitForImage(11);
    assert.equal((await preview(10,{authorization:'Bearer wrong'})).status,403);
    const starts = async () => (await events()).filter(e=>e.event==='start').map(e=>e.ordinal);
    assert.deepEqual(await starts(),[0,1,3,4,5,6,7,8,9,11]);

    // Conditional polling can trigger the deferred capture before its ETag changes.
    const reads = await Promise.all(Array.from({length:4},()=>preview(10,{'if-none-match':tag})));
    assert.ok(reads.every(r=>r.status===200 || r.status===304));
    assert.equal((await waitForImage(10)).mimeType,'image/png');
    assert.deepEqual(await starts(),[0,1,3,4,5,6,7,8,9,11,10]);
    assert.equal((await waitForImage(2)).data,jpeg.toString('base64'));
    await invoke(12);
    assert.equal((await waitForImage(12)).mimeType,'image/png');
    assert.equal((await starts()).filter(n => n === 12).length,2);
    const wire = (await readFile(join(dir,'wire'),'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(wire.filter(r=>r.method==='tools/call').length,13);
});

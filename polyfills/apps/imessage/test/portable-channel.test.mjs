import test from 'node:test';
import assert from 'node:assert/strict';
import { portableChannel } from '../portable-channel.mjs';

const chatId = 'iMessage;-;+12025550103';
async function setup({ seen = new Set(), replyStatus, invoke = async () => ({result:{content:[]}}), reply = async () => ({handled:false}) } = {}) {
    let notify, code, allowed = true, plain = 0;
    const reader = { close:async () => {}, async callTool({name}) {
        if (name === 'chat_messages') return { isError: !allowed };
        plain++;
        return { content:[] };
    }};
    const channel = await portableChannel({host:'pi',channel:{command:'fixture'}}, {
        chatId, invoke, reply, replyStatus, canonical:a=>a, context:()=>null, enrollment:k=>{code=k},
        connectChannel:async (_, fn)=>{ notify=fn; return reader },
        inbox:{restore() {}, pair() {}, reset() {}, retire() {}, admit(id) { if (seen.has(id)) return false; seen.add(id); return true }},
    });
    channel.enrollment();
    const client = {host:'pi', scope:'one'};
    const pair = () => channel.handle('pair', {...client,code});
    const {grant,watch} = await pair();
    const call = (action, args={}) => channel.handle(action,{...client, grant, ...args});
    const emit = (guid, text, chat=chatId) => notify({params:{content:text,meta:{user:'fictional',message_id:guid,chat_id:chat}}});
    return {channel,call,pair,emit,grant,watch,plain:()=>plain,deny:()=>{allowed=false}};
}

test('two incoming messages have separate ownership and retry state; a watcher sees only opaque references',async () => {
    const h=await setup();
    const before=await h.channel.handle('poll',{watch:h.watch});
    h.emit('x','wrong route','elsewhere'); h.emit('a','first'); h.emit('a','duplicate'); h.emit('b','second');
    const page=await h.channel.handle('poll',{watch:h.watch,cursor:before.cursor,maxEvents:1});
    assert.equal(page.hasMore,true);
    assert.deepEqual(Object.keys(page.events[0].data),['message']);
    assert.ok(!JSON.stringify(page).includes('first'));
    const message=page.events[0].data.message;
    assert.equal((await h.call('receive',{message})).text,'first');
    await assert.rejects(h.call('receive',{grant:h.watch}));
    await assert.rejects(h.call('receive',{scope:'other'}));
    await assert.rejects(h.call('receive',{host:'cursor'}));
    await assert.rejects(h.call('reply',{message,text:h.grant}));
    await assert.rejects(h.call('invoke',{message,args:{leak:h.watch}}));
    const replies = await Promise.all([1,2].map(()=>h.call('reply',{message,text:'Done'})));
    assert.deepEqual(replies,[{status:'submitted'},{status:'submitted'}]); assert.equal(h.plain(),1);
    await assert.rejects(h.call('reply',{message,text:'Changed'}));
    await assert.rejects(h.call('invoke',{message,args:{}}));
    assert.equal((await h.call('receive')).text,'second');
    h.deny(); await assert.rejects(h.call('receive'));
    assert.equal((await h.channel.handle('poll',{watch:h.watch,cursor:page.cursor})).error,'watch');
    await h.call('disconnect'); await assert.rejects(h.call('receive'));
    assert.equal((await h.channel.handle('poll',{watch:h.watch,cursor:page.cursor})).error,'watch');
    assert.notEqual((await h.pair()).grant,h.grant);
});

test('an in-flight app call finishes before reply submission; ambiguous native sends never fall back to text',async () => {
    let unblock, started, submits=0;
    const running = new Promise(resolve=>{started=resolve});
    const h=await setup({invoke:async () => {
        started(); await new Promise(resolve=>{unblock=resolve}); return {result:{content:[]}};
    }, reply:async () => { submits++; throw Error('Lost response'); }});
    h.emit('a','budget');
    const {message}=await h.call('receive');
    const operation=h.call('invoke',{message,tool:'budget',args:{}});
    await running;
    const first=h.call('reply',{message,text:'Ready'}); await new Promise(setImmediate);
    assert.equal(submits,0); unblock(); await operation;
    assert.deepEqual(await first,{status:'unconfirmed'});
    assert.deepEqual(await h.call('reply',{message,text:'Ready'}),{status:'unconfirmed'});
    assert.equal(submits,1); assert.equal(h.plain(),0);
});

test('rotation and restart reject previous receipts, watches and duplicate inbound GUIDs',async () => {
    const seen=new Set();
    const original=await setup({seen}); original.emit('same','private');
    const before=await original.call('receive'); assert.ok(before.message);
    original.channel.reset();
    await assert.rejects(original.call('receive',{message:before.message}));
    const next=await setup({seen}); next.emit('same','replayed');
    assert.deepEqual(await next.call('receive'),{message:null});
    await assert.rejects(next.call('reply',{message:before.message,text:'wrong'}));
});


test('poll reports retention gaps, paginates in order and starts new watches at the current position', async () => {
    const h = await setup();
    const poll = (args = {}) => h.channel.handle('poll', { watch: h.watch, ...args });
    const first = await poll();
    for (let i = 0; i < 65; i++) h.emit('guid-' + i, 'message ' + i);
    const page = await poll({ cursor: first.cursor, maxEvents: 1 });
    assert.equal(page.truncated, true);
    assert.equal(page.hasMore, true);
    assert.equal((await h.call('receive', {message: page.events[0].data.message})).text, 'message 1');
    const rest = await poll({ cursor: page.cursor });
    assert.equal(rest.truncated, false);
    assert.equal(rest.hasMore, false);
    assert.equal(rest.events.length, 63);
    assert.equal((await poll()).cursor, rest.cursor);
    assert.deepEqual((await poll({cursor: rest.cursor})).events, []);
    assert.equal((await poll({cursor: 'invalid'})).error, 'cursor');
});

test('rotating during an app invocation closes the old session before it can read the result or send', async () => {
    let release, start, submissions = 0;
    const running = new Promise(resolve => { start = resolve; });
    const h = await setup({invoke: async () => {
        start();
        await new Promise(resolve => { release = resolve; });
        return {result: {content: []}};
    }, reply: async () => { submissions++; return {handled: true, status: 'submitted'}; }});
    h.emit('guid', 'budget');
    const {message} = await h.call('receive');
    const op = h.call('invoke', {message, tool: 'budget', args: {}});
    await running;
    const pending = h.call('reply', {message, text: 'Budget ready.'});
    await new Promise(setImmediate);
    h.channel.reset();
    release();
    await assert.rejects(op);
    assert.equal((await pending).status, 'unconfirmed');
    assert.equal(submissions, 0);
    assert.equal(h.plain(), 0);
});

test('withdrawing admission while a tool runs prevents release of its result', async () => {
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const h = await setup({invoke: async () => {
        started.resolve();
        await finish.promise;
        return {result: {content: [{type: 'text', text: 'original result'}]}};
    }});
    h.emit('busy', 'budget');
    const {message} = await h.call('receive');
    const op = h.call('invoke', {message, tool: 'budget', args: {}});
    await started.promise;
    h.deny();
    finish.resolve();
    await assert.rejects(op, /admission ended/);
});

test('a plain reply rechecks admission after the asynchronous app reply lookup', async () => {
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const h = await setup({reply: async () => {
        started.resolve();
        await finish.promise;
        return {handled: false};
    }});
    h.emit('plain', 'say hello');
    const {message} = await h.call('receive');
    const pending = h.call('reply', {message, text: 'Hello'});
    await started.promise;
    h.deny();
    finish.resolve();
    assert.equal((await pending).status, 'unconfirmed');
    assert.equal(h.plain(), 0);
});


test('a receipt query rechecks admission after provider lookup and cannot send a second reply',async () => {
    const entered=Promise.withResolvers(), provider=Promise.withResolvers();
    const h=await setup({replyStatus:async turn => { entered.resolve(turn); return provider.promise; }});
    h.emit('guid','Status please');
    const {message}=await h.call('receive');
    await assert.rejects(h.call('delivery',{message,scope:'other'}));
    const status=h.call('delivery',{message});
    assert.ok((await entered.promise).endsWith(':'+message));
    h.deny();
    provider.resolve({cards:['delivered']});
    await assert.rejects(status);
    assert.equal(h.plain(),0);
});

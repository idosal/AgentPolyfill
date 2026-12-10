import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openRenderer } from '../renderer.mjs';

const uri = 'ui://fixture/counter';
const ready = 'console.log(JSON.stringify({type:"ready", url:"http://fixture.invalid", token:"fixture"}));';
function helperOptions(t, source) {
    const cwd = mkdtempSync(join(tmpdir(), 'renderer-lifetime-'));
    t.after(() => rmSync(cwd, {recursive:true, force:true}));
    const helper = join(cwd, 'helper.mjs');
    writeFileSync(helper, source);
    return {cwd, helper, server:'fixture', config:{}, tool:'counter'};
}

for (const [stage, source] of [['before ready', ''], ['after ready', ready]]) {
    test('an exited helper cancels a pending MCP resource read ' + stage, {timeout:8000}, async t => {
        const options = helperOptions(t, source);
        let readSignal, closed, reviews = 0;
        const native = {tool:{_meta:{ui:{resourceUri:uri}}}, resource(_method, _params, signal) {
            readSignal = signal;
            // A transport that never settles its request must not hold the host open.
            return new Promise(() => {});
        }};
        await assert.rejects(openRenderer({...options, native, confirmOpen:() => {reviews++;},
            onChild:promise => {closed = promise;}}), /renderer exited/i);
        await closed;
        assert.equal(readSignal.aborted, true);
        assert.equal(reviews, 0);
    });
}

test('the host reports the helper’s startup failure while the resource read is pending', {timeout:8000}, async t => {
    const text = 'The MCP Apps renderer could not listen on 127.0.0.1 (EPERM).';
    const options = helperOptions(t, 'console.log(' + JSON.stringify(JSON.stringify({type:'fatal', text})) + ');');
    const native = {tool:{_meta:{ui:{resourceUri:uri}}}, resource:() => new Promise(() => {})};
    let closed;
    await assert.rejects(openRenderer({...options, native, onChild:p => {closed = p;}}), {message:text});
    await closed;
});

test('closing a view while its opening review is pending cancels the review and prevents opening', {timeout:8000}, async t => {
    const options = helperOptions(t, ready + 'setInterval(() => {}, 60000);');
    const parent = new AbortController(), reviewed = Promise.withResolvers(), decision = Promise.withResolvers();
    const routes = [];
    t.mock.method(globalThis, 'fetch', async url => {
        routes.push(new URL(url).pathname);
        return Response.json({ok:true, csp:{}});
    });
    const native = {tool:{_meta:{ui:{resourceUri:uri}}}, resource:async () => ({contents:[{uri}]})};
    let closed;
    const opening = openRenderer({...options, native, signal:parent.signal, onChild:p => {closed = p;},
        confirmOpen(_csp, _review, signal) { reviewed.resolve(signal); return decision.promise; }});
    try {
        const reviewSignal = await reviewed.promise;
        parent.abort(new Error('view replaced'));
        await assert.rejects(opening, /view replaced/);
        assert.ok(reviewSignal.aborted);
        decision.resolve(true);
        await closed;
        assert.deepEqual(routes, ['/pi/review']);
    } finally { parent.abort(); decision.resolve(false); }
});

// Opening the first view starts Chrome, which a cold machine can take longer
// to do than a routine request is given.
function openingNative() {
    return {tool:{_meta:{ui:{resourceUri:uri}}}, current:() => true, hasResources:false,
        resource:async () => ({contents:[{uri}]})};
}
function answerAfter(ms, signal) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(Response.json({ok:true, csp:{}})), ms);
        signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, {once:true});
    });
}

test('an open that outlasts a routine request still opens within the startup limit', {timeout:8000}, async t => {
    const options = helperOptions(t, ready + 'setInterval(() => {}, 60000);');
    // Every request's own limit runs out after 20 ms; opening answers after 200 ms.
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', () => timeout(20));
    t.mock.method(globalThis, 'fetch', async (url, {signal}) =>
        new URL(url).pathname === '/open' ? answerAfter(200, signal) : Response.json({ok:true, csp:{}}));
    let closed;
    const view = await openRenderer({...options, native:openingNative(), onChild:p => {closed = p;}, confirmOpen:() => true});
    try {
        assert.ok(view);
    } finally {
        view?.close();
        await closed;
    }
});

test('the startup limit still ends an open that never answers', {timeout:8000}, async t => {
    const options = helperOptions(t, ready + 'setInterval(() => {}, 60000);');
    t.mock.timers.enable({apis:['setTimeout']});
    const opening = Promise.withResolvers();
    t.mock.method(globalThis, 'fetch', async (url, {signal}) => {
        if (new URL(url).pathname !== '/open') return Response.json({ok:true, csp:{}});
        opening.resolve();
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
    });
    let closed;
    const view = openRenderer({...options, native:openingNative(), onChild:p => {closed = p;}, confirmOpen:() => true});
    await opening.promise;
    t.mock.timers.tick(30000);
    await assert.rejects(view, /startup timed out/);
    await closed;
});

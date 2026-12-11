import assert from 'node:assert/strict';
import test from 'node:test';
import { captureAppSnapshot } from '../app-snapshot.mjs';
import { snapshotDocuments } from '../serve-view.mjs';
import { SnapshotQueue } from '../snapshot-queue.mjs';
import { setImmediate as tick } from 'node:timers/promises';
import { piContentSecurityPolicy } from '../../pi/policy.mjs';

test('the offline snapshot has only the original documents and a read-only result replay', () => {
    const app = {tool:{name:'budget'}, args:{}, result:{structuredContent:{total:100}}, csp:{},
        html:'<!doctype html><title>Budget</title>', capabilities:{serverTools:{}}};
    const {documents} = snapshotDocuments(app, 'budget');
    assert.deepEqual([...documents.keys()], [
        'GET https://host.invalid/app','GET https://host.invalid/host.js',
        'GET https://proxy.invalid/proxy','GET https://app.invalid/view','POST https://host.invalid/session',
    ]);
    const guest = documents.get('GET https://app.invalid/view');
    assert.equal(guest.body, app.html);
    assert.equal(guest.headers['content-security-policy'],
        piContentSecurityPolicy(app.csp) + '; frame-ancestors https://proxy.invalid https://host.invalid');
    assert.match(documents.get('GET https://proxy.invalid/proxy').body, /allow-scripts allow-same-origin/);
    const saved = JSON.parse(documents.get('POST https://host.invalid/session').body);
    assert.deepEqual(saved.capabilities, {});
    for (const field of ['html','tool','args','result','csp']) assert.deepEqual(saved[field], app[field]);
});

test('a cancelled worker holds its slot until exit and shutdown discards pending work', async () => {
    const queue = new SnapshotQueue();
    const started = [];
    function submit(id) {
        return queue.enqueue(id, signal => new Promise(resolve => started.push({id,signal,resolve})));
    }
    for (let id=0; id<10; id++) assert.equal(submit(id),true);
    assert.equal(submit(10),false);
    assert.equal(submit(1),true);
    assert.deepEqual(started.map(job=>job.id),[0,1]);
    queue.cancel(0);
    assert.equal(started[0].signal.aborted,true);
    queue.cancel(2);
    assert.equal(submit(10),true);
    assert.equal(started.length,2);
    started[0].resolve();
    await tick();
    assert.deepEqual(started.map(job=>job.id),[0,1,3]);
    queue.close();
    assert.equal(submit(11),false);
    assert.ok(started.every(job=>job.signal.aborted));
    for (const job of started) job.resolve();
    await tick();
    assert.equal(started.length,3);
});

test('a renderer failure releases its slot for the next preview', async t => {
    const queue = new SnapshotQueue();
    const logged = t.mock.method(console,'error',()=>{});
    const blocked = Promise.withResolvers();
    const failing = Promise.withResolvers();
    const next = Promise.withResolvers();
    queue.enqueue('first',()=>blocked.promise);
    queue.enqueue('second',()=>failing.promise);
    queue.enqueue('third',next.resolve);
    failing.reject(Error('renderer unavailable'));
    await next.promise;
    assert.equal(logged.mock.callCount(),1);
    blocked.resolve();
    queue.close();
});


test('offline previews distinguish unused origins, missing dependencies and a blank view', async () => {
    const origin = 'https://preview-fixture.invalid';
    // These cases are about what a capture finds, not how fast it is. A fresh CI machine starts
    // Chrome slowly the first time, and the test files run alongside (a Swift build, more
    // browsers) can hold it past any of the broker's limits.
    const capture = (body, script = '') => captureAppSnapshot({
        tool:{name:'budget'}, args:{}, result:{content:[]}, csp:{connectDomains:[origin]},
        html:`<!doctype html><body>${body}<script>
        const send = msg => parent.postMessage({jsonrpc:'2.0',...msg},'*');
        onmessage = ({source,data}) => {
            if (source !== parent || data.jsonrpc !== '2.0') return;
            if (data.id === 1 && data.result) send({method:'ui/notifications/initialized'});
            if (data.method === 'ui/resource-teardown') send({id:data.id,result:{}});
        };
        ${script}
        send({id:1,method:'ui/initialize',params:{
            appInfo:{name:'Preview',version:'1'},appCapabilities:{},protocolVersion:'2026-01-26'}});
        </script>`,
    }, 'budget', undefined, {launchMs:30000, deadlineMs:30000, screenshotMs:10000});
    assert.equal((await capture('<h1>Allocated budget</h1>'))?.mimeType,'image/png');
    assert.equal(await capture('<h1>Loading chart</h1>',`fetch('${origin}/data').catch(()=>{});`),undefined);
    assert.equal(await capture(''),undefined);
});

// The Mac side against servers that speak one revision only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {connectServer, discoverApps, openApp} from '../app-session.mjs';
import {serveHttp} from './revision-server.mjs';

const stdio = (...args) => ({command:process.execPath, args:[fileURLToPath(new URL('revision-server.mjs', import.meta.url)), ...args]});
const text = result => result.content[0].text;

for (const [name, revision, start] of [
    ['a 2025 server over HTTP', '2025-11-25', () => serveHttp('2025-11-25')],
    ['a 2026-07-28 server over HTTP', '2026-07-28', () => serveHttp('2026-07-28')],
    ['a 2025 server over stdio', '2025-11-25', () => stdio('2025-11-25')],
    ['a 2025 server that ends on an unknown request', '2025-11-25', () => stdio('2025-11-25', 'exit')],
    ['a 2026-07-28 server over stdio', '2026-07-28', () => stdio('2026-07-28')]
]) {
    test('finds and opens the app of ' + name, {timeout:30_000}, async t => {
        const {close, methods, ...config} = await start();
        if (close) t.after(close);
        assert.deepEqual((await discoverApps(config)).map(app => app.name), ['show']);
        const app = await openApp({...config, view_origin:'https://view.example'}, 'show', {a:1});
        assert.equal(app.html, '<p>' + revision + '</p>');
        assert.equal(text(app.result), 'show {"a":1}');
        assert.deepEqual(app.result._meta, {private:true});
        assert.equal(app.result.resultType, undefined);
        // The app's own requests: a page at a time, and its call of an app-only tool.
        assert.equal((await app.list('tools/list', {})).nextCursor, '2');
        assert.deepEqual((await app.list('tools/list', {cursor:'2'})).tools.map(tool => tool.name), ['add']);
        assert.equal((await app.list('resources/list')).resources.length, 1);
        assert.equal(text(await (await app.prepare('tools/call', {name:'add', arguments:{b:2}}))()), 'add {"b":2}');
        assert.match((await (await app.prepare('resources/read', {uri:'ui://revisions/app'}))()).contents[0].text, new RegExp(revision));
        assert.deepEqual(app.capabilities.serverTools, {listChanged:true});
        if (methods) assert.ok(methods.includes(revision === '2025-11-25' ? 'initialize' : 'server/discover'));
        else { // over HTTP this server has no stream for a change of its own
            for (let i = 0; i < 100 && app.revisions.tools < 2; i++) await new Promise(done => setTimeout(done, 20));
            assert.equal(app.revisions.tools, 2);
        }
        await app.close();
    });
}

test('closing ends the session of a 2025 server, not the one named as it refused server/discover', async t => {
    const server = await serveHttp('2025-11-25');
    t.after(server.close);
    const app = await openApp({url:server.url, view_origin:'https://view.example'}, 'show', {});
    await app.close();
    assert.deepEqual(server.methods.slice(0, 2), ['server/discover', 'initialize']);
    assert.equal(server.methods.at(-1), 'DELETE session-2');
});

test('a phone gets no direct view from a server that speaks only 2026-07-28', async t => {
    for (const [revision, direct] of [['2025-11-25', true], ['2026-07-28', false]]) {
        const server = await serveHttp(revision, false);
        t.after(server.close);
        const upstream = await connectServer({url:server.url, directCapture:true, view_origin:'https://view.example'});
        t.after(() => upstream.close());
        const outcome = await upstream.invoke('show', {}, {directEligible:true});
        assert.equal(Boolean(outcome.html), direct);
        assert.equal(text(outcome.result), 'show {}');
        assert.equal(server.methods.includes('resources/read'), direct);
    }
});

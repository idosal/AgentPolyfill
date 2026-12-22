import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { getCapabilities, setCapabilities, stripTerminalSequences } from '@earendil-works/pi-tui';
import { createViewer } from '../index.ts';
import { nativeBridge } from '../native.mjs';
import { openRenderer as openNative, originalMcpResult } from '../renderer.mjs';
import { fixtureRenderer as openRenderer } from './renderer-fixture.mjs';

test('renders the original structured result without replay and enforces nested consent', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-test-'));
    t.after(() => rm(cwd, {recursive:true, force:true}));
    const log = join(cwd, 'methods');
    let text = '', approved = false, nested = 0, button;
    const viewer = await openRenderer({
        server:'fixture', tool:'example', input:{}, result:{content:[],structuredContent:{label:'ORIGINAL'}},
        config:{command:process.execPath,args:[fileURLToPath(new URL('app-server.mjs', import.meta.url)), log]},
        cols:80, rows:24, cwd, confirmOpen: () => true,
        onFrame(frame) {
            const rows = frame.map(row => row.map(cell => cell[0]).join(''));
            text = rows.join(' ');
            const y = rows.findIndex(row => row.includes('Refresh'));
            if (y >= 0) button = {x: rows[y].indexOf('Refresh') + 2.5, y: y + 0.5};
        },
        allowTool(name, args) { assert.equal(name, 'example'); assert.deepEqual(args, {}); return approved; },
        onTool() { nested++; return {content:[],structuredContent:{label:'UPDATED'}}; }
    });
    t.after(async () => { viewer.close(); await viewer.closed; });
    async function see(label) {
        for (let i=0; i<100 && !text.includes(label); i++) await sleep(75);
        assert.ok(text.includes(label), text);
    }
    await see('ORIGINAL');
    const key = key => viewer.input({kind:'key', key});
    await key('tab');
    await key('return');
    await see('DECLINED');
    assert.equal(nested, 0);
    approved = true;
    assert.ok(button, 'Refresh button is visible');
    // A quick click can enqueue release before the press request has completed.
    await Promise.all(['down', 'up'].map(type => viewer.input({kind:'pointer', type, button:'left', fine:button})));
    await see('UPDATED');
    assert.equal(nested, 1);
    assert.ok(!(await readFile(log, 'utf8')).includes('tools/call'));
});

test('Kitty uses full detail at rest and restores it after sustained navigation', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-image-'));
    t.after(() => rm(cwd, {recursive:true, force:true}));
    const widths = [];
    const viewer = await openRenderer({
        server:'fixture', tool:'example', input:{}, result:{content:[],structuredContent:{label:'IMAGE'}},
        config:{command:process.execPath,args:[fileURLToPath(new URL('app-server.mjs', import.meta.url)), join(cwd, 'methods')]},
        cols:50, rows:12, cwd, kittyGraphics:true, confirmOpen: () => true, onFrame() {},
        onImage(data) {
            const header = Buffer.from(data.slice(0, 32), 'base64');
            assert.equal(header.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
            widths.push(header.readUInt32BE(16));
        }
    });
    try {
        async function waitForWidth(pixels) {
            for (let i = 0; i < 80 && widths.at(-1) !== pixels; i++) await sleep(75);
            assert.equal(widths.at(-1), pixels, 'observed widths ' + widths.join(','));
        }
        await waitForWidth(800); // 50 columns, 8 CSS pixels each, at 2x.
        for (let i = 0; i < 35 && widths.at(-1) !== 400; i++) {
            await viewer.input({kind:'key', key:'left'});
            await sleep(80);
        }
        assert.equal(widths.at(-1), 400);
        await waitForWidth(800);
    } finally {
        viewer.close();
        await viewer.closed;
    }
});

test('forwards the MCP result Pi wrapped, including its original structured content', () => {
    const original = { content: [{ type: 'text', text: 'raw' }], structuredContent: { time: '12:30' }, isError: false };
    assert.deepEqual(originalMcpResult({ content: [{ type: 'text', text: 'preview' }], structuredContent: { ...original, _meta: { private: true } } }), original);
    assert.deepEqual(originalMcpResult(original), original);
});


test('reviews the filtered policy before any frame and opens only the reviewed resource', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-review-'));
    t.after(() => rm(cwd, {recursive:true, force:true}));
    for (const accept of [false, true]) {
        const log = join(cwd, String(accept));
        let reviews = 0, frames = 0;
        const drawn = Promise.withResolvers();
        const viewer = await openRenderer({
            server:'fixture', tool:'example', input:{}, result:{content:[],structuredContent:{label:'REVIEWED'}},
            config:{command:process.execPath,args:[fileURLToPath(new URL('app-server.mjs', import.meta.url)), log, 'review']},
            cwd, cols:50, rows:12,
            async confirmOpen(csp) {
                assert.deepEqual(csp, {connectDomains:['https://review.example']});
                assert.equal(frames, 0);
                reviews++;
                return accept;
            },
            onFrame(frame) {
                frames++;
                if (frame.flat().map(cell => cell[0]).join('').includes('REVIEWED')) drawn.resolve(true);
            }
        });
        assert.equal(reviews, 1);
        if (accept) {
            try {
                assert.equal(await Promise.race([drawn.promise, sleep(5000, false, {ref:false})]), true);
            } finally { viewer.close(); await viewer.closed; }
        } else {
            assert.equal(viewer, undefined);
            assert.equal(frames, 0);
        }
        const methods = (await readFile(log, 'utf8')).split('\n');
        assert.equal(methods.filter(m => m === 'resources/read').length, 1);
        assert.ok(!methods.includes('tools/call'));
    }
});

test('a large Unicode app and result reach the view exactly as the server sent them', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-unicode-'));
    t.after(() => rm(cwd, {recursive:true, force:true}));
    // Longer than one HTTP chunk, so characters fall across chunk boundaries.
    const text = '漢字🙂'.repeat(40000), uri = 'ui://fixture/view', drawn = Promise.withResolvers();
    const html = `<!-- ${text} --><output>Opening</output><script>
        const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*');
        addEventListener('message', ({data:m}) => {
            if (m.id === 1 && m.result) send({method:'ui/notifications/initialized'});
            if (m.method === 'ui/notifications/tool-result') document.querySelector('output').textContent =
                m.params.structuredContent.text === '\\u6f22\\u5b57\\u{1f642}'.repeat(40000) ? 'TEXT INTACT' : 'TEXT CHANGED';
        });
        send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{}}});
    </script>`;
    let hash;
    const viewer = await openNative({
        server:'fixture', tool:'view', input:{}, result:{content:[], structuredContent:{text}}, config:{command:'stdio'}, cwd, cols:50, rows:12,
        native:{tool:{name:'view',_meta:{ui:{resourceUri:uri}}}, current:() => true,
            async resource() { return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:html}]}; }},
        confirmOpen(csp, review) { hash = review.hash; return true; },
        onFrame(frame) {
            const shown = /TEXT (INTACT|CHANGED)/.exec(frame.flat().map(cell => cell[0]).join(''));
            if (shown) drawn.resolve(shown[0]);
        }
    });
    try {
        assert.equal(await Promise.race([drawn.promise, sleep(9000, 'no frame', {ref:false})]), 'TEXT INTACT');
        assert.equal(hash, createHash('sha256').update(html).digest('hex'));
    } finally { viewer.close(); await viewer.closed; }
});

test('a tool the user runs from the view can ask for approval, and nothing asks while the picker is open', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-inspect-'));
    const capabilities = getCapabilities();
    setCapabilities({...capabilities, images:null});
    t.after(() => { setCapabilities(capabilities); return rm(cwd, {recursive:true, force:true}); });
    const uri = 'ui://fixture/view', calls = [], prompts = [], notices = [];
    // The view asks for the server tool twice: when the picker lists its tools, and when the user runs one.
    const html = `<output>Starting</output><script>
        const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*'), output = document.querySelector('output');
        let picked;
        const record = id => send({id, method:'tools/call', params:{name:'record',arguments:{from:id}}});
        addEventListener('message', ({data:m}) => {
            if (m.id === 'init' && m.result) { send({method:'ui/notifications/initialized'}); output.textContent = 'VIEW READY'; }
            if (m.method === 'tools/list') { send({id:m.id, result:{tools:[{name:'save',inputSchema:{type:'object'}}]}}); record('listing'); }
            if (m.method === 'tools/call') { picked = m.id; record('running'); }
            if (m.id === 'listing') output.textContent = m.error ? 'LISTING DECLINED' : 'LISTING RAN';
            if (m.id === 'running') send({id:picked, result:{content:[{type:'text',text:m.error ? 'NOT SAVED' : 'SAVED'}]}});
        });
        send({id:'init',method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{tools:{}}}});
    </script>`;
    const client = {connectionState:'connected', serverCapabilities:{resources:{},tools:{}}, onClose:() => () => {},
        async readResource() { return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:html}]}; },
        async callTool(name, args) { calls.push([name, args]); return {content:[]}; }};
    const config = {command:'fixture'}, owner = {client, entry:{name:'fixture', scope:'global', config}};
    const bridge = Object.create(nativeBridge);
    bridge.catalog(client, [{name:'view',_meta:{ui:{resourceUri:uri}}}, {name:'record',_meta:{ui:{visibility:['app']}}}]);
    let component, picks = 0;
    const screen = () => stripTerminalSequences(component.render(80).join(''));
    async function until(done, message) {
        for (let i = 0; i < 120 && !done(); i++) await sleep(75);
        assert.ok(done(), message + '\n' + screen());
    }
    const ui = {theme:{appearance:'dark'}, notify:text => notices.push(text),
        async confirm(title) {
            prompts.push(title);
            if (title === 'Call this MCP tool?') component.handleInput('\x07');
            return true;
        },
        async select(_title, names) {
            picks++;
            await until(() => screen().includes('LISTING'), 'The first request was not answered.');
            return names[0];
        },
        async input() { return '{}'; },
        custom: open => new Promise(done => {
            component = open({terminal:{columns:80,rows:24}, mode:'inline', requestRender() {}}, {}, {}, done);
        })};
    const ctx = {mode:'tui', cwd, ui, isProjectTrusted:() => true, sessionManager:{getSessionId:() => 'session'}};
    const viewer = createViewer({on:() => () => {}, events:{on:() => () => {}}, getAllTools:() => [], appendEntry() {}},
        bridge, () => ({config, source:'fixture'}));
    viewer.start(ctx);
    await bridge.call(owner, client, 'view', {}, {});
    calls.length = prompts.length = 0;
    const closed = viewer.open(ctx);
    try {
        await until(() => component && screen().includes('VIEW READY'), 'The view did not open.');
        component.handleInput('\x07');
        await until(() => notices.length, 'The view tool did not finish.');
        assert.match(screen(), /LISTING DECLINED/);
        assert.match(notices[0], /"SAVED"/);
        assert.deepEqual(prompts, ['Inspect MCP App?', 'Open MCP App?', 'Call this MCP tool?']);
        assert.deepEqual(calls, [['record', {from:'running'}]]);
        assert.equal(picks, 1);
    } finally { component?.handleInput('\x1b'); await closed; viewer.stop(); }
});

test('Chromium applies the restrictive default header to a resource without CSP metadata', async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-header-'));
    t.after(() => rm(cwd, {recursive:true, force:true}));
    const reported = Promise.withResolvers();
    const viewer = await openRenderer({
        server:'fixture', tool:'example', input:{}, result:{content:[],structuredContent:{label:'HEADER'}},
        config:{command:process.execPath,args:[fileURLToPath(new URL('app-server.mjs', import.meta.url)), join(cwd,'methods'), 'check-header']},
        cwd, cols:60, rows:16, confirmOpen: () => true,
        onFrame(frame) {
            if (frame.flat().map(cell => cell[0]).join('').includes('STRICT HEADER')) reported.resolve(true);
        }
    });
    try {
        assert.equal(await Promise.race([reported.promise, sleep(5000, false, {ref:false})]), true);
    } finally { viewer.close(); await viewer.closed; }
});

for (const [fixture, expected, policy] of [
    ['blob-frame', 'LOCAL FRAME', {frameDomains:['blob:']}],
    ['default-frame', 'FRAME BLOCKED', {}],
]) {
    test('Chromium enforces the reviewed frame policy for ' + fixture, async t => {
        const cwd = await mkdtemp(join(tmpdir(), 'pi-apps-embedded-'));
        t.after(() => rm(cwd, {recursive:true, force:true}));
        const displayed = Promise.withResolvers();
        const args = [fileURLToPath(new URL('app-server.mjs', import.meta.url)), join(cwd, 'methods'), fixture];
        const viewer = await openRenderer({
            server:'fixture', tool:'example', input:{}, result:{content:[],structuredContent:{label:'APP'}},
            config:{command:process.execPath, args}, cwd, cols:60, rows:20,
            confirmOpen(csp) { assert.deepEqual(csp, policy); return true; },
            onFrame(frame) {
                if (frame.some(row => row.map(cell => cell[0]).join('').includes(expected))) displayed.resolve(true);
            }
        });
        try {
            assert.equal(await Promise.race([displayed.promise, sleep(5000, false, {ref:false})]), true);
        } finally { viewer.close(); await viewer.closed; }
    });
}

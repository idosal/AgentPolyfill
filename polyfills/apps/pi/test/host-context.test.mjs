// What the view is told about its host: only what the host does, and only modes the view handles.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '../../claude-code/mod/helper/node_modules/playwright-core/index.mjs';
import { openRenderer } from '../renderer.mjs';

const uri = 'ui://fixture/view';
const page = appCapabilities => `<output>STARTING</output><script>
    const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*'), output = document.querySelector('output');
    let modes, caps, now, width;
    const show = () => { output.textContent = 'MODES ' + modes + ' CONTEXT ' + caps + ' NOW ' + now + ' WIDTH ' + width + ' END'; };
    const read = context => { now = context.displayMode ?? now; width = context.containerDimensions?.width ?? width; };
    addEventListener('message', ({data:m}) => {
        if (m.id === 1 && m.result) {
            modes = m.result.hostContext.availableDisplayModes.join('+');
            caps = m.result.hostCapabilities.updateModelContext ? 'yes' : 'no';
            read(m.result.hostContext);
            send({method:'ui/notifications/initialized'});
            show();
        }
        if (m.method === 'ui/notifications/host-context-changed') { read(m.params); show(); }
    });
    send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:${JSON.stringify(appCapabilities)}}});
</script>`;

async function open(t, appCapabilities, options = {}, csp = undefined) {
    let text = '', reviewed;
    const viewer = await openRenderer({
        server:'fixture', tool:'view', input:{}, result:{content:[]}, config:{url:'https://fixture.example'}, cwd:tmpdir(), cols:60, rows:12,
        native:{tool:{name:'view',_meta:{ui:{resourceUri:uri}}}, current:() => true,
            async resource() { return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:page(appCapabilities), ...(csp && {_meta:{ui:{csp}}})}]}; }},
        confirmOpen(csp) { reviewed = csp; return true; }, onRequest() { throw Error('Unexpected request.'); },
        onFrame(frame) { text = frame.map(row => row.map(cell => cell[0]).join('')).join(' ').replace(/\s+/g, ' '); }, ...options
    });
    t.after(async () => { viewer.close(); await viewer.closed; });
    return {viewer, reviewed, async see(pattern) {
        for (let i = 0; i < 120 && !pattern.test(text); i++) await sleep(75);
        assert.match(text, pattern);
    }};
}

test('a view hears of every mode and of model context where the host has them', async t => {
    const {see} = await open(t, {}, {modes:true});
    await see(/MODES inline\+fullscreen\+pip CONTEXT yes NOW inline/);
});

test('a host without a floating window or model context does not offer them', async t => {
    const {see} = await open(t, {}, {modes:['fullscreen'], modelContext:false});
    await see(/MODES inline\+fullscreen CONTEXT no NOW inline/);
});

test('a view is only put in a mode it handles, and still gets the new size', async t => {
    const fixed = await open(t, {availableDisplayModes:['inline']}, {modes:['fullscreen']});
    await fixed.see(/NOW inline WIDTH 480 END/);
    await fixed.viewer.resize(80, 20, 'fullscreen');
    await fixed.see(/NOW inline WIDTH 640 END/);
    const free = await open(t, {}, {modes:['fullscreen']});
    await free.see(/NOW inline WIDTH 480 END/);
    await free.viewer.resize(80, 20, 'fullscreen');
    await free.see(/NOW fullscreen WIDTH 640 END/);
});

test('an address of this machine or its network is dropped however it is written', async t => {
    const kept = ['https://api.example', 'https://[2606:4700::1111]'];
    const {reviewed} = await open(t, {}, {}, {connectDomains:[...kept, 'http://127.0.0.1:8080', 'http://[::1]:8080',
        'http://[::ffff:7f00:1]:8080', 'http://[::ffff:a00:1]', 'http://[0:0:0:0:0:ffff:c0a8:101]', 'http://[0:0:0:0:0:0:0:1]']});
    assert.deepEqual(reviewed, {connectDomains:kept});
});

// Claude Code's host page has no sandbox proxy in between, so the page itself takes both forms.
test('a message is taken as one content block, as the stable revision writes it, or as a list', async t => {
    const executablePath = process.env.MCP_APPS_CLI_CHROME;
    const browser = await chromium.launch(executablePath ? {executablePath} : {channel:'chrome'});
    t.after(() => browser.close());
    const tab = await browser.newPage(), asked = [], view = 'https://view.example/', text = {type:'text', text:'hello'};
    const script = await readFile(new URL('../../claude-code/mod/helper/host/host.js', import.meta.url), 'utf8');
    const answered = Promise.withResolvers();
    await tab.exposeFunction('answered', answered.resolve);
    await tab.exposeFunction('__cliHost', (kind, params) => { if (kind === 'ui/message') asked.push(params); return {}; });
    await tab.route('https://host.example/', route => route.fulfill({contentType:'text/html', body:'<!doctype html><body></body>'}));
    await tab.route(view, route => route.fulfill({contentType:'text/html', body:`<script>
        const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*'), answers = [];
        addEventListener('message', ({data:m}) => {
            if (m.id === 1) {
                send({method:'ui/notifications/initialized'});
                [${JSON.stringify(text)}, [${JSON.stringify(text)}]].forEach((content, i) => send({id:i + 2, method:'ui/message', params:{role:'user', content}}));
            }
            if (m.id > 1 && answers.push(m.error?.message ?? 'taken') === 2) window.answered(answers);
        });
        send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{}}});
    </script>`}));
    await tab.goto('https://host.example/');
    await tab.addScriptTag({content:script});
    await tab.evaluate(src => window.__openView({src, sandbox:'allow-scripts allow-same-origin', toolName:'view', toolInput:{}, toolResult:{content:[]},
        width:400, maxHeight:300, fit:false, theme:'dark', styles:{}, locale:'en', timeZone:'UTC', userAgent:'test', pi:false,
        serverTools:true, csp:{}, clipboard:false, border:false}), view);
    assert.deepEqual(await Promise.race([answered.promise, sleep(9000, 'no answer', {ref:false})]), ['taken', 'taken']);
    assert.deepEqual(asked, [{role:'user', content:[text]}, {role:'user', content:[text]}]);
});

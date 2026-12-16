import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openRenderer } from '../renderer.mjs';

test('the Pi renderer and entry are included in the package', () => {
    const files = JSON.parse(readFileSync(new URL('../bundle-manifest.json', import.meta.url), 'utf8')).files;
    for (const file of ['bundled.js', 'renderer/helper.mjs', 'renderer/host/host.js']) assert.ok(files.some(entry => entry.to === file));
});

test('the portable driver stays compact and can initialize offline in a fresh process', () => {
    const driver = new URL('../bundle/renderer/playwright/', import.meta.url);
    const bytes = ['coreBundle.js', 'utilsBundle.js'].reduce((n, name) =>
        n + statSync(new URL('lib/' + name, driver)).size, 0);
    assert.ok(bytes <= 4.25 * 1024 * 1024, 'Playwright driver size: ' + bytes);
    const code = 'const {chromium} = await import(' + JSON.stringify(new URL('index.mjs', driver).href) +
        '); console.log(chromium.name()); if (!chromium.executablePath()) process.exitCode = 1';
    assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding:'utf8'}).trim(), 'chromium');
});

test('the relocated helper and its Playwright driver render a reviewed frame with local Chrome', async t => {
    const root = mkdtempSync(join(tmpdir(), 'apps-pi-renderer-'));
    t.after(() => rmSync(root,{recursive:true,force:true}));
    const renderer = join(root, 'vendor/apps/renderer');
    mkdirSync(renderer, {recursive:true});
    cpSync(new URL('../bundle/renderer', import.meta.url), renderer, {recursive:true});
    const uri = 'ui://fixture/view', frames = Promise.withResolvers();
    const tool = {name:'view',_meta:{ui:{resourceUri:uri}}};
    const actual = [];
    const viewer = await openRenderer({
        helper:join(renderer,'helper.mjs'), cwd:root, server:'fixture', config:{command:'stdio'}, tool:'view',
        cols:70, rows:12, input:{}, result:{content:[], structuredContent:{label:'BUNDLED CHROME'}}, confirmOpen() { actual.push('review'); return true; },
        native:{tool, current:() => true, async resource(method, {uri:requested}) {
            assert.deepEqual([method,requested], ['resources/read',uri]);
            return {contents:[{uri, mimeType:'text/html;profile=mcp-app', text:`<output>Opening</output><script>
                const send = m => parent.postMessage({jsonrpc:'2.0', ...m}, '*');
                addEventListener('message', ({data:m}) => {
                    if (m.id === 1 && m.result) send({method:'ui/notifications/initialized'});
                    if (m.method === 'ui/notifications/tool-result') document.querySelector('output').textContent = m.params.structuredContent.label;
                });
                send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{}}});
            </script>`}]};
        }},
        onFrame(frame) {
            if (frame.flat().map(cell => cell[0]).join('').includes('BUNDLED CHROME')) frames.resolve(true);
        },
    });
    try {
        assert.deepEqual(actual, ['review']);
        assert.equal(await Promise.race([frames.promise, sleep(9000, false, {ref:false})]), true);
    } finally { viewer.close(); await viewer.closed; }
});

test('the copy reports the full helper’s setup message when Chromium is unavailable', async t => {
    const root = mkdtempSync(join(tmpdir(),'apps-pi-no-browser-'));
    t.after(() => rmSync(root, {recursive:true,force:true}));
    const absent = join(root,'missing-chromium');
    for (const [name, value] of Object.entries({HOME:root, USERPROFILE:root, LOCALAPPDATA:root, XDG_CACHE_HOME:root,
        MCP_APPS_CLI_CHROME:absent})) {
        const old = process.env[name];
        process.env[name] = value;
        t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
    }
    const uri = 'ui://fixture/view';
    await assert.rejects(openRenderer({
        helper:fileURLToPath(new URL('../bundle/renderer/helper.mjs',import.meta.url)),
        cwd:root, server:'fixture', config:{command:'stdio'}, tool:'view', cols:50, rows:12,
        input:{}, result:{content:[]}, confirmOpen:() => true, onFrame() {},
        native:{tool:{name:'view',_meta:{ui:{resourceUri:uri}}}, current:() => true,
            async resource() { return {contents:[{uri,mimeType:'text/html;profile=mcp-app',text:'<p>View</p>'}]}; }},
    }), {message:'the browser at MCP_APPS_CLI_CHROME (' + absent + ') did not start'});
});

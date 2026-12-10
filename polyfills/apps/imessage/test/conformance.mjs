// Run the independent suite in the original View inside a debug build of the extension.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { RemoteDebugger } from 'appium-remote-debugger';
import { log } from '@appium/logger';

// Web Inspector diagnostics can include the private launch URL.
log.level = 'silent';

const [udid] = process.argv.slice(2);
assert.match(udid || '', /^[a-f0-9-]{36}$/i, 'Pass the booted simulator UDID');
const info = execFileSync('xcrun', ['simctl','spawn',udid,'launchctl','print','system/com.apple.webinspectord'],{encoding:'utf8'});
const socketPath = info.match(/^\s*path = (\S+\/com\.apple\.webinspectord_sim\.socket)$/m)?.[1];
assert.ok(socketPath, 'Web Inspector socket was unavailable');
const remote = new RemoteDebugger({bundleId:'org.agentpolyfill.MCPApps.MessagesExtension',
    isSafari:false, socketPath, pageReadyTimeout:4000});
try {
    await remote.connect(5000);
    let page;
    const discoveryDeadline = Date.now() + 15000;
    do {
        const pages = await remote.selectApp(null,3,true);
        page = pages.find(p=>{try {return /^\/(?:v\/[A-Za-z0-9_-]{32}\/)?app$/.test(new URL(p.url).pathname);} catch {return false;}});
        if (!page) await delay(400);
    } while (!page && Date.now() < discoveryDeadline);
    assert.ok(page,'Open the conformance app in the iMessage extension first');
    const [pid,number] = page.id.split('.');
    const client = remote.requireRpcClient(true);
    const contexts = new Map();
    client.messageHandler.on('Runtime.executionContextCreated',(_error,c)=>{
        if (c?.type === 'normal') contexts.set(c.frameId,c.id);
    });
    await remote.selectPage(pid,number,true);
    const send = (method,params={})=>client.send(method,{...params,appIdKey:'PID:'+pid,pageIdKey:Number(number)});
    const {frameTree} = await send('Page.getResourceTree');
    const proxy = frameTree.childFrames?.[0], view = proxy?.childFrames?.[0];
    assert.ok(view,'The sandbox and original View must both exist');
    assert.equal(new Set([frameTree,proxy,view].map(t=>new URL(t.frame.url).origin)).size,3);
    await send('Runtime.disable'); await send('Runtime.enable');
    for (let n=0; n<20 && !contexts.has(view.frame.id); n++) await delay(50);
    async function evaluate(frame,expression) {
        const contextId=contexts.get(frame.frame.id);
        assert.ok(contextId);
        return send('Runtime.evaluate',{expression,contextId,returnByValue:true});
    }
    const suite='window.__mcpConformance';
    assert.equal(await evaluate(frameTree, 'Boolean(window.webkit?.messageHandlers?.compose)'), false,
        'The default host must omit the unverified optional native text-send bridge');
    const cases=await evaluate(view,suite+'.listTests().filter(t=>!t.manual).map(t=>t.id)');
    assert.ok(cases.includes('tools/proxy-call'));
    const initialTheme=execFileSync('xcrun',['simctl','ui',udid,'appearance'],{encoding:'utf8'}).trim().match(/(light|dark)/i)?.[1]?.toLowerCase();
    assert.ok(initialTheme);
    cases.push('security/iframe-sandboxed','context/context-changed');
    try {
    const results=[];
    for (const id of cases) {
        await evaluate(view,suite+'.start('+JSON.stringify({id})+');true');
        const deadline=Date.now()+25000;
        let poll;
        do {
            if (id==='tools/proxy-call') {
                await evaluate(frameTree,"document.querySelector('dialog[open] button[value=allow]')?.click();true");
            }
            poll=await evaluate(view,suite+'.poll()');
            if (poll.state==='done') break;
            if (poll.request) {
                let reply;
                if (poll.request.kind==='resetIsolation') reply={ok:false,unsupported:true};
                else if (poll.request.kind==='inspectFrame') {
                    const parent=await evaluate(frameTree,"document.querySelector('iframe').sandbox.value");
                    const child=await evaluate(proxy,"document.querySelector('iframe').sandbox.value");
                    assert.match(parent,/allow-scripts/); assert.match(child,/allow-scripts/);
                    reply={ok:true,value:{sandboxed:2}};
                } else if (poll.request.kind==='toggleTheme') {
                    assert.ok(['dark','light'].includes(poll.request.to));
                    execFileSync('xcrun',['simctl','ui',udid,'appearance',poll.request.to]);
                    reply={ok:true};
                } else throw Error('Unexpected suite action');
                await evaluate(view,suite+'.resolve('+JSON.stringify(reply)+');true');
            }
            await delay(120);
        } while(Date.now()<deadline);
        const result=poll.results?.[0] ?? {id,status:'TIMEOUT'};
        results.push(result);
        console.log(result.status,id,result.message??'');
    }
    assert.deepEqual(results.filter(r=>r.status!=='PASS').map(r=>r.id),[]);
    } finally {execFileSync('xcrun',['simctl','ui',udid,'appearance',initialTheme]);}
} finally {await remote.disconnect();}

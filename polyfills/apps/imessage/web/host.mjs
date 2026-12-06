import { approvalJSON, escapeApprovalText } from './approval-text.mjs';
import { reviewQueue, changePoll } from './availability.mjs';
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const key = location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const surface = document.querySelector('main'), start = document.querySelector('#start');
let bridge, grant, loaded = false, closed = false, timer;
async function api(path, data = {}) {
    const response = await fetch('.'+path,{method:'POST',credentials:'omit',
        ...(path === '/changes' && {signal:AbortSignal.timeout(10000)}),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(data)});
    if (!response.ok) throw Object.assign(Error('The request expired, was declined, or is unavailable.'), {status:response.status});
    return response.json();
}
const reviews = reviewQueue();
const dialog = document.querySelector('dialog');
let reviewGeneration = 0, delivered = false;
// Native capture is limited to the app viewport. Discard captures spanning a
// host review, even when a person opens and closes it during takeSnapshot.
window.mcpPreviewBounds = () => {
    const frame = surface.querySelector('iframe');
    if (!delivered || closed || dialog.open || document.hidden || !frame) return null;
    const {x,y,width,height} = frame.getBoundingClientRect();
    return [x,y,width,height,innerWidth,reviewGeneration];
};
async function review(title, details) {
    if (closed || document.hidden || dialog.open || details.length > 16000) return false;
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('pre').textContent = details;
    dialog.returnValue = 'decline';
    const result = new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue === 'allow'),{once:true}));
    reviewGeneration++;
    dialog.showModal();
    return result;
}
function fail(err) { surface.textContent = err.message; }
async function mount(data) {
    if (closed) return;
    const {tool,html,args,result,csp,capabilities,proxy} = data;
    const frame = document.createElement('iframe');
    frame.title = escapeApprovalText(tool.title || tool.name);
    frame.sandbox = 'allow-scripts allow-same-origin';
    if (data.prefersBorder) {
        frame.style.border = '1px solid GrayText';
        frame.style.background = 'Canvas';
    }
    surface.replaceChildren(frame);
    const domains = [...new Set(Object.values(csp).flat())].filter(domain => domain !== 'blob:');
    if (domains.length) {
        const notice = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'External access · ' + escapeApprovalText(data.server);
        notice.append(summary, document.createTextNode(escapeApprovalText(domains.join(', '))));
        surface.prepend(notice);
    }
    const peer = frame.contentWindow, origin = new URL(proxy).origin;
    const receive = event=>{
        if (event.source !== peer) return;
        if (event.origin !== origin) { event.stopImmediatePropagation(); return; }
        const rpc = event.data;
        if (!data.snapshot && rpc?.jsonrpc === '2.0' && typeof rpc.method === 'string' &&
            !rpc.method.startsWith('ui/notifications/sandbox-') && rpc.method !== 'notifications/message')
            void api('/audit',{method:rpc.method}).catch(()=>{});
        if (!closed && event.data?.method === 'ui/notifications/sandbox-proxy-ready') {
            peer.postMessage({jsonrpc:'2.0',method:'ui/notifications/sandbox-resource-ready',
                params:{html,csp,sandbox:frame.sandbox.value}},origin);
        }
    };
    window.addEventListener('message', receive, true);
    removeReceiver = () => window.removeEventListener('message', receive, true);
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const context = ()=>({toolInfo:{tool},theme:dark.matches?'dark':'light',locale:navigator.language,
        timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,platform:'mobile',displayMode:'inline',
        styles:{variables:{
            '--font-sans':'Messages UI, -apple-system, system-ui, sans-serif',
            '--color-background-primary':'light-dark(#ffffff, #000000)',
            '--color-text-primary':'light-dark(#1c1c1e, #f2f2f7)',
            '--color-text-secondary':'light-dark(#545458, #aeaeb2)',
            '--color-text-info':'light-dark(#005bb5, #66b2ff)'
        },css:{fonts:'@font-face {font-family:"Messages UI";src:local("Helvetica Neue");font-style:normal;}'}},
        availableDisplayModes:['inline'],deviceCapabilities:{touch:navigator.maxTouchPoints>0,hover:matchMedia('(hover:hover)').matches},
        containerDimensions:{width:frame.clientWidth,height:frame.clientHeight}});
    const conversation = !data.retained && !data.snapshot && window.webkit?.messageHandlers?.compose;
    bridge = new AppBridge(null,{name:'AgentPolyfill for iMessage',version:'0.1.0'},
        {...capabilities,...(conversation && {message:{text:{}}}),sandbox:{csp},logging:{}},{hostContext:context()});
    function rpc(method,ask=false) { return async(params={})=>{
        if (!loaded || closed) throw Error('View unavailable');
        if (!ask) return api('/rpc',{method,params});
        const decision = await reviews.run(async () => {
            const {ticket} = await api('/rpc',{method,params});
            const allow = await review(escapeApprovalText(data.server)+' · '+method, approvalJSON(params,2));
            return {ticket,allow};
        });
        if (closed) throw Error('View closed.');
        return api('/decision',decision);
    }; }
    if (capabilities.serverTools) {
        bridge.oncalltool = rpc('tools/call',true);
        bridge.setRequestHandler(ListToolsRequestSchema,req=>rpc('tools/list')(req.params));
    }
    if (capabilities.serverResources) {
        bridge.onreadresource = rpc('resources/read',true);
        bridge.onlistresources = rpc('resources/list');
        bridge.onlistresourcetemplates = rpc('resources/templates/list');
    }
    if (conversation) bridge.onmessage = async({role, content})=>{
        if (!loaded || closed || role !== 'user' || !Array.isArray(content) || !content.length || content.some(block=>block.type!=='text'))
            throw Error('This conversation accepts user-role text only.');
        const text = content.map(block=>block.text).join('\n');
        if (!await conversation.postMessage(text)) throw Error('Message sending denied or failed.');
        return {};
    };
    if (capabilities.updateModelContext) bridge.onupdatemodelcontext = async ({content, structuredContent}) => {
        const params = {content, structuredContent};
        const details = JSON.stringify(params);
        if (!loaded || closed || new TextEncoder().encode(details).length > 4096 ||
            content?.some(block => block.type !== 'text') ||
            !await reviews.run(() => review('Share app data with this agent?', approvalJSON(params))) || closed)
            throw Error('Context update declined.');
        return api('/context', {params});
    };
    bridge.onloggingmessage = ({level})=>{if (!data.snapshot) void api('/audit',{method:'notifications/message',level}).catch(()=>{});};
    bridge.onrequestdisplaymode = async()=>({mode:'inline'});
    bridge.onrequestteardown = ()=>{void shutdown();};
    bridge.oninitialized = async()=>{
        if (loaded || closed || !bridge.getAppCapabilities()) return;
        loaded=true;
        await bridge.sendToolInput({arguments:args});
        if (closed) return;
        await bridge.sendToolResult(result);
        delivered = true;
        document.title = escapeApprovalText(tool.title || tool.name);
        if (data.snapshot) {
            // Result notifications have no paint acknowledgement. Give the guest a
            // rendering opportunity before the native receiver captures the WebView.
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
                document.documentElement.dataset.snapshotDelivered = 'true';
            }));
        }
    };
    const refresh = ()=>{if(loaded && !closed) bridge.setHostContext(context());};
    const resize = new ResizeObserver(refresh);
    resize.observe(frame);
    dark.addEventListener('change',refresh);
    disposeContext = () => {
        resize.disconnect();
        dark.removeEventListener('change',refresh);
    };
    await bridge.connect(new PostMessageTransport({postMessage:m=>peer.postMessage(m,origin)},peer));
    if (closed) return;
    frame.src = proxy;
    let prior={tools:0,resources:0};
    const status = document.querySelector('#connection');
    const poll = changePoll(async () => {
        const next=await api('/changes');
        if (loaded && !closed) {
            if (next.tools!==prior.tools) await bridge.sendToolListChanged();
            if (next.resources!==prior.resources) await bridge.sendResourceListChanged();
            prior=next;
        }
    }, {
        status: offline => {status.hidden = !offline;},
        schedule: (next, ms) => {if (!closed) timer=setTimeout(next,ms);},
        stop: message => shutdown(message),
    });
    if (!data.snapshot) timer=setTimeout(poll,5000);
}
let closing, disposeContext, removeReceiver;
function shutdown(message) {
    if (!closing) closing=performTeardown(message);
    return closing;
}
async function performTeardown(message) {
    closed=true; reviews.close(); clearTimeout(timer); disposeContext?.(); if(dialog.open) dialog.close('decline');
    try { if(loaded) await Promise.race([bridge.teardownResource({}),new Promise(r=>setTimeout(r,3000))]); }
    finally {
        try { await bridge?.close(); }
        finally { removeReceiver?.(); document.querySelector('#connection').hidden=true; surface.textContent=message || 'This view has closed.'; }
    }
}
window.closeMCPView=shutdown;
// The native toolbar calls this in the trusted main frame, exclusively on an explicit share.
window.shareMCPView=async()=>{if(!loaded || closed) throw Error('Open the app first'); return (await api('/share')).url;};
addEventListener('pagehide',()=>{void shutdown();});
async function launch() {
    grant=await api('/session');
    if (grant.paired) { await mount(grant); return; }
    const domains=[...new Set(Object.values(grant.csp).flat())];
    start.replaceChildren();
    const title=document.createElement('h1'); title.textContent=escapeApprovalText(grant.tool.title || grant.tool.name);
    const info=document.createElement('p');
    info.textContent=escapeApprovalText('Open the result from '+grant.server+' in its app.'+(domains.length?' External destinations: '+domains.join(', '):'')+' '+(grant.warnings??[]).join(' '));
    const open=document.createElement('button'); open.textContent='Open app';
    open.onclick=()=>{open.disabled=true; mount(grant).catch(fail);};
    const shareInfo=document.createElement('p');
    shareInfo.textContent='Share view puts a preview in your draft. Anyone with its link can open the original tool input and result until the session ends.';
    start.append(title,info,shareInfo,open);
}
launch().catch(fail);

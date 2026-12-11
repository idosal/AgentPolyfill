import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { escapeApprovalText, fullRequestJSON } from '../../imessage/web/approval-text.mjs';
import { reviewQueue } from '../../imessage/web/availability.mjs';

let secret = location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const get = id => document.getElementById(id);
const dialog = get('consent'), reviews = reviewQueue();
const dark = matchMedia('(prefers-color-scheme: dark)');
let bearer, claimed, bridge, loaded = false, closed = false, mode = 'inline', dispose;
const unavailable = 'This app link or request expired, was declined, or is unavailable.';
const trustedText = value => escapeApprovalText(String(value));

async function api(path, data = {}) {
    const response = await fetch(path,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json',...(bearer && {Authorization:'Bearer ' + bearer})},
        body:JSON.stringify(data)});
    if (!response.ok) throw Error(unavailable);
    return response.json();
}

function button(label, click) {
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = label;
    action.onclick = event => { if (event.isTrusted) click(event); };
    return action;
}

function link(label, url) {
    const action = document.createElement('a');
    action.className = 'action';
    action.textContent = label;
    action.href = url;
    action.target = '_blank';
    action.rel = 'noopener noreferrer';
    return action;
}

function confirm(title, detail, label, url) {
    if (closed || document.hidden || dialog.open || detail.length > 24_000) return false;
    get('consent-title').textContent = title;
    get('consent-details').textContent = detail;
    const action = url ? link(label,url) : button(label,() => dialog.close('allow'));
    if (url) action.onclick = event => {
        if (!event.isTrusted) { event.preventDefault(); return; }
        // Keep the actual navigation on this click, including in browser tabs
        // that will block a script-opened window after an asynchronous review.
        dialog.close('allow');
    };
    get('consent-actions').append(action);
    get('decline').onclick = () => dialog.close('decline');
    dialog.returnValue = 'decline';
    return new Promise(resolve => {
        dialog.addEventListener('close',() => {
            action.remove();
            resolve(dialog.returnValue === 'allow');
        },{once:true});
        dialog.showModal();
    });
}

function offer(method, params, title, label) {
    return reviews.run(async () => {
        if (!loaded || closed) throw Error(unavailable);
        const proposed = await api('/offer',{method,params});
        if (!proposed.ticket) return proposed.result;
        const allowed = await confirm(title,fullRequestJSON(params),label);
        if (closed) throw Error(unavailable);
        const decision = await api('/decision',{ticket:proposed.ticket,allow:allowed});
        return decision.result;
    });
}

function showReturn(status) {
    get('status').textContent = status.wake === false
        ? 'Reply saved. The configured notification could not be sent.'
        : 'Reply saved for your agent.';
    const statement = 'Please call get_app_context with result ID ' + claimed.id + '.';
    const actions = get('return-actions');
    actions.replaceChildren();
    if (typeof navigator.share === 'function') actions.append(button('Share result ID',() => {
        void navigator.share({text:statement}).catch(() => {});
    }));
    if (claimed.returnUrl) actions.append(link('Open agent',claimed.returnUrl));
    if (claimed.whatsapp) actions.append(link('Draft WhatsApp reply','https://wa.me/?text=' + encodeURIComponent(statement)));
    get('result-id').textContent = claimed.id;
    get('return').hidden = false;
}

async function mount(data) {
    if (closed) return;
    const {tool,args,result,csp,capabilities} = data;
    const frame = document.createElement('iframe');
    frame.title = trustedText(tool.title ?? tool.name);
    frame.sandbox = 'allow-scripts allow-same-origin';
    frame.referrerPolicy = 'no-referrer';
    if (data.prefersBorder) frame.classList.add('bordered');
    get('view').append(frame);
    get('view').hidden = false;
    get('launch').hidden = true;
    const peer = frame.contentWindow, proxy = new URL(data.proxy);
    let ready = false, delivered = false;
    function receive(event) {
        if (event.source !== peer) return;
        if (event.origin !== proxy.origin) {
            event.stopImmediatePropagation();
            return;
        }
        if (!ready && event.data?.jsonrpc === '2.0' && event.data.method === 'ui/notifications/sandbox-proxy-ready') {
            ready = true;
            peer.postMessage({jsonrpc:'2.0',method:'ui/notifications/sandbox-resource-ready',
                params:{html:data.html,csp,sandbox:frame.sandbox.value}},proxy.origin);
        }
    }
    window.addEventListener('message',receive,true);
    const context = () => ({
        toolInfo:{tool}, theme:dark.matches ? 'dark' : 'light', platform:'mobile',
        locale:navigator.language, timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        displayMode:mode, availableDisplayModes:['inline','fullscreen'],
        deviceCapabilities:{touch:navigator.maxTouchPoints > 0,hover:matchMedia('(hover:hover)').matches},
        containerDimensions:{width:frame.clientWidth,height:frame.clientHeight},
        styles:{
            variables:{
                '--font-sans':'AgentPolyfill UI, system-ui, sans-serif',
                '--color-background-primary':'light-dark(#ffffff, #171719)',
                '--color-text-primary':'light-dark(#1d1d20, #f2f2f5)',
            },
            css:{fonts:'@font-face {font-family:"AgentPolyfill UI";src:local("Helvetica Neue"),local("Roboto"),local("Arial");}'},
        },
    });
    const refresh = () => { if (loaded && !closed) bridge.setHostContext(context()); };
    const display = get('display');
    function changeMode(requested) {
        if (!closed && (requested === 'inline' || (requested === 'fullscreen' &&
            bridge.getAppCapabilities()?.availableDisplayModes?.includes('fullscreen')))) {
            mode = requested;
            document.body.classList.toggle('fullscreen',mode === 'fullscreen');
            display.textContent = mode === 'fullscreen' ? 'Exit fullscreen' : 'Fullscreen';
            refresh();
        }
        return {mode};
    }
    bridge = new AppBridge(null,{name:'AgentPolyfill Mobile Apps',version:'0.1.0'},{
        ...capabilities, sandbox:{csp}, openLinks:{}, logging:{},
        message:{text:{}}, updateModelContext:{text:{},structuredContent:{}},
    },{hostContext:context()});
    if (capabilities.serverTools) {
        bridge.setRequestHandler(ListToolsRequestSchema,req => offer('tools/list',req.params ?? {}));
        bridge.oncalltool = ({name, arguments:args}) => offer('tools/call',{name,arguments:args},'Allow tool call','Allow once');
    }
    if (capabilities.serverResources) {
        bridge.onreadresource = ({uri}) => offer('resources/read',{uri},'Allow resource read','Allow once');
        bridge.onlistresources = params => offer('resources/list',params ?? {});
        bridge.onlistresourcetemplates = params => offer('resources/templates/list',params ?? {});
    }
    bridge.onmessage = async ({role,content}) => {
        showReturn(await offer('ui/message',{role,content},'Review the app’s message','Send back to agent'));
        return {};
    };
    bridge.onupdatemodelcontext = async ({content,structuredContent}) => {
        showReturn(await offer('ui/update-model-context',{content,structuredContent},
            'Review the app’s context','Send back to agent'));
        return {};
    };
    bridge.onopenlink = ({url}) => reviews.run(async () => {
        const destination = new URL(url);
        if (!loaded || closed || !['https:','http:'].includes(destination.protocol) ||
            destination.username || destination.password ||
            !await confirm('Open external link?',trustedText(destination.href),'Open link',destination.href)) throw Error(unavailable);
        return {};
    });
    bridge.onloggingmessage = () => {};
    bridge.onsizechange = ({height}) => {
        if (loaded && Number.isFinite(height)) frame.style.height = Math.max(128,Math.min(height,1200)) + 'px';
    };
    bridge.onrequestdisplaymode = async ({mode:requested}) => changeMode(requested);
    bridge.onrequestteardown = () => { void shutdown(); };
    bridge.oninitialized = async () => {
        if (loaded || closed || !bridge.getAppCapabilities()) return;
        loaded = true;
        display.hidden = !bridge.getAppCapabilities().availableDisplayModes?.includes('fullscreen');
        display.onclick = event => {
            if (event.isTrusted) changeMode(mode === 'inline' ? 'fullscreen' : 'inline');
        };
        await bridge.sendToolInput({arguments:args});
        if (!closed && !delivered) {
            delivered = true;
            await bridge.sendToolResult(result);
        }
    };
    const resize = new ResizeObserver(refresh);
    resize.observe(frame);
    dark.addEventListener('change',refresh);
    dispose = () => {
        window.removeEventListener('message',receive,true);
        dark.removeEventListener('change',refresh);
        resize.disconnect();
    };
    await bridge.connect(new PostMessageTransport({postMessage: message => peer.postMessage(message,proxy.origin)},peer));
    if (!closed) frame.src = proxy.href;
}

async function shutdown(abrupt = false) {
    if (closed) return;
    closed = true;
    reviews.close();
    if (dialog.open) dialog.close('decline');
    if (abrupt && bearer) void fetch('/close',{method:'POST',keepalive:true,credentials:'omit',
        headers:{'Content-Type':'application/json',Authorization:'Bearer ' + bearer},body:'{}'}).catch(() => {});
    try {
        if (loaded && !abrupt) await Promise.race([bridge.teardownResource({}),new Promise(resolve => setTimeout(resolve,2000))]);
    } catch { /* A disconnected View has no teardown acknowledgement. */ }
    finally {
        dispose?.();
        await bridge?.close().catch(() => {});
        if (bearer && !abrupt) await api('/close').catch(() => {});
        bearer = undefined;
        get('view').replaceChildren();
        get('view').hidden = get('launch').hidden = get('display').hidden = get('close').hidden = true;
        document.body.classList.remove('fullscreen');
        get('status').textContent = 'App closed. Ask your agent for a fresh link to reopen this result.';
    }
}

async function launch() {
    if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw Error(unavailable);
    const claim = api('/claim',{secret});
    secret = undefined;
    const {bearer:session, ...description} = await claim;
    bearer = session;
    claimed = description;
    get('identity').textContent = 'AgentPolyfill · ' + trustedText(claimed.source);
    get('title').textContent = trustedText(claimed.title ?? claimed.tool);
    get('close').hidden = false;
    get('close').onclick = event => { if (event.isTrusted) void shutdown(); };
    const info = get('review');
    const line = text => {
        const item = document.createElement('p');
        item.textContent = trustedText(text);
        info.append(item);
    };
    line('Server: ' + claimed.source);
    line('HTML SHA-256: ' + claimed.sha256);
    for (const warning of claimed.warnings) line(warning);
    const entries = Object.entries(claimed.csp).filter(([,sources]) => sources.length);
    for (const [directive,sources] of entries) line(directive + ': ' + sources.join(', '));
    const actions = get('launch-actions');
    function open(external) {
        for (const item of actions.children) item.disabled = true;
        void api('/mount',{external}).then(mount).catch(fail);
    }
    const openApp = button(entries.length ? 'Open without external access' : 'Open app',() => open(false));
    openApp.classList.add('primary');
    actions.append(openApp);
    if (entries.length) actions.append(button('Open with listed access',() => open(true)));
}

function fail() {
    get('status').textContent = 'This app link expired or is unavailable. Ask your agent for a fresh link to the saved result.';
}
addEventListener('pagehide',() => { void shutdown(true); });
launch().catch(fail);

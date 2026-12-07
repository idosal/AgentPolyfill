import { Plugin, usePlugin } from '@opencode/plugin/tui';
import { TextAttributes } from '@opentui/core';
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import type { PanelInput } from '@opencode/plugin/tui/context';
import { openRenderer } from '../pi/renderer.mjs';
import { Counter } from './rpc.ts';
import { panelConnection } from './native.mjs';

type Run = [string, string, string, number?];
const name = 'mcp-app-counter.viewer';

function CounterPanel(props: {panel:PanelInput; revision:number}) {
    const ctx = usePlugin();
    const rpc = ctx.client.rpc(Counter);
    const [frame, setFrame] = createSignal<Run[][]>([]);
    const [status, setStatus] = createSignal('Opening counter…');
    const [renderer, setRenderer] = createSignal<Awaited<ReturnType<typeof openRenderer>>>();
    createEffect(on([() => props.panel.sessionID, () => props.revision], ([sessionID]) => {
        const abort = new AbortController();
        const options = {signal:abort.signal};
        const current = () => !abort.signal.aborted;
        setStatus('Opening counter…');
        setFrame([]);
        setRenderer(undefined);
        const open = async () => {
            const item = await rpc.latest({sessionID}, options) as {receipt?:string; definition:{name:string}; result:unknown};
            if (!current()) return;
            if (!item.receipt) { setStatus('Call show_app_counter in this session first.'); return; }
            const native = panelConnection(item, sessionID, rpc, abort.signal);
            const view = await openRenderer({nodeExecutable:'node', userAgent:'OpenCode (AgentPolyfill)', server:'counter',
                config:{command:'in-process counter'}, tool:item.definition.name, input:{}, result:item.result, native,
                cwd:process.cwd(), cols:Math.max(8, props.panel.width - 2), rows:12, signal:abort.signal,
                confirmOpen:async () => Boolean(await ctx.ui.dialog.confirm({title:'Open counter?', message:'Show the counter from this session. The app may request permission to increment it.'})),
                allowTool:async (tool:string) => tool === 'increment' && current() &&
                    Boolean(await ctx.ui.dialog.confirm({title:'Increment counter?', message:'Add one to the counter in this session.'})) && current(),
                onFrame:(rows:Run[][]) => { if (current()) {setFrame(rows); setStatus('Tab to focus · Enter to activate');} }
            });
            if (!current()) {view?.close(); return;}
            setRenderer(view);
            if (!view) setStatus('Counter closed.');
            else void view.closed.then(() => { if (current()) { setRenderer(undefined); setFrame([]); setStatus('Counter closed.'); } });
        };
        void open().catch(e => { if (current()) setStatus(String(e.message).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')); });
        onCleanup(() => abort.abort());
    }));
    createEffect(() => {
        const width = props.panel.width;
        void renderer()?.resize(Math.max(8, width - 2), 12, 'inline').catch(() => {});
    });
    function key(key:string) {
        if (props.panel.focused) void renderer()?.input({kind:'key', key}).catch(() => {});
    }
    ctx.keymap.layer(() => ({enabled:() => props.panel.focused && Boolean(renderer()), commands:[
        {id:'mcp-app-counter.focus', bind:'tab', run:() => key('tab')},
        {id:'mcp-app-counter.activate', bind:'enter', run:() => key('return')}
    ]}));
    return <box flexDirection="column"><For each={frame()}>{row =>
        <text><For each={row}>{([text, fg, bg, flags = 0]) =>
            <span style={{fg:fg || undefined, bg:bg || undefined, attributes:
                (flags & 1 ? TextAttributes.BOLD : 0) | (flags & 2 ? TextAttributes.INVERSE : 0) | (flags & 4 ? TextAttributes.DIM : 0)
            }}>{text}</span>
        }</For></text>
    }</For><text>{status()}</text></box>;
}

export default Plugin.define({id:'mcp-app-counter', setup(ctx) {
    const [revision, refresh] = createSignal(0);
    const open = () => { refresh(n => n + 1); ctx.ui.panel.open(name); };
    const rpc = ctx.client.rpc(Counter);

    ctx.ui.slot({append:'session.panel', render:panel =>
        <Show when={panel.name === name}><CounterPanel panel={panel} revision={revision()}/></Show>});
    ctx.ui.slot({append:'app', render() {
        ctx.keymap.layer(() => ({mode:'global', commands:[{
            id:'mcp-app-counter.open', title:'Open MCP App counter', slash:{name:'mcp-app'},
            run:open
        }]}));
        return null;
    }});
    return rpc.events.on('ready', event => {
        const route = ctx.ui.router.current();
        const {sessionID} = event.data as {sessionID:string};
        if (route.type === 'session' && route.sessionID === sessionID) open();
    });
}});

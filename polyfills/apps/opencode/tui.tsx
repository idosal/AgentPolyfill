// MCP Apps in the OpenCode terminal. OpenCode Desktop shows a server's app
// itself; the terminal shows the call's text. This plugin draws the app in the
// session's side panel. OpenCode keeps the call's view and result on the
// session and serves the app's reads and tool calls over its own connection
// (views.mjs). The shared renderer draws the app in a local browser and
// turns it into terminal cells (../pi/renderer.mjs).
import { Plugin, usePlugin } from '@opencode/plugin/tui';
import type { PanelInput } from '@opencode/plugin/tui/context';
import { TextAttributes, type BoxRenderable, type KeyEvent, type MouseEvent, type Renderable } from '@opentui/core';
import { createEffect, createSignal, For, on, onCleanup } from 'solid-js';
import { openRenderer, rendererSetupMessage } from '../pi/renderer.mjs';
import { appRequests, appResults, appsEnabled, hasApp, panelOffers, pointerInput, terminalTraits, reviewMessage, statusText, viewConnection } from './views.mjs';

type Run = [string, string, string, number?];
type Item = ReturnType<typeof appResults>[number];
type Chosen = {sessionID: string; location?: {directory: string}; item: Item};
type Viewer = NonNullable<Awaited<ReturnType<typeof openRenderer>>>;

const panelName = 'mcp-apps.view';
const turnOn = 'Turn on MCP Apps in OpenCode, then call the tool again: add "experimental": {"mcp_apps": true} to opencode.json, ' +
    'or start OpenCode with OPENCODE_FLAGS=mcp_apps.';

// The renderer takes keys by name and printable text as text.
function keyInput(key: KeyEvent) {
    if (!key.ctrl && !key.meta && !key.option && key.sequence.length === 1 && key.sequence >= ' ' && key.sequence !== '\x7f') {
        return {kind: 'text', text: key.sequence};
    }
    const name = key.name === 'enter' ? 'return' : key.name === 'space' ? ' ' : key.name;
    return {kind: 'key', key: name, shift: key.shift, ctrl: key.ctrl, meta: key.meta || key.option};
}

function ViewPanel(props: {panel: PanelInput; chosen: Chosen | undefined}) {
    const ctx = usePlugin();
    const [frame, setFrame] = createSignal<Run[][]>([]);
    const [status, setStatus] = createSignal('');
    const [viewer, setViewer] = createSignal<Viewer>();
    let pointer = pointerInput();
    let cells: BoxRenderable | undefined;
    const rows = () => Math.max(6, Math.min(80, ctx.renderer.terminalHeight - 6));
    const cols = () => Math.max(20, Math.min(240, props.panel.width - 2));
    const mode = () => props.panel.presentation === 'fullscreen' ? 'fullscreen' : 'inline';

    createEffect(on([() => props.chosen, () => props.panel.sessionID], ([chosen, sessionID]) => {
        setFrame([]);
        setViewer(undefined);
        if (!chosen) { setStatus('Run /mcp-app to open an app from this session.'); return; }
        if (chosen.sessionID !== sessionID) { setStatus('This app belongs to another session. Run /mcp-app here.'); return; }
        const abort = new AbortController();
        onCleanup(() => abort.abort());
        const {item, location} = chosen;
        // The view stays valid while this panel shows it, in the session it came from.
        const valid = () => !abort.signal.aborted && props.chosen === chosen && props.panel.sessionID === chosen.sessionID &&
            ctx.ui.panel.current()?.name === panelName;
        const confirm = async (title: string, message: string) => Boolean(await ctx.ui.dialog.confirm({title, message})) && valid();
        const requests = appRequests({
            confirm,
            send: (text: string) => ctx.client.session.prompt({sessionID: chosen.sessionID, text, delivery: 'queue'}),
            copy: (text: string) => { if (!ctx.renderer.copyToClipboardOSC52(text)) throw Error('This terminal does not accept copies.'); },
            display: async (requested: string) => {
                const now = mode();
                if ((requested === 'fullscreen' && now !== 'fullscreen') || (requested === 'inline' && now === 'fullscreen')) props.panel.toggleFullscreen();
                return requested === 'fullscreen' || requested === 'inline' ? requested : now;
            }
        });
        setStatus('Reading the app from ' + JSON.stringify(item.server) + '…');
        void (async () => {
            const view = await openRenderer({
                native: viewConnection({client: ctx.client, sessionID: chosen.sessionID, item, location, signal: abort.signal, current: valid}),
                nodeExecutable: 'node', userAgent: 'OpenCode (AgentPolyfill)', server: item.server,
                // The renderer lets a local server's app reach this machine. Every app is treated
                // as remote here, so none can.
                config: {url: 'https://opencode.invalid'},
                tool: item.tool, input: item.input, result: item.result, cwd: process.cwd(),
                cols: cols(), rows: rows(), theme: ctx.themeMode, ...panelOffers, signal: abort.signal, isCurrent: valid,
                ...terminalTraits(ctx.renderer),
                confirmOpen: (csp: Record<string, string[]>, review: {warnings?: string[]}) =>
                    confirm('Open MCP App?', reviewMessage(item.server, item.tool, csp, review)),
                allowTool: async (name: string, args: Record<string, unknown>) => valid() &&
                    await requests.approve('Call this MCP tool?', JSON.stringify({server: item.server, tool: name, arguments: args}, null, 2)) && valid(),
                onRequest: requests.request,
                onFrame: (next: Run[][]) => { if (valid()) setFrame(next); }
            });
            if (!valid()) { view?.close(); return; }
            if (!view) { setStatus('The app was not opened. Run /mcp-app to open it again.'); return; }
            pointer = pointerInput();
            setViewer(view);
            setStatus('Click, scroll or type in the app · Ctrl+O lists controls · Ctrl+W closes');
            void view.closed.then(() => { if (valid()) { setViewer(undefined); setFrame([]); setStatus('The app closed. Run /mcp-app to open it again.'); } });
        })().catch(error => { if (!abort.signal.aborted) setStatus(statusText(error)); });
    }));

    // Once more when the app opens: the panel can change size while the person reviews it.
    createEffect(on([viewer, cols, rows, mode], ([view, width, height, display]) => {
        void view?.resize(width, height, display).catch(() => {});
    }, {defer: true}));
    createEffect(on(() => ctx.themeMode, theme => { void viewer()?.theme(theme).catch(() => {}); }, {defer: true}));

    async function chooseControl(view: Viewer) {
        const controls: {name: string; role: string}[] = (await view.controls())?.controls ?? [];
        if (!controls.length) { ctx.ui.toast.show({message: 'This app has no controls to focus.'}); return; }
        const pick = await ctx.ui.dialog.select({title: 'Focus an app control',
            options: controls.map((control, index) => ({title: control.role + ' · ' + control.name, value: index}))});
        if (pick !== undefined && viewer() === view) await view.focus(controls[pick]);
    }
    // Keys go to the app while the panel holds the focus. A dialog takes the focus
    // while it is open, so its keys stay with it.
    let root: BoxRenderable | undefined;
    const holdsFocus = () => {
        for (let node: Renderable | null = root ?? null; node; node = node.parent) {
            if (node === ctx.renderer.currentFocusedRenderable) return true;
        }
        return false;
    };
    const keys = (key: KeyEvent) => {
        const view = viewer();
        if (!view || !props.panel.focused || key.eventType === 'release' || !holdsFocus()) return;
        if (key.name === 'escape' || (key.ctrl && key.name === 'c')) return;
        key.preventDefault();
        key.stopPropagation();
        if (key.ctrl && key.name === 'w') { view.close(); return; }
        if (key.ctrl && key.name === 'o') { void chooseControl(view).catch(error => setStatus(statusText(error))); return; }
        void view.input(keyInput(key)).catch(() => {});
    };
    ctx.renderer.keyInput.on('keypress', keys);
    onCleanup(() => ctx.renderer.keyInput.off('keypress', keys));

    // The mouse reaches the app over its cells. A press also gives the panel the
    // focus (OpenCode's own handler, further up), so keys follow a click.
    const mouse = (event: MouseEvent) => {
        const view = viewer();
        if (!view || !cells) return;
        const inputs = pointer(event, {x: cells.screenX, y: cells.screenY, cols: cells.width, rows: cells.height});
        if (event.type === 'scroll' && inputs.length) event.stopPropagation();
        for (const input of inputs) void view.input(input).catch(() => {});
    };

    return <box ref={root} flexDirection="column">
        <box ref={cells} flexDirection="column" onMouse={mouse}><For each={frame()}>{row =>
            <text selectable={false}><For each={row}>{([text, fg, bg, flags = 0]) =>
                <span style={{fg: fg || undefined, bg: bg || undefined, attributes:
                    (flags & 1 ? TextAttributes.BOLD : 0) | (flags & 2 ? TextAttributes.INVERSE : 0) | (flags & 4 ? TextAttributes.DIM : 0)
                }}>{text}</span>
            }</For></text>
        }</For></box>
        <text attributes={TextAttributes.DIM}>{status()}</text>
    </box>;
}

export default Plugin.define({id: 'mcp-apps', setup(ctx) {
    const [chosen, setChosen] = createSignal<Chosen>();
    const alert = (message: string) => ctx.ui.dialog.alert({title: 'MCP Apps', message});
    const currentSession = () => {
        const route = ctx.ui.router.current();
        return route.type === 'session' ? route.sessionID : undefined;
    };

    async function open() {
        const sessionID = currentSession();
        if (!sessionID) { await alert('Open a session first, then run /mcp-app.'); return; }
        const setup = rendererSetupMessage();
        if (setup) { await alert(setup.replace('restart Pi', 'restart OpenCode')); return; }
        const location = ctx.data.session.get(sessionID)?.location;
        if (typeof ctx.client.experimental?.mcp?.app?.call !== 'function') {
            await alert('MCP Apps in the terminal need OpenCode 2.5 or later.'); return;
        }
        if (!await appsEnabled(ctx.client, location)) { await alert(turnOn); return; }
        await ctx.data.session.message.sync(sessionID);
        const found = appResults(ctx.data.session.message.list(sessionID)).reverse();
        if (!found.length) { await alert('No tool in this session has returned an app yet. Call one, then run /mcp-app.'); return; }
        const item = found.length === 1 ? found[0] : await ctx.ui.dialog.select({title: 'Open an MCP App', options: found.map(entry => ({
            title: entry.server + ' · ' + entry.tool, value: entry,
            description: statusText(JSON.stringify(entry.input)).slice(0, 120)
        }))});
        if (!item || currentSession() !== sessionID) return;
        setChosen({sessionID, location, item});
        ctx.ui.panel.open(panelName);
    }

    ctx.ui.slot({append: 'session.panel', render: panel =>
        panel.name === panelName ? <ViewPanel panel={panel} chosen={chosen()}/> : null});
    ctx.ui.slot({append: 'app', render() {
        ctx.keymap.layer(() => ({mode: 'global', commands: [{
            id: 'mcp-apps.open', title: 'Open an MCP App', description: 'Show an app a tool returned in this session',
            palette: true, slash: {name: 'mcp-app'},
            run: () => { void open().catch(error => alert(statusText(error))); }
        }]}));
        return null;
    }});
    // Tell the person when a call in the session on screen returns an app.
    return ctx.data.on('session.tool.success', event => {
        if (event.data.sessionID === currentSession() && hasApp(event.data.metadata)) {
            ctx.ui.toast.show({message: 'A tool returned an app. Run /mcp-app to open it.', sessionID: event.data.sessionID});
        }
    });
}});

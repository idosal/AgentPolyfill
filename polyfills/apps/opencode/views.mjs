// MCP App results in an OpenCode session, and a view's connection to its
// server through OpenCode. With MCP Apps turned on (OpenCode 2.5 or later,
// `experimental.mcp_apps`), OpenCode keeps each call's view and result on the
// session (`metadata.mcpApp`) and serves the view's reads and tool calls over
// its own MCP connection, with its sign-in and permission rules. Nothing here
// opens a connection to the server.
import { hostActions } from '../pi/actions.mjs';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The `mcpApp` OpenCode stored on a call that has a view, when it is well formed. */
function appOf(metadata) {
    const app = isRecord(metadata) ? metadata.mcpApp : undefined;
    if (!isRecord(app) || typeof app.server !== 'string' || !app.server) return;
    if (typeof app.resourceUri !== 'string' || !app.resourceUri.startsWith('ui://')) return;
    return app;
}

/** Whether a finished call's metadata, directly or in a Code Mode script, holds a view. */
export function hasApp(metadata) {
    return Boolean(appOf(metadata)) || (isRecord(metadata) && Array.isArray(metadata.toolCalls) &&
        metadata.toolCalls.some(row => row?.status === 'completed' && appOf(row.metadata)));
}

// The model calls a server's tool as `<server>_<tool>`, and a Code Mode script
// as `<server>.<tool>` or `<server>["tool"]`, with the server name normalized.
// The name is only shown to the person and the view.
const normalized = name => name.replace(/[^a-zA-Z0-9_-]/g, '_');
export function toolName(server, called) {
    if (typeof called !== 'string') return '';
    const namespace = normalized(server);
    for (const separator of ['.', '_']) {
        const prefix = (separator === '_' ? namespace.replaceAll('.', '_') : namespace) + separator;
        if (called.startsWith(prefix) && called.length > prefix.length) return called.slice(prefix.length);
    }
    const bracket = called.startsWith(namespace + '[') ? /^\[(["'])(.+)\1\]$/u.exec(called.slice(namespace.length)) : null;
    return bracket ? bracket[2] : called;
}

function entry(key, app, tool, input) {
    return {
        key, server:app.server, resourceUri:app.resourceUri, tool, input:isRecord(input) ? input : {},
        result:{
            content:Array.isArray(app.content) ? app.content : [],
            ...(app.structuredContent === undefined ? {} : {structuredContent:app.structuredContent}),
            ...(isRecord(app.meta) ? {_meta:app.meta} : {})
        }
    };
}

/**
 * Every finished call with a view in a session's messages, oldest first: the
 * model's own calls and the calls a Code Mode script made. Each has a key
 * that stays the same across reads of the session.
 */
export function appResults(messages) {
    const found = [];
    for (const message of Array.isArray(messages) ? messages : []) {
        if (message?.type !== 'assistant' || !Array.isArray(message.content)) continue;
        for (const part of message.content) {
            if (part?.type !== 'tool' || part.state?.status !== 'completed') continue;
            const metadata = part.state.metadata;
            const direct = appOf(metadata);
            if (direct) found.push(entry(message.id + '/' + part.id, direct, toolName(direct.server, part.name), part.state.input));
            const rows = isRecord(metadata) && Array.isArray(metadata.toolCalls) ? metadata.toolCalls : [];
            rows.forEach((row, index) => {
                const app = row?.status === 'completed' ? appOf(row.metadata) : undefined;
                if (app) found.push(entry(message.id + '/' + part.id + '/' + index, app, toolName(app.server, row.tool), row.input));
            });
        }
    }
    return found;
}

// The promise client returns some responses whole ({location, data}) and
// others as their data. The shapes read here never have their own `data`.
const unwrap = output => isRecord(output) && 'data' in output && 'location' in output ? output.data : output;

/**
 * The renderer's connection for one view, bound to the session and server the
 * call came from. OpenCode reads the server's `ui://` resources for the view
 * and asks before any other read. It runs only the tools the server lets its
 * app call, under the same permission rules as the model's calls, and refuses
 * the rest. `current` says whether the view is still the one the person opened.
 */
export function viewConnection({client, sessionID, item, location, signal, current = () => true}) {
    const scope = {server:item.server, sessionID, ...(location ? {location} : {})};
    const live = () => !signal.aborted && current();
    const options = requestSignal => ({signal:requestSignal ?? signal});
    return {
        // The app gets this as its tool's definition, and apps built on the SDK
        // refuse one without an input schema. OpenCode doesn't give plugins the
        // server's tool list, so the schema is an open one.
        tool:{name:item.tool, inputSchema:{type:'object'}, _meta:{ui:{resourceUri:item.resourceUri}}},
        result:item.result,
        hasResources:true,
        current:live,
        // OpenCode holds the server's tool list and decides which of them the app may call.
        definition:name => typeof name === 'string' && name ? {name, _meta:{ui:{visibility:['app']}}} : undefined,
        async resource(method, params = {}, requestSignal) {
            if (method === 'resources/read') {
                if (typeof params.uri !== 'string') throw Error('The app asked for a resource without a URI.');
                const content = unwrap(await client.experimental.mcp.app.resource({...scope, uri:params.uri}, options(requestSignal)));
                return {contents:(Array.isArray(content?.contents) ? content.contents : []).map(({type, ...part}) => part)};
            }
            if (method === 'resources/list' || method === 'resources/templates/list') {
                const catalog = unwrap(await client.mcp.resource.catalog(location ? {location} : undefined, options(requestSignal)));
                const own = list => (Array.isArray(list) ? list : []).filter(found => found?.server === item.server)
                    .map(({server, ...found}) => found);
                return method === 'resources/list' ? {resources:own(catalog?.resources)} : {resourceTemplates:own(catalog?.templates)};
            }
            throw Error('OpenCode does not offer ' + method + ' to apps.');
        },
        async toolCall(definition, args, requestSignal) {
            return unwrap(await client.experimental.mcp.app.call({...scope, name:definition.name, arguments:args}, options(requestSignal)));
        }
    };
}

/**
 * Answers a view's requests to the host. Messages go to the session as the
 * person's own prompt, links open in the browser, text goes to the terminal's
 * clipboard, each after the person agrees. OpenCode has no place for app
 * context the model reads, so that request is refused before anyone is asked.
 * @param {{confirm: (title: string, message: string) => Promise<boolean>, send: (text: string) => unknown,
 *   copy: (text: string) => unknown, display: (mode: string) => Promise<string>, launch?: (url: string) => Promise<unknown>}} options
 */
export function appRequests({confirm, send, copy, display, launch}) {
    const actions = hostActions({confirm, send, copy, display, host:'OpenCode', ...(launch ? {launch} : {}),
        setContext:() => { throw Error('OpenCode cannot give app context to the model.'); }});
    return {
        approve:actions.approve,
        async request(method, params) {
            if (method === 'ui/update-model-context') throw Error('OpenCode cannot give app context to the model.');
            return actions.request(method, params);
        }
    };
}

/** What the side panel gives a view beyond inline: it can fill the screen, but not float, and model context has no place. */
export const panelOffers = {modes:['fullscreen'], modelContext:false};

/** Whether this OpenCode serves MCP Apps: 2.5 or later, with `mcp_apps` turned on. */
export async function appsEnabled(client, location, signal) {
    if (typeof client?.experimental?.mcp?.app?.call !== 'function') return false;
    const flags = unwrap(await client.experimental.flag.get(location ? {location} : undefined, {signal}));
    return isRecord(flags) && flags.mcp_apps === true;
}

const quoted = value => JSON.stringify(value);

/** What the person reviews before a view opens. */
export function reviewMessage(server, tool, csp, review = {}) {
    const destinations = [...new Set(Object.values(csp).flat().filter(source => source !== 'blob:'))].sort();
    const lines = [
        'Open the app ' + quoted(server) + ' returned for ' + quoted(tool) + '?',
        'The app gets that call’s input and result, and can read ' + quoted(server) + '’s resources through OpenCode.',
        'Its tool calls, messages, links, copies and downloads each ask you first. OpenCode’s permission rules also apply to its tool calls.',
        ...(review.warnings ?? []),
        ...(csp.frameDomains?.includes('blob:') ? ['The app can create embedded pages from its own data.'] : []),
        destinations.length ? 'External destinations: ' + destinations.map(quoted).join(', ') : 'External destinations: none.'
    ];
    const message = lines.join('\n');
    if (message.length > 3000 || /[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(message)) {
        throw new Error('OpenCode cannot display the complete access request for this app.');
    }
    return message;
}

/**
 * Turns a key of OpenCode's terminal into the renderer's key input. A
 * character is sent as a key too: a page needs the press for Space on a
 * control and for its own shortcuts, and a text field types it all the same.
 */
export function keyInput(key) {
    const meta = key.meta || key.option;
    // The character typed already has its Shift: the key's name doesn't (`a` for A, `1` for !).
    if (!key.ctrl && !meta && /^\P{Cc}$/u.test(key.sequence)) {
        return {kind: 'key', key: key.sequence, shift: false, ctrl: false, meta: false};
    }
    const name = key.name === 'enter' ? 'return' : key.name === 'space' ? ' ' : key.name;
    return {kind: 'key', key: name, shift: key.shift, ctrl: key.ctrl, meta};
}

const buttons = ['left', 'middle', 'right'];

/**
 * Turns the terminal's mouse events over the app's cells into the renderer's
 * pointer input. `frame` is where the cells are on the screen. A press outside
 * them is ignored; a held button follows the mouse to the edge of the cells
 * and lets go wherever it is released.
 */
export function pointerInput() {
    let held;
    return (event, frame) => {
        const col = event.x - frame.x, row = event.y - frame.y;
        const inside = col >= 0 && col < frame.cols && row >= 0 && row < frame.rows;
        const fine = {x: Math.min(Math.max(col, 0), frame.cols - 1) + 0.5, y: Math.min(Math.max(row, 0), frame.rows - 1) + 0.5};
        const pointer = (type, button) => ({kind: 'pointer', type, fine, ...(button ? {button} : {})});
        switch (event.type) {
            case 'down': {
                const button = buttons[event.button];
                if (!inside || !button) return [];
                // A release over something else never reaches the panel: the next press ends that one.
                const inputs = held ? [pointer('up', held)] : [];
                held = button;
                return [...inputs, pointer('down', button)];
            }
            case 'up': {
                if (!held) return [];
                const button = held;
                held = undefined;
                return [pointer('up', button)];
            }
            case 'move': case 'drag':
                return inside || held ? [pointer('move', held)] : [];
            case 'scroll': {
                const by = event.scroll?.direction === 'down' ? 1 : event.scroll?.direction === 'up' ? -1 : 0;
                return inside && by ? [pointer('move', held), {kind: 'wheel', by}] : [];
            }
        }
        return [];
    };
}

/**
 * What the renderer may assume about this terminal, from OpenCode's own
 * renderer. Cells are fitted in full colour only when OpenCode draws in full
 * colour, and the app learns it can rely on hover only while OpenCode reports
 * the mouse. Until OpenCode has probed the terminal, colour follows COLORTERM.
 */
export function terminalTraits(renderer) {
    const rgb = renderer?.capabilities?.rgb;
    return {trueColor: typeof rgb === 'boolean' ? rgb : undefined, hover: renderer?.useMouse === true};
}

/** A plain, single-line version of an error for the panel's status line. */
export function statusText(error) {
    const text = error instanceof Error ? error.message : typeof error === 'string' ? error : 'The app request failed.';
    return text.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/gu, ' ').slice(0, 300);
}

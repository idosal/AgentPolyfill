// Each opened result owns one renderer. In Pi, server operations stay in the originating session.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

function defaultHelper() {
    const source = fileURLToPath(new URL('../claude-code/mod/helper/helper.mjs', import.meta.url));
    if (existsSync(source) && !rendererSetupMessage(source)) return source;
    // A clean root installation already has the portable viewer, beside the Pi entry point.
    const portable = fileURLToPath(new URL('./bundle/renderer/helper.mjs', import.meta.url));
    return existsSync(portable) && existsSync(join(dirname(portable), 'playwright/index.mjs')) ? portable : source;
}

// The root Pi package installs without npm dependencies. Check the renderer
// from its own module location before the session negotiates Apps support.
export function rendererSetupMessage(helper = defaultHelper()) {
    // The portable package ships the compiled helper and its local browser driver.
    if (existsSync(join(dirname(helper), 'playwright/index.mjs')) && existsSync(helper)) return;
    const resolve = createRequire(helper).resolve;
    try {
        if (!existsSync(helper)) return `Reinstall the Pi package to restore the Apps viewer. For a source checkout, restore ${helper} and run npm ci --omit=dev --ignore-scripts in its directory.`;
        resolve('@modelcontextprotocol/sdk/client/index.js');
        resolve('playwright-core');
        return undefined;
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
        return `To enable MCP Apps, open ${dirname(helper)}, run npm ci --omit=dev --ignore-scripts, then restart Pi.`;
    }
}

// Pi's built-in MCP adapter exposes the original CallToolResult in the outer
// AgentToolResult.structuredContent. Its outer content is the model-facing preview.
export function originalMcpResult(result) {
    const wrapped = result.structuredContent;
    const mcp = Array.isArray(wrapped?.content) ? wrapped : result;
    return { content: mcp.content, structuredContent: mcp.structuredContent, isError: mcp.isError };
}

/** @param {any} options */
export async function openRenderer({ helper = defaultHelper(), nodeExecutable = process.execPath, userAgent = 'Pi (AgentPolyfill)', onChild = undefined, server, config, tool, input, result, cwd, cols, rows, onFrame, onImage, onTool, allowTool, confirmOpen, signal:callerSignal, native, kittyGraphics = false, trueColor = undefined, onRequest = undefined, theme = undefined, modes = undefined, modelContext = true, images = false, hover = false, audit = undefined, onLog = undefined, isCurrent = () => true, canNotifyCancellation = isCurrent }) {
    const { decodeRows } = await import('../claude-code/mod/helper/row-frames.mjs');
    const lifetime = new AbortController();
    const signal = callerSignal ? AbortSignal.any([callerSignal, lifetime.signal]) : lifetime.signal;
    signal.throwIfAborted();
    const runtimeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(PATH|HOME|USERPROFILE|TMP|TEMP|TMPDIR|LANG|LC_.*|TZ|TERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|KITTY_WINDOW_ID|GHOSTTY_RESOURCES_DIR|COLORTERM|COLORFGBG|DISPLAY|WAYLAND_DISPLAY|XDG_(RUNTIME|CONFIG|CACHE)_HOME|XDG_RUNTIME_DIR|SYSTEMROOT|WINDIR|LOCALAPPDATA|APPDATA|PROGRAMFILES.*|PROGRAMDATA|MCP_APPS_CLI_.*)$/i.test(key)));
    const child = spawn(nodeExecutable, [helper, '--pi', '--cwd', cwd], {
        cwd, stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...runtimeEnv, ...(trueColor === undefined ? {} : {COLORTERM:trueColor ? 'truecolor' : ''}), MCP_APPS_CLI_TRANSPORT: 'tcp', MCP_APPS_CLI_MODE: onImage ? 'image' : 'cells', MCP_APPS_CLI_IMAGE_FILES: '0', MCP_APPS_CLI_STRIPS: '0', MCP_APPS_CLI_STORAGE_DIR: 'off', MCP_APPS_CLI_LINES: '1' }
    });
    const close = () => lifetime.abort(new Error('Apps renderer closed.'));
    const kill = () => child.kill();
    signal.addEventListener('abort', kill, {once:true});
    if (process.env.MCP_APPS_CLI_DEBUG) child.stderr.pipe(process.stderr);
    else child.stderr.resume();
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({server, config}));
    const ready = Promise.withResolvers();
    const closed = Promise.withResolvers();
    onChild?.(closed.promise);
    const lines = createInterface({ input: child.stdout });
    child.once('error', error => lifetime.abort(error));
    child.once('close', () => {
        signal.removeEventListener('abort', kill);
        lifetime.abort(new Error('Apps renderer exited. Check the renderer installation.'));
        closed.resolve();
        lines.close();
    });
    const viewId = randomUUID();
    // `modes` lists the display modes the host has besides inline, or is true for all of them.
    const offers = mode => modes === true || (Array.isArray(modes) && modes.includes(mode));
    // Each request has 20 seconds, except opening the view: it starts Chrome,
    // which can take longer on a cold machine, and the startup timer bounds it.
    async function post(route, body, { startup = false, limit = 20000 } = {}) {
        signal.throwIfAborted();
        const { url, token } = await ready.promise;
        const response = await fetch(url + route, {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-mcp-apps-cli-token': token },
            body: JSON.stringify({ viewId, ...body }), signal: startup ? signal : AbortSignal.any([signal, AbortSignal.timeout(limit)])
        });
        const answer = await response.json();
        if (!response.ok || !answer.ok) throw new Error(answer.error ?? 'Renderer request failed');
        return answer;
    }
    async function answer(m) {
        if (signal?.aborted || !isCurrent() || !native.current()) throw Error('The view has closed or the server changed.');
        const { name, arguments: args = {} } = m.params ?? {};
        if (m.method.startsWith('resources/') || m.method === 'prompts/list' || m.method === 'tools/list') return native.resource(m.method, m.params ?? {}, signal);
        if (m.method === 'tools/call') {
            const record = native.definition(name);
            const visibility = record?._meta?.ui?.visibility ?? ['model','app'];
            if (!record || !Array.isArray(visibility) || !visibility.includes('app') || !(await allowTool?.(name, args))) {
                throw Error('The requested app tool was unavailable or declined.');
            }
            if (signal?.aborted || !isCurrent() || !native.current()) throw Error('The view closed.');
            return native.toolCall(record, args, signal, onTool);
        }
        if (onRequest) return onRequest(m.method, m.params ?? {});
        throw Error('This view does not grant this request.');
    }
    let lastFrame;
    lines.on('line', line => {
        let m;
        try { m = JSON.parse(line); } catch { return; }
        if (m.type === 'fatal' && typeof m.text === 'string') {
            lifetime.abort(new Error(m.text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 500)));
            return;
        }
        if (m.type === 'ready') ready.resolve(m);
        if (m.viewId !== viewId) return;
        if (m.type === 'frame' && m.image?.png) onImage?.(m.image.png, { cols: m.image.cols, rows: m.image.rows });
        if (m.type === 'frame' && m.frame) {
            try { lastFrame = decodeRows(lastFrame, m.frame, m.v); }
            catch { close(); return; }
            onFrame(lastFrame.lines, lastFrame.cols);
        }
        if (m.type === 'notify' && m.method === 'ui/request-teardown') close();
        if (m.type === 'notify' && m.method === 'ui/audit') audit?.(m.params.method);
        if (m.type === 'notify' && m.method === 'log') onLog?.(m.params.text);
        if (m.type === 'request') {
            void answer(m).then(result => ({ result }), error => ({ error: error.message }))
                .then(reply => post('/reply', { id: m.id, gen: m.gen, ...reply })).catch(() => {});
        }
    });
    const timedOut = () => lifetime.abort(new Error('Apps renderer startup timed out.'));
    let timeout = setTimeout(timedOut, 30000);
    async function start() {
        signal.throwIfAborted();
        const definition = native.tool;
        const uri = definition._meta?.ui?.resourceUri ?? definition._meta?.['ui/resourceUri'];
        const [, read] = await Promise.all([ready.promise, native.resource('resources/read', {uri}, signal)]);
        const resource = read.contents.find(part => part.uri === uri);
        const { csp, hash, clipboard, warnings } = await post('/pi/review', { server, toolName:tool, definition, resource });
        signal.throwIfAborted();
        clearTimeout(timeout); // The person controls how long they spend reviewing.
        if (!await confirmOpen?.(csp, {hash, clipboard, warnings}, signal) || signal.aborted) return;
        timeout = setTimeout(timedOut, 30000);
        if (!isCurrent() || !native.current()) throw Error('The originating connection changed.');
        const openingResult = native.result ?? result;
        await post('/open', { server, toolName: tool, toolInput: input, toolResult: openingResult,
            serverTools: Boolean(allowTool), resources: native.hasResources, actions: Boolean(onRequest), modelContext, clipboard: Boolean(onRequest && clipboard),
            changes:native.changes, prompts:native.hasPrompts,
            rowPatches:true, fullscreen: offers('fullscreen'), pip: offers('pip'), kittyGraphics, images, hover, theme, mode: onImage ? 'image' : 'cells', cols, maxRows: rows, userAgent }, { startup: true });
        signal.throwIfAborted();
        // Preserve the order of a physical gesture across separate HTTP requests.
        let queued = Promise.resolve();
        function enqueue(route, body) {
            const next = queued.then(() => { if (!signal?.aborted) return post(route, body); });
            queued = next.catch(() => {});
            return next;
        }
        // The tool can wait for the user to approve a request it makes. Input and resizing continue meanwhile.
        const callViewTool = (name, args) => queued.then(() => post('/pi/view-tool', {name, args}, {limit:250000}));
        if (!openingResult && native.outcome) {
            void native.outcome.then(outcome => {
                if (signal?.aborted || !native.current()) return;
                if (outcome.result ? !isCurrent() : !canNotifyCancellation()) return;
                return outcome.result ? enqueue('/result', {result:outcome.result}) : enqueue('/cancel', {reason:outcome.cancelled});
            }).catch(() => {});
        }
        const unsubscribe = native.subscribe?.(kind => { void enqueue('/pi/change', {kind}).catch(() => {}); }, close);
        if (unsubscribe) void closed.promise.then(unsubscribe);
        return { close, controls: () => enqueue('/controls', {}), focus: control => enqueue('/focus-control', {control}), viewTools: () => enqueue('/pi/view-tools', {}),
            callViewTool, closed: closed.promise, input: event => enqueue('/input', { event }),
            theme: theme => enqueue('/theme', {theme}),
            resize: (cols, maxRows, display) => enqueue('/resize', { cols, maxRows, display }) };
    }

    // A server read or a review dialog may still be pending when the helper exits.
    const stopped = Promise.withResolvers();
    const interrupt = () => stopped.reject(signal.reason);
    signal.addEventListener('abort', interrupt, {once:true});
    if (signal.aborted) interrupt();
    try {
        const viewer = await Promise.race([stopped.promise, start()]);
        if (!viewer) close();
        return viewer;
    } catch (error) {
        close();
        throw error;
    } finally {
        signal.removeEventListener('abort', interrupt);
        clearTimeout(timeout);
    }
}

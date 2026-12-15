// Negotiate MCP while an account-dependent election is unresolved. The ordinary
// service receives the original initialize, including its permission capabilities.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { PassThrough, Writable } from 'node:stream';

type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
export const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** A full account plugin can precede its files. Confirm it in the background
 * after initialization and withdraw the local service when Codex reports it. */
export function localStreams(hasFull: () => Promise<boolean>, supportsChanges: () => Promise<boolean>) {
    const input = new PassThrough();
    const client = createInterface({ input: process.stdin, crlfDelay: Infinity });
    const pending = new Map<string | number, string>();
    let codex = false, checking = false, retired = false, advertised = false;
    const send = (msg: Json) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    const idle = (id: string | number, method: string) => {
        if (method === 'tools/list') send({ id, result: { tools: [] } });
        else if (method === 'ping') send({ id, result: {} });
        else if (method === 'tools/call') send({ id, result: { isError: true,
            content: [{ type: 'text', text: 'The full plugin is enabled.' }] } });
        else send({ id, error: { code: -32601, message: 'Method not found' } });
    };
    client.on('line', line => {
        let m: Json = {};
        if (line.length <= 4 * 1024 * 1024) {
            try { m = object(JSON.parse(line)); } catch { /* The normal transport handles parse errors. */ }
        }
        if (typeof m.method === 'string' && (typeof m.id === 'string' || typeof m.id === 'number')) {
            if (retired) { idle(m.id, m.method); return; }
            if (m.method === 'initialize') codex = object(object(m.params).clientInfo).name === 'codex-mcp-client';
            pending.set(m.id, m.method);
        }
        if (!retired) input.write(line + '\n');
    });
    client.once('close', () => input.end());
    input.on('pause', () => {
        if (!retired && !input.listenerCount('data')) client.close();
    });
    async function check() {
        if (process.stdin.readableEnded || !await hasFull() || input.destroyed || process.stdin.readableEnded) return;
        retired = true;
        for (const [id, method] of pending) {
            input.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } }) + '\n');
            idle(id, method);
        }
        pending.clear();
        if (advertised && await supportsChanges() && !process.stdin.readableEnded) send({ method: 'notifications/tools/list_changed' });
        input.end();
    }
    const output = new Writable({
        write(chunk, _encoding, done) {
            const message = object(JSON.parse(chunk.toString()));
            if (retired && message.method !== 'notifications/cancelled') { done(); return; }
            const id = message.id;
            let method: string | undefined;
            if ((typeof id === 'string' || typeof id === 'number') && !message.method) {
                method = pending.get(id);
                pending.delete(id);
            }
            const result = object(message.result);
            const start = codex && !checking && method === 'initialize' && !!result.protocolVersion;
            if (start) {
                checking = true;
                object(object(result.capabilities).tools).listChanged = true;
            }
            if (method === 'tools/list') advertised = Array.isArray(result.tools) && result.tools.length > 0;
            process.stdout.write(start ? JSON.stringify(message) + '\n' : chunk, err => {
                done(err);
                if (start && !err) void check();
            });
        }
    });
    return { input, output };
}

export function startupStreams(family: string, version: string, confirm: () => Promise<void>,
    supportsChanges: () => Promise<boolean>) {
    const input = new PassThrough(), output = new PassThrough();
    const client = createInterface({ input: process.stdin, crlfDelay: Infinity });
    const server = createInterface({ input: output, crlfDelay: Infinity });
    const initialize = randomUUID(), list = randomUUID();
    const extension = 'io.modelcontextprotocol/' + family;
    const hooks = new Set<string>();
    const hookIds = new Set<string>();
    let phase: 'initial' | 'checking' | 'opening' | 'listing' | 'active' = 'initial';
    let initialized: string | undefined;
    let native: Json | undefined;
    let closed = false;
    let canNotify: Promise<boolean> | undefined;
    const send = (message: Json) => { if (!closed) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); };
    const forward = (message: Json) => input.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    const notify = async () => {
        if (await (canNotify ??= supportsChanges())) send({ method: 'notifications/tools/list_changed' });
    };

    client.on('line', line => {
        if (phase === 'active') { input.write(line + '\n'); return; }
        if (line.length > 4 * 1024 * 1024) return send({ id: null, error: { code: -32600, message: 'Request too large' } });
        let m: Json;
        try { m = object(JSON.parse(line)); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
        const params = object(m.params), meta = object(params._meta);
        // Preserve the actual declaration while waiting. A download-only Files
        // client still needs upload support, even when the declaration arrived late.
        const features = object(object(meta['io.modelcontextprotocol/clientCapabilities']).extensions)[extension];
        if (features && typeof features === 'object' && !Array.isArray(features))
            native = { ...native, ...object(features) };
        if (phase === 'initial' && m.method === 'initialize' && object(params.clientInfo).name === 'codex-mcp-client') {
            phase = 'checking';
            const revision = String(params.protocolVersion);
            send({ id: m.id, result: { protocolVersion: versions.includes(revision) ? revision : '2025-06-18',
                capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'bundled-' + family, version } } });
            void confirm().then(() => {
                if (closed) return;
                phase = 'opening';
                const caps = object(params.capabilities);
                const capabilities = native ? { ...caps, extensions: { ...object(caps.extensions), [extension]: { ...object(object(caps.extensions)[extension]), ...native } } } : caps;
                forward({ ...m, id: initialize, params: { ...params, capabilities } });
            });
        } else if (phase === 'initial') {
            if (m.method === 'initialize') phase = 'active';
            input.write(line + '\n');
        } else if (m.method === 'notifications/initialized') {
            if (phase === 'listing') input.write(line + '\n');
            else initialized = line;
        } else if (typeof m.id === 'string' || typeof m.id === 'number') {
            if (m.method === 'tools/list') send({ id: m.id, result: { tools: [] } });
            else if (m.method === 'ping') send({ id: m.id, result: {} });
            else if (family === 'events' && m.method === 'tools/call' && params.name === 'events_session_start') {
                // The hook only claims the thread. It must not block the host's first turn.
                const thread = meta.threadId ?? object(meta['x-codex-turn-metadata']).thread_id;
                if (typeof thread === 'string' && /^[a-f\d-]{36}$/i.test(thread) && hooks.size < 64) hooks.add(thread);
                send({ id: m.id, result: { content: [{ type: 'text', text: '' }], isError: false } });
            } else if (m.method === 'tools/call') send({ id: m.id, result: { isError: true,
                content: [{ type: 'text', text: 'Codex is checking the installed plugins for this copy.' }] } });
            else if (m.method) send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
        }
    });
    server.on('line', line => {
        let m: Json;
        try { m = object(JSON.parse(line)); } catch { return; }
        if (phase === 'opening' && m.id === initialize) {
            if (!m.result || closed) return;
            phase = 'listing';
            if (initialized) input.write(initialized + '\n');
            forward({ id: list, method: 'tools/list', params: native ? { _meta: {
                'io.modelcontextprotocol/clientCapabilities': { extensions: { [extension]: {} } } } } : {} });
        } else if (m.id === list) {
            phase = 'active';
            for (const threadId of hooks) {
                const id = randomUUID();
                hookIds.add(id);
                forward({ id, method: 'tools/call', params: { name: 'events_session_start', arguments: {}, _meta: { threadId } } });
            }
            hooks.clear();
            const tools = object(m.result).tools;
            if (Array.isArray(tools) && tools.length) void notify();
        } else if (typeof m.id === 'string' && hookIds.delete(m.id)) return;
        else if (m.method === 'notifications/tools/list_changed') void notify();
        else if (!closed) process.stdout.write(line + '\n');
    });
    client.once('close', () => { closed = true; input.end(); });
    process.stdout.once('error', () => { client.close(); server.close(); });
    return { input, output, keepOpenAfterList: true };
}

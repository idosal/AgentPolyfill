// The helper as an MCP server, over stdio: newline-delimited JSON-RPC, as Codex starts
// a plugin's server. It serves tools and nothing else, so the whole of it is here: the
// handshake, tools/list, tools/call and ping. Codex puts the calling session's id in
// every tools/call's `_meta` (`threadId`), which is how a watch knows whose it is.

import type { Readable, Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { choiceForm, type Ask } from './bundle-kit/choice.ts';

export type { Ask } from './bundle-kit/choice.ts';

type Json = Record<string, unknown>;
export type ToolSpec = { name: string; description: string; inputSchema: Json; annotations?: Json };
export type CallResult = { text: string; isError?: boolean };
export type ServerOptions = {
    name: string;
    title: string;
    version: string;
    instructions: string;
    initialize?: (clientName: unknown, capabilities: Json) => Promise<ServerOptions> | ServerOptions;
    endAfterList?: boolean;
    onToolsChanged?: (send: () => void) => void;
    sessionStart?: (meta: Json) => Promise<boolean>;
    watchVisibility?: (show: (visible: boolean) => void) => () => void;
    tools: () => readonly ToolSpec[];
    call: (name: string, args: Json, meta: Json, ask?: Ask, setNotice?: (text: string) => void) => Promise<CallResult>;
    /** The client went away (end of standard input). */
    onClose: () => void;
    log?: (s: string) => void;
};

/** Revisions this server speaks, newest first. Codex asks for 2025-06-18. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_LINE = 4 * 1024 * 1024;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function serve(o: ServerOptions, input: Readable = process.stdin, output: Writable = process.stdout): { close: () => void } {
    let closed = false;
    let opening: Promise<void> | undefined;
    let canAsk = false;
    let visible = true;
    let stopWatching: (() => void) | undefined;
    let modernForm = false;
    const forms = new Map<string, { call: unknown; finish: (result?: Json) => void; cancel: () => void }>();
    const send = (m: Json, flushed?: () => void) => {
        if (closed) return;
        try {
            output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n', flushed);
        } catch {
            close();
        }
    };
    const updateVisibility = (show: boolean) => {
        if (visible !== show) {
            visible = show;
            send({ method: 'notifications/tools/list_changed' });
        }
    };
    const reply = (id: unknown, result: Json) => send({ id, result });
    const error = (id: unknown, code: number, message: string) => send({ id, error: { code, message } });
    const close = () => {
        if (closed) return;
        closed = true;
        stopWatching?.();
        for (const form of forms.values()) form.finish();
        o.onClose();
    };
    output.on('error', close);

    const ask = (call: unknown, message: string, confirm?: string): ReturnType<Ask> => new Promise(resolve => {
        const id = randomUUID();
        const finish = (answer?: Json) => {
            clearTimeout(timer);
            forms.delete(id);
            resolve(answer);
        };
        const cancel = () => {
            send({ method: 'notifications/cancelled', params: { requestId: id } });
            finish();
        };
        const timer = setTimeout(cancel, 30_000);
        forms.set(id, { call, finish, cancel });
        send({ id, method: 'elicitation/create', params: choiceForm(message, modernForm, confirm) });
    });

    const handle = async (m: Json) => {
        const method = typeof m.method === 'string' ? m.method : undefined;
        const hasId = 'id' in m && (typeof m.id === 'string' || typeof m.id === 'number');
        const params = isObject(m.params) ? m.params : {};
        if (!method) {
            if (typeof m.id === 'string') forms.get(m.id)?.finish(isObject(m.result) ? m.result : undefined);
            return;
        }
        if (!hasId) {
            if (method === 'notifications/cancelled') {
                for (const form of forms.values()) if (form.call === params.requestId) form.cancel();
            }
            return;
        }
        if (method === 'initialize' && o.initialize && !opening) {
            const select = o.initialize;
            const client = isObject(params.clientInfo) ? params.clientInfo.name : undefined;
            const capabilities = isObject(params.capabilities) ? params.capabilities : {};
            opening = Promise.resolve().then(() => select(client, capabilities)).then(selected => {
                o = selected;
                if (closed) o.onClose();
            });
        }
        if (opening) {
            try { await opening; }
            catch { return error(m.id, -32603, 'Events could not initialize.'); }
            if (closed) return;
        }
        switch (method) {
            case 'initialize': {
                const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
                const version = PROTOCOL_VERSIONS.includes(asked) ? asked : '2025-06-18';
                const elicitation = isObject(params.capabilities) && params.capabilities.elicitation;
                canAsk = isObject(elicitation) && (isObject(elicitation.form) || !Object.keys(elicitation).length);
                modernForm = version >= '2025-11-25';
                stopWatching ??= o.watchVisibility?.(updateVisibility);
                o.onToolsChanged?.(() => send({ method: 'notifications/tools/list_changed' }));
                return reply(m.id, { protocolVersion: version, capabilities: { tools: { listChanged: !!(o.sessionStart || o.onToolsChanged || o.watchVisibility) } }, serverInfo: { name: o.name, title: o.title, version: o.version }, instructions: o.instructions });
            }
            case 'ping':
                return reply(m.id, {});
            case 'tools/list':
                return send({ id: m.id, result: { tools: visible ? o.tools().map((t) => ({ ...t })) : [] } }, o.endAfterList ? close : undefined);
            case 'tools/call': {
                const name = typeof params.name === 'string' ? params.name : '';
                const args = isObject(params.arguments) ? params.arguments : {};
                const meta = isObject(params._meta) ? params._meta : {};
                let r: CallResult;
                let notice: string | undefined;
                try {
                    if (name === 'events_session_start' && o.sessionStart) {
                        // Codex can start the turn while a backup waits for its owner.
                        void o.sessionStart(meta).then(updateVisibility, () => updateVisibility(false));
                        r = { text: '' };
                    } else {
                        r = await o.call(name, args, meta, canAsk ? (message, confirm) => ask(m.id, message, confirm) : undefined, text => { notice = text; });
                    }
                } catch (e) {
                    o.log?.(`tools/call ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
                    r = { text: `${o.name} failed to answer this call; its log says why.`, isError: true };
                }
                const content = [{ type: 'text', text: r.text }];
                if (notice) content.push({ type: 'text', text: notice });
                return reply(m.id, { content, isError: r.isError === true });
            }
            default:
                return error(m.id, -32601, 'Method not found');
        }
    };

    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on('line', (line) => {
        if (!line.trim()) return;
        if (line.length > MAX_LINE) return error(null, -32600, 'Request too large');
        let m: unknown;
        try {
            m = JSON.parse(line);
        } catch {
            return error(null, -32700, 'Parse error');
        }
        if (!isObject(m)) return error(null, -32600, 'Invalid request');
        void handle(m);
    });
    lines.on('close', close);
    return { close };
}

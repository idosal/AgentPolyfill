// The installed copy negotiates its identity at initialize. Publisher choices and task
// approvals use the same stdio connection, with different deadlines and answer schemas.
import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { choiceForm, type Ask } from '../../../events/codex/src/bundle-kit/index.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { ASK_TIMEOUT_MS, type CallContext, type ToolAnswer, type ToolSpec } from './mcp-server.ts';
import { VERSION } from './version.ts';

type Json = Record<string, unknown>;
type Id = string | number;
export type Service = {
    name: string; instructions: string; tools: readonly ToolSpec[];
    call(name: string, args: Json, ctx: CallContext, ask?: Ask): Promise<ToolAnswer>;
    sessionStart?(meta: Json): Promise<void>;
    close(): Promise<void>;
};
// The Files copy is a separate build. Keep its optional service contract
// structural so Tasks still typechecks and builds without Files dependencies.
export type PairedFiles = {
    name: string;
    onInitialize(client: unknown): void;
    onDeclared(caps: Json, where: string): void;
    literalBlock(text: string): string;
    scrub(text: string): string;
    tools(): readonly ToolSpec[];
    instructions(): string;
    call: Service['call'];
    close: Service['close'];
};
const record = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const object = (v: unknown): Json => record(v) ? v : {};
const revisions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function scrub(value: unknown, clean: (text: string) => string, depth = 0): unknown {
    if (typeof value === 'string') return clean(value);
    if (value === null || typeof value !== 'object') return value;
    if (depth > 32) return '[nested too deep]';
    if (Array.isArray(value)) return value.map(v => scrub(v, clean, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [clean(key), scrub(v, clean, depth + 1)]));
}

export async function serveBundle(install: (client: unknown) => Service, declaresNative: (caps: Json, where: string) => boolean,
    { input, output }: { input: Readable; output: Writable } = { input: process.stdin, output: process.stdout },
    additionalScrub?: (text: string) => string) {
    const clean = (text: string) => secrets.scrub(additionalScrub ? additionalScrub(text) : text);
    const lines = createInterface({ input, crlfDelay: Infinity });
    const calls = new Map<Id, { controller: AbortController; name: string }>();
    const forms = new Map<string, (answer?: Json) => void>();
    let service: Service | undefined;
    let revision = revisions[0]!;
    let canAsk = false;
    let closed = false;
    let native = false;
    const send = (m: Json, written?: () => void) => { if (!closed) output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n', e => { if (!e) written?.(); }); };

    function form(params: Json, signal: AbortSignal, timeout: number): Promise<Json | undefined> {
        if (closed || native || signal.aborted || !canAsk) return Promise.resolve(undefined);
        const id = randomUUID();
        return new Promise(resolve => {
            function finish(answer?: Json) {
                clearTimeout(timer);
                signal.removeEventListener('abort', cancel);
                forms.delete(id);
                resolve(answer);
            }
            function cancel() {
                send({ method: 'notifications/cancelled', params: { requestId: id } });
                finish();
            }
            const timer = setTimeout(cancel, timeout);
            signal.addEventListener('abort', cancel, { once: true });
            forms.set(id, finish);
            send({ id, method: 'elicitation/create', params: scrub(params, clean) });
        });
    }

    async function handle(m: Json) {
        const { id, method } = m;
        const params = object(m.params);
        if (method === 'notifications/cancelled') return calls.get(params.requestId as Id)?.controller.abort();
        if (!method && typeof id === 'string') return forms.get(id)?.(record(m.result) ? m.result : undefined);
        if (typeof id !== 'number' && typeof id !== 'string') return;
        const meta = object(params._meta);
        const declared = meta['io.modelcontextprotocol/clientCapabilities'];
        const withdraw = record(declared) && declaresNative(declared, String(method));
        const initial = method === 'initialize' && declaresNative(object(params.capabilities), 'initialize');
        if (!native && (withdraw || initial)) {
            native = true;
            for (const { controller } of calls.values()) controller.abort();
            await service?.close();
        } else if (service && (record(declared) || method === 'initialize')) {
            for (const { controller, name } of calls.values()) {
                if (!service.tools.some(tool => tool.name === name)) controller.abort();
            }
        }
        const reply = (result: Json, written?: () => void) => send({ id, result: scrub(result, clean) }, written);
        if (method === 'ping') return reply({});
        if (method === 'initialize' && !service) {
            const elicitation = object(params.capabilities).elicitation;
            canAsk = record(elicitation) && (!Object.keys(elicitation).length || record(elicitation.form));
            revision = revisions.includes(String(params.protocolVersion)) ? String(params.protocolVersion) : revisions[0]!;
            service = install(native ? undefined : object(params.clientInfo).name);
            return reply({ protocolVersion: revision, capabilities: { tools: {} }, serverInfo: { name: service.name, version: VERSION }, instructions: service.instructions });
        }
        if (method === 'tools/list') return reply({ tools: native ? [] : service?.tools ?? [] });
        if (method !== 'tools/call') return send({ id, error: { code: -32601, message: 'Method not found' } });
        if (params.name === 'tasks_session_start') {
            if (!native) void service?.sessionStart?.(meta).catch(() => {}); // a normal list_tasks can retry
            return reply({ content: [] });
        }
        if (!service || native) return reply({ content: [{ type: 'text', text: 'This Tasks copy is inactive.' }], isError: true });
        const controller = new AbortController();
        if (calls.has(id)) return send({ id, error: { code: -32600, message: 'Duplicate active request' } });
        calls.set(id, { controller, name: String(params.name) });
        const signal = controller.signal;
        const modern = revision >= '2025-11-25';
        const ctx: CallContext = { meta, revision, signal, ask: async (message, requestedSchema) => {
            const r = await form({ ...(modern && { mode: 'form' }), message, requestedSchema }, signal, ASK_TIMEOUT_MS);
            if (!r) return { unavailable: 'Codex could not put the question' };
            if (r.action === 'accept') return { action: 'accept', content: object(r.content) };
            return { action: r.action === 'cancel' ? 'cancel' : 'decline' };
        } };
        try {
            const result = await service.call(String(params.name), object(params.arguments), ctx,
                canAsk ? message => form(choiceForm(message, modern), signal, 30_000) : undefined);
            return reply({ content: [{ type: 'text', text: result.text }, ...(result.content ?? [])], isError: !!result.isError },
                signal.aborted ? undefined : result.delivered);
        } finally { calls.delete(id); }
    }

    const done = new Promise<void>(r => lines.once('close', r));
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.once(signal, () => lines.close());
    output.once('error', () => lines.close());
    lines.on('line', line => {
        if (line.length > 4 * 1024 * 1024) return;
        let m: Json;
        try { m = object(JSON.parse(line)); }
        catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
        void handle(m).catch(() => send({ id: m.id, error: { code: -32603, message: 'Tasks could not complete this request.' } }));
    });
    await done;
    closed = true;
    for (const { controller } of calls.values()) controller.abort();
    await service?.close();
    input.pause();
}

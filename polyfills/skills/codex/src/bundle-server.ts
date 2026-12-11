// Codex asks two different questions on this connection. Enabling a publisher
// uses the kit's form. Loading its skill uses the shared Skills app's decision.
import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { createInterface } from 'node:readline';
import { choiceForm, type Ask as BundleAsk } from '../../../events/codex/src/bundle-kit/index.ts';
import type { Ask, Decision, ToolAnswer } from './app.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { VERSION } from './version.ts';

type Json = Record<string, unknown>;
type Id = string | number;
export type BundleService = {
    name: string; instructions: string; endAfterList?: boolean; tools: readonly { name: string; inputSchema: object }[];
    call(tool: string, args: Json, meta: Json, bundleAsk: BundleAsk | undefined, skillAsk: Ask): Promise<ToolAnswer & { notice?: string }>;
    close(): void | Promise<void>;
};

const record = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const object = (v: unknown): Json => record(v) ? v : {};
const revisions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const titles = { no: 'Do not load it', show: 'Show me its SKILL.md first', load: 'Load it' };

export async function serveBundle(install: (client: unknown, caps: Json) => Promise<BundleService>,
    { input, output, keepOpenAfterList }: { input: Readable; output: Writable; keepOpenAfterList?: boolean } = { input: process.stdin, output: process.stdout }) {
    const lines = createInterface({ input, crlfDelay: Infinity });
    const calls = new Map<Id, AbortController>();
    const forms = new Map<string, (answer?: Json) => void>();
    let service: Promise<BundleService> | undefined;
    let revision = revisions[0];
    let canAsk = false;
    let closed = false;
    const send = (message: Json) => {
        if (!closed) output.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    };

    function form(params: Json, signal: AbortSignal, timeout: number): Promise<Json | undefined> {
        if (closed || signal.aborted || !canAsk) return Promise.resolve(undefined);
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
            send({ id, method: 'elicitation/create', params });
        });
    }

    async function handle(message: Json) {
        const { method, id } = message;
        const params = object(message.params);
        if (method === 'notifications/cancelled') return calls.get(params.requestId as Id)?.abort();
        if (!method && typeof id === 'string') return forms.get(id)?.(message.result ? object(message.result) : undefined);
        if (typeof id !== 'number' && typeof id !== 'string') return;
        const reply = (result: Json) => send({ id, result });
        if (method === 'ping') return reply({});
        if (method === 'initialize' && !service) {
            const caps = object(params.capabilities);
            const elicitation = caps.elicitation;
            canAsk = record(elicitation) && (!Object.keys(elicitation).length || record(elicitation.form));
            revision = revisions.includes(String(params.protocolVersion)) ? String(params.protocolVersion) : revisions[0];
            service = install(object(params.clientInfo).name, caps);
            const { name, instructions } = await service;
            return reply({ protocolVersion: revision, capabilities: { tools: {} }, serverInfo: { name, version: VERSION }, instructions });
        }
        if (method === 'tools/list') {
            const active = await service;
            reply({ tools: active?.tools ?? [] });
            if (active?.endAfterList && !keepOpenAfterList) lines.close();
            return;
        }
        if (method !== 'tools/call' || !service) return send({ id, error: { code: -32601, message: 'Method not found' } });
        const controller = new AbortController();
        calls.set(id, controller);
        try {
            const active = await service;
            if (closed || controller.signal.aborted) return;
            const modern = revision >= '2025-11-25';
            const ask: Ask = async (message, choices) => {
                const decision = { type: 'string', title: 'Your answer', ...(modern ?
                    { oneOf: choices.map(c => ({ const: c, title: titles[c] })) } :
                    { enum: choices, enumNames: choices.map(c => titles[c]) }) };
                const r = await form({ ...(modern && { mode: 'form' }), message, requestedSchema: {
                    type: 'object', properties: { decision }, required: ['decision']
                } }, controller.signal, 9 * 60_000);
                if (!r) return { unavailable: 'Codex could not put the question' };
                const value = object(r.content).decision as Decision;
                return { decision: r.action === 'accept' && choices.includes(value) ? value : 'no' };
            };
            const answer = await active.call(String(params.name), object(params.arguments), object(params._meta),
                canAsk ? (message, confirm) => form(choiceForm(message, modern, confirm), controller.signal, 30_000) : undefined, ask);
            const content = [{ type: 'text', text: secrets.scrub(answer.text) }];
            if (answer.notice) content.push({ type: 'text', text: answer.notice });
            if (!controller.signal.aborted) reply({ content, isError: !!answer.isError });
        } finally { calls.delete(id); }
    }

    const done = new Promise<void>(resolve => lines.once('close', resolve));
    process.once('SIGTERM', () => lines.close());
    output.on('error', () => lines.close());
    lines.on('line', line => {
        if (line.length > 4 * 1024 * 1024) return;
        let m: Json;
        try { m = object(JSON.parse(line)); }
        catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
        void handle(m).catch(() => send({ id: m.id, error: { code: -32603, message: 'Skills could not complete the request.' } }));
    });
    await done;
    closed = true;
    for (const controller of calls.values()) controller.abort();
    await (await service)?.close();
    input.pause();
}

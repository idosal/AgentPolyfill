// The Files transport owns the transfer form and all tool replies. The copy additionally selects
// its client at initialize and routes replies to the kit's short-lived setup form.
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { choiceForm, type Ask } from '../../../events/codex/src/bundle-kit/index.ts';
import { serve, type ServeOptions } from './mcp-server.ts';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** The setup form has a shorter deadline than a transfer and preserves Codex's reason for a dismissal. */
function bundleQuestion(caps: Json, revision: string, signal: AbortSignal, waiting: Map<string, (m: Json) => void>, send: (m: Json) => void): Ask | undefined {
    const forms = caps.elicitation;
    if (!object(forms) || (Object.keys(forms).length && !object(forms.form))) return;
    return message => new Promise(resolve => {
        if (signal.aborted) return resolve(undefined);
        const id = randomUUID();
        const finish = (result?: Json) => {
            clearTimeout(timer);
            waiting.delete(id);
            signal.removeEventListener('abort', cancel);
            resolve(result);
        };
        const cancel = () => {
            send({ method: 'notifications/cancelled', params: { requestId: id } });
            finish();
        };
        const timer = setTimeout(cancel, 30000);
        signal.addEventListener('abort', cancel, { once: true });
        waiting.set(id, m => finish(object(m.result) ? m.result : undefined));
        send({ id, method: 'elicitation/create', params: choiceForm(message, revision >= '2025-11-25') });
    });
}

export type BundleServer = Omit<ServeOptions, 'call'> & {
    onInitialize(client: unknown): void;
    call(name: string, args: Json, ctx: Parameters<ServeOptions['call']>[2], askChoice?: Ask): ReturnType<ServeOptions['call']>;
};

export async function serveBundle(o: BundleServer) {
    const input = new PassThrough();
    const forms = new Map<string, (reply: Json) => void>();
    const inFlight = new Set<string | number>();
    const incomingCalls: (string | number)[] = [];

    let capabilities: Json | undefined;
    const closed = serve({
        ...o, input, get name() { return o.name; },
        async call(name, args, ctx) {
            const id = incomingCalls.shift()!;
            inFlight.add(id);
            const signal = ctx.signal!;
            const ask = bundleQuestion(capabilities ?? {}, ctx.revision, signal, forms,
                m => o.output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'));
            try { return await o.call(name, args, ctx, ask); }
            finally { inFlight.delete(id); }
        }
    });
    const lines = createInterface({ input: o.input, crlfDelay: Infinity });
    lines.on('line', line => {
        let message;
        try { message = JSON.parse(line); } catch { /* The Files transport answers malformed input. */ }
        if (!capabilities && message?.method === 'initialize') {
            capabilities = object(message.params?.capabilities) ? message.params.capabilities : {};
            o.onInitialize(message.params?.clientInfo?.name);
        } else if (message?.method === undefined && forms.has(message?.id)) {
            forms.get(message.id)!(message);
            return;
        } else if (message?.method === 'tools/call' && (typeof message.id === 'number' || typeof message.id === 'string')) {
            incomingCalls.push(message.id);
        }
        input.write(line + '\n');
    });
    lines.once('close', () => {
        for (const requestId of inFlight) {
            input.write(JSON.stringify({ method: 'notifications/cancelled', params: { requestId } }) + '\n');
        }
        input.end();
    });
    await closed;
}

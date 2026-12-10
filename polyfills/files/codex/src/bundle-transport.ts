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
    keepOpenAfterList?: boolean;
    onInitialize(client: unknown): void;
    call(name: string, args: Json, ctx: Parameters<ServeOptions['call']>[2], askChoice?: Ask): ReturnType<ServeOptions['call']>;
};

// During an account election the kit handles client requests itself and replays
// the presence of an extension. Files also needs its download and upload fields.
function observeStartupDeclarations(declared: ServeOptions['onDeclared']) {
    const copy = new PassThrough();
    const lines = createInterface({ input: copy, crlfDelay: Infinity });
    lines.on('line', line => {
        if (line.length > 4 * 1024 * 1024) return;
        let m;
        try { m = JSON.parse(line); } catch { return; }
        if (typeof m?.method !== 'string') return;
        if (m.method === 'initialize' && object(m.params?.capabilities)) declared(m.params.capabilities, m.method);
        const caps = m.params?._meta?.['io.modelcontextprotocol/clientCapabilities'];
        if (object(caps)) declared(caps, m.method);
    });
    const capture = (chunk: Buffer | string) => copy.write(chunk);
    process.stdin.on('data', capture);
    return () => { process.stdin.off('data', capture); copy.end(); };
}

export async function serveBundle(o: BundleServer) {
    const input = new PassThrough();
    const forms = new Map<string, (reply: Json) => void>();
    let finishStartup = o.keepOpenAfterList ? observeStartupDeclarations(o.onDeclared) : undefined;

    let capabilities: Json | undefined;
    const closed = serve({
        ...o, input, get name() { return o.name; },
        tools() {
            finishStartup?.();
            finishStartup = undefined;
            return o.tools();
        },
        async call(name, args, ctx) {
            const signal = ctx.signal!;
            const ask = bundleQuestion(capabilities ?? {}, ctx.revision, signal, forms,
                m => o.output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'));
            return o.call(name, args, ctx, ask);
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
        }
        input.write(line + '\n');
    });
    lines.once('close', () => input.end());
    await closed;
    finishStartup?.();
}

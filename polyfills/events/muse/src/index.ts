// Cloudflare Worker entrypoint for MCP Events (SEP-3415) on Muse.
//
// Endpoints:
//   GET    /healthz                                 liveness check
//   GET    /.well-known/mcp-webhook-receiver.json   SEP-3415 receiver discovery
//   POST   /hooks/<hookId>                          signed MCP Events webhook deliveries & verification challenges
//   GET    /wake?wait=0..20                         public opt-in signal for the Muse hook (no event contents)
//   POST   /mcp                                     Muse Streamable HTTP MCP server (READER_KEY)
//   POST   /oauth/start                             start OAuth 2.1 + PKCE login for an upstream server (ADMIN_KEY)
//   GET    /oauth/callback                          OAuth 2.1 redirect callback
//   GET    /admin/servers                           list effective upstream servers without tokens (ADMIN_KEY)
//   GET    /admin/traces                            list recent redacted delivery traces (ADMIN_KEY)
//   DELETE /admin/servers/<name>                    remove an OAuth server and retire its watches (ADMIN_KEY)
//   POST   /admin/delivery/retry                    clear held flag and retry current wake batch (ADMIN_KEY)
//   POST   /admin/delivery/accept                   acknowledge exact held wake batch and resume (ADMIN_KEY)

import { sameText } from './crypto.ts';
import { canOfferMuseWake, type HubEnv } from './hub.ts';

export { MuseEventsHub } from './hub.ts';

const HOOK_RE = /^[0-9a-f]{32}$/;
const MAX_HOOK_BYTES = 256 * 1024;

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }
    });
}

async function readBytesCapped(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!request.body) return new Uint8Array(new ArrayBuffer(0));
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const merged = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
    }
    return merged;
}

async function authorize(request: Request, env: HubEnv, secretName: 'READER_KEY' | 'ADMIN_KEY'): Promise<Response | null> {
    const originHeader = request.headers.get('origin');
    const allowedOrigin = env.READER_ORIGIN?.trim();
    if (originHeader !== null && (!allowedOrigin || originHeader !== allowedOrigin)) {
        return new Response(null, { status: 403, headers: { 'cache-control': 'no-store' } });
    }
    const key = env[secretName]?.trim();
    if (!key || key.length < 32) {
        return json(503, { error: `${secretName} secret is not configured. Run \`npm run setup\`.` });
    }
    const otherKey = secretName === 'ADMIN_KEY' ? env.READER_KEY : env.ADMIN_KEY;
    if (key === otherKey?.trim()) return json(503, { error: 'Configure distinct reader and admin keys.' });
    const auth = request.headers.get('authorization') ?? '';
    if (!(await sameText(auth, 'Bearer ' + key))) {
        return new Response(null, {
            status: 401,
            headers: { 'www-authenticate': 'Bearer', 'cache-control': 'no-store' }
        });
    }
    return null;
}

async function readWakeDbSignal(db: D1Database): Promise<string | null> {
    try {
        const row = await db.prepare('SELECT signal FROM wake_state WHERE id = 1').first<{ signal: string | null }>();
        return typeof row?.signal === 'string' ? row.signal : null;
    } catch (err) {
        if (err instanceof Error && /no such table/i.test(err.message)) return null;
        throw err;
    }
}

export default {
    async fetch(request: Request, env: HubEnv, ctx: ExecutionContext): Promise<Response> {
        const url = new URL(request.url);
        const off = env.MCP_EVENTS_OFF === '1';

        if (url.pathname === '/healthz' && request.method === 'GET') {
            return json(200, { ok: true, off });
        }

        if (url.pathname === '/.well-known/mcp-webhook-receiver.json' && request.method === 'GET') {
            return json(200, { receivers: ['/hooks/'] });
        }

        if (url.pathname === '/wake') {
            if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
            if (!canOfferMuseWake(env)) {
                return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
            }
            const rawWait = url.searchParams.get('wait') ?? '0';
            if (!/^(?:[0-9]|1[0-9]|20)$/.test(rawWait)) {
                return json(400, { error: 'wait must be an integer between 0 and 20 seconds.' });
            }
            if (env.WAKE_DB || env.WAKE_KV) {
                const signal = env.WAKE_DB
                    ? await readWakeDbSignal(env.WAKE_DB)
                    : await env.WAKE_KV!.get('wake_signal');
                const headers = { 'cache-control': 'no-store' };
                if (!signal || !HOOK_RE.test(signal)) return new Response(null, { status: 204, headers });
                const stub = env.HUB.get(env.HUB.idFromName('default'));
                ctx.waitUntil(stub.markWakeDelivered(signal));
                return Response.json({ signal }, { headers });
            }
            return env.HUB.get(env.HUB.idFromName('default')).fetch(request, { signal: request.signal });
        }

        if (url.pathname.startsWith('/hooks/')) {
            if (off) return json(503, { error: 'MCP Events is standing down (MCP_EVENTS_OFF=1).' });
            if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
            const hookId = url.pathname.slice('/hooks/'.length);
            if (!HOOK_RE.test(hookId)) return json(404, { error: 'Not found' });
            const rawLen = request.headers.get('content-length');
            if (rawLen !== null && Number(rawLen) > MAX_HOOK_BYTES) {
                return json(413, { error: 'Payload too large' });
            }
            const bytes = await readBytesCapped(request, MAX_HOOK_BYTES);
            if (bytes === null) {
                return json(413, { error: 'Payload too large' });
            }
            const stub = env.HUB.get(env.HUB.idFromName('default'));
            return stub.fetch(new Request(request.url, { method: 'POST', headers: request.headers, body: bytes }));
        }

        if (url.pathname === '/oauth/callback') {
            if (off) return json(503, { error: 'MCP Events is standing down (MCP_EVENTS_OFF=1).' });
            if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
            const stub = env.HUB.get(env.HUB.idFromName('default'));
            return stub.fetch(request);
        }

        if (url.pathname === '/mcp') {
            const denied = await authorize(request, env, 'READER_KEY');
            if (denied) return denied;
            if (request.method !== 'POST') {
                return new Response(null, { status: 405, headers: { allow: 'POST', 'cache-control': 'no-store' } });
            }
            const stub = env.HUB.get(env.HUB.idFromName('default'));
            return stub.fetch(request);
        }

        const isAdminRoute =
            url.pathname === '/oauth/start' ||
            url.pathname === '/admin/servers' ||
            url.pathname === '/admin/traces' ||
            url.pathname.startsWith('/admin/servers/') ||
            url.pathname === '/admin/delivery/retry' ||
            url.pathname === '/admin/delivery/accept';

        if (isAdminRoute) {
            const denied = await authorize(request, env, 'ADMIN_KEY');
            if (denied) return denied;
            if (off && url.pathname === '/oauth/start') {
                return json(503, { error: 'MCP Events is standing down (MCP_EVENTS_OFF=1).' });
            }
            const expectedMethod =
                url.pathname === '/admin/servers' || url.pathname === '/admin/traces'
                    ? 'GET'
                    : url.pathname.startsWith('/admin/servers/')
                        ? 'DELETE'
                        : 'POST';
            if (request.method !== expectedMethod) {
                return new Response(null, { status: 405, headers: { allow: expectedMethod, 'cache-control': 'no-store' } });
            }
            const stub = env.HUB.get(env.HUB.idFromName('default'));
            return stub.fetch(request);
        }

        return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
    }
} satisfies ExportedHandler<HubEnv>;

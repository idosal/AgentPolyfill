import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const wranglerBin = join(workerRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');

async function freePort(): Promise<number> {
    const srv = createServer();
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const port = (srv.address() as { port: number }).port;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    return port;
}

async function until(fn: () => boolean | Promise<boolean>, timeoutMs = 15_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await fn())) {
        if (Date.now() >= deadline) throw new Error('Timed out waiting for condition');
        await sleep(30);
    }
}

function gate() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { promise, open };
}

function signWebhook(secret: string, id: string, timestamp: string | number, body: string | Buffer): string {
    const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
    const mac = createHmac('sha256', key);
    mac.update(`${id}.${timestamp}.`);
    mac.update(body);
    return 'v1,' + mac.digest('base64');
}

function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

type MockModernUpstream = {
    url: string;
    subscriptions: Array<{ id: string; url: string; secret: string; name: string; args: Record<string, unknown> }>;
    unsubscribed: string[];
    pollEvents: Array<{ eventId: string; name: string; timestamp: string; data: Record<string, unknown> }>;
    pollCursorsSeen: Array<string | null>;
    discoveries: number;
    expireSessionOnNextPoll: boolean;
    beforePoll?: (cursor: string | null) => Promise<void>;
    clearCursorOnNextPoll: boolean;
    failPollWithForbidden: boolean;
    failUnsubWithHeaderMismatchOnce: boolean;
    redirectNext: boolean;
    sendWebhook: (
        subIndex: number,
        payload: Record<string, unknown>,
        opts?: { deliveryId?: string; secret?: string; timestamp?: string | number }
    ) => Promise<Response>;
    close: () => Promise<void>;
};

/**
 * Modern-only MCP 2026-07-28 upstream mock:
 * - Rejects legacy `initialize`
 * - Requires `server/discover`, `Mcp-Method`, `MCP-Protocol-Version`, `_meta` envelope, and `Mcp-Name`/`Mcp-Param-*`
 * - Honors the client-supplied poll cursor rather than maintaining server-side cursor state
 */
async function startModernUpstream(beforeFirstSubscribe?: () => Promise<void>): Promise<MockModernUpstream> {
    const subscriptions: MockModernUpstream['subscriptions'] = [];
    const unsubscribed: string[] = [];
    const pollEvents: MockModernUpstream['pollEvents'] = [];
    const pollCursorsSeen: Array<string | null> = [];
    let unsubHeaderVersion = 1;

    const state: Omit<MockModernUpstream, 'url' | 'sendWebhook' | 'close'> = {
        subscriptions,
        unsubscribed,
        pollEvents,
        pollCursorsSeen,
        discoveries: 0,
        expireSessionOnNextPoll: false,
        clearCursorOnNextPoll: false,
        failPollWithForbidden: false,
        failUnsubWithHeaderMismatchOnce: false,
        redirectNext: false
    };

    const srv = createServer(async (req: IncomingMessage, res: ServerResponse) => {
        if (state.redirectNext) {
            state.redirectNext = false;
            res.writeHead(302, { location: 'https://evil.example/steal' }).end();
            return;
        }
        const raw = await readBody(req);
        const msg = JSON.parse(raw) as { id?: number; method: string; params?: Record<string, unknown> };
        const reply = (result: unknown) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
        };
        const replyErr = (code: number, message: string, httpStatus = 200) => {
            res.writeHead(httpStatus, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code, message } }));
        };

        // Strict modern 2026-07-28 assertions: reject legacy initialize & require Mcp-Method + _meta.
        if (msg.method === 'initialize') {
            return replyErr(-32601, 'Legacy initialize is not supported by this 2026-07-28 server', 400);
        }
        assert.equal(req.headers['mcp-method'], msg.method, '2026-07-28 requests must send Mcp-Method header');
        assert.equal(req.headers['mcp-protocol-version'], '2026-07-28', '2026-07-28 requests must send MCP-Protocol-Version');
        const meta = msg.params?._meta as Record<string, unknown> | undefined;
        assert.equal(meta?.['io.modelcontextprotocol/protocolVersion'], '2026-07-28', 'must include _meta protocolVersion');

        if (msg.method === 'server/discover') {
            state.discoveries++;
            res.setHeader('mcp-session-id', 'fixture-session-' + state.discoveries);
            return reply({
                protocolVersion: '2026-07-28',
                capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } },
                serverInfo: { name: 'mock-modern-upstream', version: '1.0.0' }
            });
        }
        if (msg.method === 'events/list') {
            return reply({
                events: [
                    {
                        name: 'deploy.finished',
                        description: 'Fired when a deploy finishes',
                        delivery: ['webhook'],
                        inputSchema: {
                            type: 'object',
                            properties: {
                                env: { type: 'string', 'x-mcp-header': unsubHeaderVersion === 1 ? 'Env' : 'Environment' }
                            }
                        }
                    },
                    {
                        name: 'demo.button',
                        description: 'Button press',
                        delivery: ['poll'],
                        inputSchema: { type: 'object', properties: { channel: { type: 'string', 'x-mcp-header': 'Channel' } } }
                    }
                ]
            });
        }
        if (msg.method === 'events/subscribe') {
            const p = msg.params as { name: string; arguments: Record<string, unknown>; delivery: { url: string; secret: string } };
            assert.equal(req.headers['mcp-name'], p.name);
            const expectedHeader = unsubHeaderVersion === 1 ? 'mcp-param-env' : 'mcp-param-environment';
            assert.equal(req.headers[expectedHeader], String(p.arguments.env));
            const challenge = 'chal_' + randomBytes(8).toString('hex');
            const body = JSON.stringify({ type: 'verification', challenge });
            const ts = Math.floor(Date.now() / 1000);
            const deliveryId = 'msg_verify_' + randomBytes(4).toString('hex');
            const verifyRes = await fetch(p.delivery.url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'webhook-id': deliveryId,
                    'webhook-timestamp': String(ts),
                    'webhook-signature': signWebhook(p.delivery.secret, deliveryId, ts, body)
                },
                body
            });
            assert.equal(verifyRes.status, 200, 'verification challenge must return 200');
            const echoed = (await verifyRes.json()) as { challenge?: string };
            assert.equal(echoed.challenge, challenge, 'verification challenge must echo exact challenge');
            const id = 'sub_' + (subscriptions.length + 1);
            subscriptions.push({ id, url: p.delivery.url, secret: p.delivery.secret, name: p.name, args: p.arguments });
            if (subscriptions.length === 1) await beforeFirstSubscribe?.();
            return reply({ id, cursor: 'c0', refreshBefore: new Date(Date.now() + 3600_000).toISOString() });
        }
        if (msg.method === 'events/unsubscribe') {
            if (state.failUnsubWithHeaderMismatchOnce) {
                state.failUnsubWithHeaderMismatchOnce = false;
                unsubHeaderVersion = 2;
                return replyErr(-32020, 'Header mismatch: Environment header required', 400);
            }
            const p = msg.params as { arguments?: Record<string, unknown>; delivery: { url: string } };
            if (unsubHeaderVersion === 2 && p.arguments?.env) {
                assert.equal(req.headers['mcp-param-environment'], String(p.arguments.env));
            }
            unsubscribed.push(p.delivery.url);
            return reply({});
        }
        if (msg.method === 'events/poll') {
            const p = msg.params as { name: string; arguments: Record<string, unknown>; cursor: string | null };
            assert.equal(req.headers['mcp-name'], p.name);
            assert.equal(req.headers['mcp-param-channel'], String(p.arguments.channel));
            pollCursorsSeen.push(p.cursor ?? null);
            if (state.expireSessionOnNextPoll) {
                state.expireSessionOnNextPoll = false;
                return res.writeHead(404).end();
            }
            await state.beforePoll?.(p.cursor);
            if (state.failPollWithForbidden) {
                return replyErr(-32024, 'Forbidden by upstream', 403);
            }
            const startIdx = typeof p.cursor === 'string' && p.cursor.startsWith('p') ? Number(p.cursor.slice(1)) : 0;
            const batch = pollEvents.slice(startIdx);
            if (state.clearCursorOnNextPoll) {
                state.clearCursorOnNextPoll = false;
                return reply({ events: batch, cursor: null, nextPollMs: 60 });
            }
            return reply({ events: batch, cursor: 'p' + pollEvents.length, nextPollMs: 60 });
        }
        return replyErr(-32601, 'Unknown method', 400);
    });
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const port = (srv.address() as { port: number }).port;

    return {
        ...state,
        get discoveries() { return state.discoveries; },
        get expireSessionOnNextPoll() { return state.expireSessionOnNextPoll; },
        set expireSessionOnNextPoll(v: boolean) { state.expireSessionOnNextPoll = v; },
        set beforePoll(v: MockModernUpstream['beforePoll']) { state.beforePoll = v; },
        get clearCursorOnNextPoll() { return state.clearCursorOnNextPoll; },
        set clearCursorOnNextPoll(v: boolean) { state.clearCursorOnNextPoll = v; },
        get failPollWithForbidden() { return state.failPollWithForbidden; },
        set failPollWithForbidden(v: boolean) { state.failPollWithForbidden = v; },
        get failUnsubWithHeaderMismatchOnce() { return state.failUnsubWithHeaderMismatchOnce; },
        set failUnsubWithHeaderMismatchOnce(v: boolean) { state.failUnsubWithHeaderMismatchOnce = v; },
        get redirectNext() { return state.redirectNext; },
        set redirectNext(v: boolean) { state.redirectNext = v; },
        url: `http://127.0.0.1:${port}/mcp`,
        async sendWebhook(subIndex, payload, opts = {}) {
            const sub = subscriptions[subIndex]!;
            const body = JSON.stringify(payload);
            const ts = opts.timestamp ?? Math.floor(Date.now() / 1000);
            const id = opts.deliveryId ?? 'msg_' + randomBytes(6).toString('hex');
            const secret = opts.secret ?? sub.secret;
            return fetch(sub.url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'webhook-id': id,
                    'webhook-timestamp': String(ts),
                    'webhook-signature': signWebhook(secret, id, ts, body),
                    'x-mcp-subscription-id': sub.id
                },
                body
            });
        },
        close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
    };
}

/** Pre-standard (legacy `initialize` + top-level `events` capability) mock upstream. */
async function startPreStandardUpstream(): Promise<{ url: string; close: () => Promise<void> }> {
    const srv = createServer(async (req, res) => {
        const msg = JSON.parse(await readBody(req)) as { id?: number; method: string };
        if (msg.method === 'notifications/initialized') {
            res.writeHead(202).end();
            return;
        }
        if (msg.method === 'server/discover') {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }));
            return;
        }
        if (msg.method === 'initialize') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                    protocolVersion: '2025-11-25',
                    capabilities: { events: {} },
                    serverInfo: { name: 'pre-standard', version: '0.1.0' }
                }
            }));
            return;
        }
        if (msg.method === 'events/list') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { events: [{ name: 'legacy.ping', delivery: ['poll'] }] } }));
            return;
        }
        res.writeHead(400).end();
    });
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const port = (srv.address() as { port: number }).port;
    return {
        url: `http://127.0.0.1:${port}/mcp`,
        close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
    };
}

/** Mock OAuth 2.1 + MCP Events server for testing PKCE login, scope enforcement, revocation reporting, and refresh rotation. */
async function startMockOAuthServer(beforeExchange?: () => Promise<void>) {
    const revokedTokens: string[] = [];
    let advertiseRevocation = true;
    let grantScope = 'orchestration:read';
    let expiresIn = 1;
    let activeToken = 'tok_initial_1';
    let refreshCount = 0;
    let expireOnPoll = false;
    const refreshTokensSeen: string[] = [];
    const mcpAuthHeadersSeen: string[] = [];

    const srv = createServer(async (req, res) => {
        const u = new URL(req.url ?? '/', `http://${req.headers.host}`);
        const origin = `http://${req.headers.host}`;
        if (u.pathname === '/.well-known/oauth-protected-resource') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin] }));
            return;
        }
        if (u.pathname === '/.well-known/oauth-authorization-server') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
                issuer: origin,
                authorization_endpoint: `${origin}/authorize`,
                token_endpoint: `${origin}/token`,
                registration_endpoint: `${origin}/register`,
                ...(advertiseRevocation ? { revocation_endpoint: `${origin}/revoke` } : {})
            }));
            return;
        }
        if (u.pathname === '/register') {
            await readBody(req);
            res.writeHead(201, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ client_id: 'dyn_client_1' }));
            return;
        }
        if (u.pathname === '/token') {
            const form = new URLSearchParams(await readBody(req));
            const grant = form.get('grant_type');
            if (grant === 'authorization_code') {
                assert.match(form.get('code_verifier') ?? '', /^[A-Za-z0-9_-]{43}$/);
                assert.equal(form.get('resource'), origin + '/mcp');
                await beforeExchange?.();
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({
                    access_token: activeToken,
                    refresh_token: 'ref_initial_1',
                    expires_in: expiresIn,
                    scope: grantScope
                }));
                return;
            }
            if (grant === 'refresh_token') {
                refreshTokensSeen.push(form.get('refresh_token') ?? '');
                refreshCount++;
                activeToken = `tok_refreshed_${refreshCount}`;
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({
                    access_token: activeToken,
                    refresh_token: `ref_rotated_${refreshCount}`,
                    expires_in: 3600,
                    scope: 'orchestration:read'
                }));
                return;
            }
            res.writeHead(400).end();
            return;
        }
        if (u.pathname === '/revoke') {
            const form = new URLSearchParams(await readBody(req));
            const tok = form.get('token');
            if (tok) revokedTokens.push(tok);
            res.writeHead(200).end();
            return;
        }
        if (u.pathname === '/mcp') {
            const auth = req.headers.authorization ?? '';
            mcpAuthHeadersSeen.push(auth);
            const msg = JSON.parse(await readBody(req)) as { id?: number; method: string };
            if (expireOnPoll && msg.method === 'events/poll') {
                expireOnPoll = false;
                activeToken = 'expired-on-poll';
            }
            if (auth !== `Bearer ${activeToken}`) {
                res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({
                    jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Token expired' }
                }));
                return;
            }
            const reply = (result: unknown) => {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
            };
            if (msg.method === 'server/discover') {
                return reply({
                    protocolVersion: '2026-07-28',
                    capabilities: { extensions: { 'io.modelcontextprotocol/events': {} } }
                });
            }
            if (msg.method === 'events/list') {
                return reply({ events: [
                    { name: 'thread.run_settled', delivery: ['webhook', 'poll'] },
                    { name: 'thread.poll_only', delivery: ['poll'] }
                ] });
            }
            if (msg.method === 'events/poll') {
                return reply({ events: [], cursor: 'p0', nextPollMs: 60 });
            }
        }
        res.writeHead(404).end();
    });
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const port = (srv.address() as { port: number }).port;
    return {
        url: `http://127.0.0.1:${port}/mcp`,
        revokedTokens,
        refreshTokensSeen,
        mcpAuthHeadersSeen,
        get refreshCount() { return refreshCount; },
        expireActiveToken() { activeToken = 'expired-fixture-token'; },
        expireTokenOnNextPoll() { expireOnPoll = true; },
        setConfig(opts: { advertiseRevocation?: boolean; grantScope?: string; expiresIn?: number }) {
            if (opts.advertiseRevocation !== undefined) advertiseRevocation = opts.advertiseRevocation;
            if (opts.grantScope !== undefined) grantScope = opts.grantScope;
            if (opts.expiresIn !== undefined) expiresIn = opts.expiresIn;
        },
        close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
    };
}

async function getWake(origin: string, wait = 0, signal?: AbortSignal): Promise<string | null> {
    const res = await fetch(origin + (wait ? '/wake?wait=' + wait : '/wake'), { signal });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    if (res.status === 204) return null;
    assert.equal(res.status, 200);
    const body = (await res.json()) as { signal: string };
    assert.deepEqual(Object.keys(body), ['signal']);
    assert.match(body.signal, /^[0-9a-f]{32}$/);
    return body.signal;
}

async function awaitWake(origin: string, previous?: string): Promise<string> {
    let signal: string | null = null;
    await until(async () => {
        signal = await getWake(origin);
        return signal !== null && signal !== previous;
    });
    return signal!;
}

async function startWorker(vars: Record<string, string>, reuseStorage?: string, reusePort?: number, config?: string): Promise<{ origin: string; stop: () => Promise<void> }> {
    const port = reusePort ?? await freePort();
    const persist = reuseStorage ?? mkdtempSync(join(tmpdir(), 'muse-worker-test-'));
    const args = ['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', persist, '--log-level', 'error'];
    if (config) args.push('--config', config);
    for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
    const child: ChildProcess = spawn(wranglerBin, args, {
        cwd: workerRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' }
    });
    let stderr = '';
    child.stderr?.on('data', (d) => { stderr += d.toString('utf8'); });
    const origin = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
        try {
            const r = await fetch(`${origin}/healthz`);
            if (r.status === 200) break;
        } catch {
            // starting up
        }
        if (child.exitCode !== null) throw new Error(`wrangler dev exited early (${child.exitCode}): ${stderr}`);
        await sleep(150);
    }
    const r = await fetch(`${origin}/healthz`).catch(() => null);
    if (!r || r.status !== 200) {
        child.kill('SIGKILL');
        if (!reuseStorage) rmSync(persist, { recursive: true, force: true });
        throw new Error(`wrangler dev failed to start: ${stderr}`);
    }
    return {
        origin,
        async stop() {
            const stopped = once(child, 'exit');
            child.kill('SIGTERM');
            await Promise.race([stopped, sleep(3000)]);
            if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGKILL');
                await stopped;
            }
            if (!reuseStorage) rmSync(persist, { recursive: true, force: true });
        }
    };
}

async function startWakeKvFixture() {
    let signal: string | null = null;
    const writes: string[] = [];
    let beforeWrite: ((method: string) => void | Promise<void>) | undefined;
    const server = createServer(async (req, res) => {
        if (req.method === 'GET') {
            res.writeHead(signal === null ? 204 : 200).end(signal);
            return;
        }
        const method = req.method!;
        writes.push(method);
        try {
            await beforeWrite?.(method);
            signal = method === 'PUT' ? await readBody(req) : null;
            res.writeHead(204).end();
        } catch {
            res.writeHead(500).end();
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const dir = mkdtempSync(join(tmpdir(), 'muse-kv-test-'));
    const config = join(dir, 'wrangler.jsonc');
    const original = readFileSync(join(workerRoot, 'wrangler.jsonc'), 'utf8');
    writeFileSync(config, original.replace('"src/index.ts"', '"entry.mjs"'));
    writeFileSync(join(dir, 'entry.mjs'), `
        import worker, { MuseEventsHub as Hub } from ${JSON.stringify(join(workerRoot, 'src/index.ts'))};
        const call = async (method, body) => {
            const response = await fetch(${JSON.stringify(origin)}, { method, body });
            if (!response.ok) throw new Error('private KV failure details');
            return response.status === 204 ? null : response.text();
        };
        const WAKE_KV = {
            get: () => call('GET'),
            put: (_, value) => call('PUT', value),
            delete: () => call('DELETE')
        };
        export class MuseEventsHub extends Hub {
            constructor(ctx, env) { super(ctx, { ...env, WAKE_KV }); }
        }
        export default {
            fetch(request, env, ctx) {
                return worker.fetch(request, {
                    ...env, WAKE_KV,
                    get HUB() {
                        if (request.headers.has('x-test-no-hub')) throw new Error('Accessed HUB');
                        return env.HUB;
                    }
                }, ctx);
            }
        };
    `);
    return {
        config,
        writes,
        get signal() { return signal; },
        set signal(value) { signal = value; },
        set beforeWrite(value: typeof beforeWrite) { beforeWrite = value; },
        async close() {
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
            rmSync(dir, { recursive: true, force: true });
        }
    };
}

async function startWakeDbFixture() {
    let tableReady = false;
    let signal: string | null = null;
    const writes: string[] = [];
    let kvTouched = false;
    let beforeWrite: ((op: string) => Promise<void> | void) | undefined;
    const server = createServer(async (req, res) => {
        const body = await readBody(req);
        const { op, value } = JSON.parse(body || '{}') as { op: string; value?: string };
        if (op === 'KV') {
            kvTouched = true;
            res.writeHead(204).end();
            return;
        }
        if (op === 'SELECT') {
            if (!tableReady) {
                res.writeHead(400).end('D1_ERROR: no such table: wake_state');
                return;
            }
            res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ signal }));
            return;
        }
        if (op === 'CREATE') {
            try {
                await beforeWrite?.(op);
                tableReady = true;
                res.writeHead(204).end();
            } catch {
                res.writeHead(500).end();
            }
            return;
        }
        writes.push(op);
        try {
            await beforeWrite?.(op);
            signal = op === 'PUT' ? (value ?? null) : null;
            res.writeHead(204).end();
        } catch {
            res.writeHead(500).end();
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const dir = mkdtempSync(join(tmpdir(), 'muse-d1-test-'));
    const config = join(dir, 'wrangler.jsonc');
    const original = readFileSync(join(workerRoot, 'wrangler.jsonc'), 'utf8');
    writeFileSync(config, original.replace('"src/index.ts"', '"entry.mjs"'));
    writeFileSync(join(dir, 'entry.mjs'), `
        import worker, { MuseEventsHub as Hub } from ${JSON.stringify(join(workerRoot, 'src/index.ts'))};
        const call = async (op, value) => {
            const response = await fetch(${JSON.stringify(origin)}, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ op, value })
            });
            const text = await response.text();
            if (!response.ok) throw new Error(text || 'private D1 failure details');
            return text ? JSON.parse(text) : null;
        };
        const WAKE_DB = {
            prepare(sql) {
                let bound;
                const stmt = {
                    bind(value) { bound = value; return stmt; },
                    async first() {
                        const row = await call('SELECT');
                        return row?.signal === null ? null : row;
                    },
                    async run() {
                        if (/CREATE TABLE/i.test(sql)) await call('CREATE');
                        else if (/DELETE FROM/i.test(sql)) await call('DELETE');
                        else await call('PUT', bound);
                        return { success: true };
                    }
                };
                return stmt;
            }
        };
        const WAKE_KV = {
            get: () => call('KV'),
            put: () => call('KV'),
            delete: () => call('KV')
        };
        export class MuseEventsHub extends Hub {
            constructor(ctx, env) { super(ctx, { ...env, WAKE_DB, WAKE_KV }); }
        }
        export default {
            fetch(request, env, ctx) {
                return worker.fetch(request, {
                    ...env, WAKE_DB, WAKE_KV,
                    get HUB() {
                        if (request.headers.has('x-test-no-hub')) throw new Error('Accessed HUB');
                        return env.HUB;
                    }
                }, ctx);
            }
        };
    `);
    return {
        config,
        writes,
        get signal() { return signal; },
        get kvTouched() { return kvTouched; },
        set beforeWrite(value: typeof beforeWrite) { beforeWrite = value; },
        async close() {
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
            rmSync(dir, { recursive: true, force: true });
        }
    };
}

async function mcpCall(origin: string, token: string, method: string, params: Record<string, unknown> = {}) {
    const res = await fetch(`${origin}/mcp`, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { result?: unknown; error?: { code: number; message: string } };
}

async function callTool(origin: string, token: string, name: string, args: Record<string, unknown> = {}) {
    const res = await mcpCall(origin, token, 'tools/call', { name, arguments: args });
    assert.ok(!res.error, res.error?.message);
    return res.result as { isError?: boolean; content: Array<{ type: string; text: string }> };
}

describe('Cloudflare Worker Muse MCP Events polyfill', { concurrency: false }, () => {
    const readerKey = randomBytes(32).toString('hex');
    const adminKey = randomBytes(32).toString('hex');
    let upstream: MockModernUpstream;
    let oauthSrv: Awaited<ReturnType<typeof startMockOAuthServer>>;
    let worker: { origin: string; stop: () => Promise<void> };

    before(async () => {
        upstream = await startModernUpstream();
        oauthSrv = await startMockOAuthServer();
        worker = await startWorker({
            READER_KEY: readerKey,
            ADMIN_KEY: adminKey,
            MUSE_WAKE_SIGNALS: '1',
            MCP_EVENTS_PRE_STANDARD: 'off',
            WAKES_PER_HOUR: '100',
            UPSTREAM_SERVERS: JSON.stringify({
                mock: { url: upstream.url, bearer: 'upstream-secret-token' }
            }),
            NO_DEFAULT_DEMO: '1',
            MCP_EVENTS_DEV: '1',
            BATCH_MS: '40',
            WAKE_GAP_S: '1',
            MIN_POLL_MS: '60',
            RETRY_BASE_MS: '80',
            RETRY_MAX_MS: '200'
        });
    });

    after(async () => {
        await worker?.stop();
        await upstream?.close();
        await oauthSrv?.close();
    });

    async function fetchDelivery(origin: string) {
        const response = await fetch(origin + '/admin/servers', { headers: { authorization: 'Bearer ' + adminKey } });
        assert.equal(response.status, 200);
        return (await response.json() as {
            delivery: { batch: string | null; pending: number; held: boolean; offers: number; nextRetryAt: number | null };
        }).delivery;
    }

    async function fetchTraces(origin: string) {
        const response = await fetch(origin + '/admin/traces', { headers: { authorization: 'Bearer ' + adminKey } });
        assert.equal(response.status, 200);
        return (await response.json() as {
            traces: Array<{ hop: string; status: string; detail: string | null; batch: string | null }>;
        }).traces;
    }

    test('auth separation (READER_KEY vs ADMIN_KEY), origin guard, and tool listing', async () => {
        assert.deepEqual(await (await fetch(`${worker.origin}/healthz`)).json(), { ok: true, off: false });
        assert.deepEqual(await (await fetch(`${worker.origin}/.well-known/mcp-webhook-receiver.json`)).json(), { receivers: ['/hooks/'] });

        // READER_KEY must NOT access admin routes; ADMIN_KEY must NOT access /mcp.
        assert.equal((await fetch(`${worker.origin}/mcp`, { method: 'POST', body: '{}' })).status, 401);
        assert.equal(
            (await fetch(`${worker.origin}/mcp`, { method: 'POST', headers: { authorization: 'Bearer ' + adminKey }, body: '{}' })).status,
            401
        );
        assert.equal(
            (await fetch(`${worker.origin}/admin/servers`, { headers: { authorization: 'Bearer ' + readerKey } })).status,
            401
        );
        assert.equal(
            (await fetch(`${worker.origin}/oauth/start`, {
                method: 'POST',
                headers: { authorization: 'Bearer ' + readerKey, 'content-type': 'application/json' },
                body: '{}'
            })).status,
            401
        );
        assert.equal(
            (await fetch(`${worker.origin}/admin/servers`, { headers: { authorization: 'Bearer ' + adminKey } })).status,
            200
        );
        assert.equal(
            (await fetch(`${worker.origin}/mcp`, {
                method: 'POST',
                headers: { authorization: 'Bearer ' + readerKey, origin: 'https://evil.example' },
                body: '{}'
            })).status,
            403
        );

        const list = await mcpCall(worker.origin, readerKey, 'tools/list');
        const names = (list.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
        assert.deepEqual(names, ['read_batch', 'ack_batch', 'list_event_types', 'watch_event', 'unwatch_event', 'list_watches', 'get_event', 'recent_events']);
    });

    test('Muse connector supports modern discovery, routing headers and complete results', async () => {
        const request = (method: string, name?: string, nameHeader = name, version = '2026-07-28') =>
            fetch(worker.origin + '/mcp', {
                method: 'POST',
                headers: {
                    authorization: 'Bearer ' + readerKey,
                    'content-type': 'application/json',
                    'mcp-protocol-version': version,
                    'mcp-method': method,
                    ...(nameHeader ? { 'mcp-name': nameHeader } : {})
                },
                body: JSON.stringify({
                    jsonrpc: '2.0', id: 2, method,
                    params: { name, _meta: { 'io.modelcontextprotocol/protocolVersion': version } }
                })
            });
        const discovery = await request('server/discover');
        assert.equal(discovery.status, 200);
        const { result } = await discovery.json() as { result: Record<string, unknown> };
        assert.equal(result.resultType, 'complete');
        assert.deepEqual(result.capabilities, { tools: {} });
        assert.ok((result.supportedVersions as string[]).includes('2026-07-28'));
        const call = await request('tools/call', 'list_watches');
        assert.equal(call.status, 200);
        assert.equal((await call.json() as { result: { resultType: string } }).result.resultType, 'complete');
        const mismatch = await request('tools/call', 'ack_batch', 'read_batch');
        assert.equal(mismatch.status, 400);
        assert.equal((await mismatch.json() as { error: { code: number } }).error.code, -32020);
        const unsupported = await request('server/discover', undefined, undefined, '2027-01-01');
        assert.equal(unsupported.status, 400);
        assert.equal((await unsupported.json() as { error: { code: number } }).error.code, -32022);
    });

    test('modern 2026-07-28 webhook verifies signatures, deduplicates, and retries an unacknowledged Muse wake', async () => {
        // Redirects from credentialed upstream must be refused (never followed).
        upstream.redirectNext = true;
        const redirRes = await callTool(worker.origin, readerKey, 'list_event_types', { server: 'mock' });
        assert.ok(redirRes.content[0]!.text.includes('redirects are not followed'));

        const types = await callTool(worker.origin, readerKey, 'list_event_types', { server: 'mock' });
        assert.ok(!types.isError);
        assert.ok(types.content[0]!.text.includes('deploy.finished'));

        const watched = await callTool(worker.origin, readerKey, 'watch_event', {
            server: 'mock',
            event: 'deploy.finished',
            arguments: { env: 'prod' },
            note: 'Report prod deploys'
        });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const watchId = /w-[0-9a-f]{6}/.exec(watched.content[0]!.text)![0]!;

        // Bad signature and non-canonical timestamp string must be rejected with 401.
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'bad-1', name: 'deploy.finished', data: {} }, { secret: 'whsec_' + randomBytes(32).toString('base64') })).status,
            401
        );
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'bad-ts', name: 'deploy.finished', data: {} }, { timestamp: `${Math.floor(Date.now() / 1000)}.0` })).status,
            401
        );
        assert.equal((await upstream.sendWebhook(0, { eventId: 'wrong-type', name: 'other.event', data: {} })).status, 400);
        const chunked = {
            method: 'POST',
            duplex: 'half',
            body: new ReadableStream<Uint8Array>({
                start(controller) {
                    for (let chunk = 0; chunk < 5; chunk++) controller.enqueue(new Uint8Array(64 * 1024));
                    controller.close();
                }
            })
        };
        assert.equal((await fetch(upstream.subscriptions[0]!.url, chunked)).status, 413);

        assert.equal(await getWake(worker.origin), null);
        const deliveryId = 'msg_deploy_1';
        const wait = getWake(worker.origin, 5);
        await sleep(30);
        const sentAt = performance.now();
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'dep-1', name: 'deploy.finished', timestamp: new Date().toISOString(), data: { sha: 'abc123' } }, { deliveryId })).status,
            200
        );
        const firstSignal = await wait;
        assert.ok(firstSignal);
        const elapsed = performance.now() - sentAt;
        assert.ok(elapsed < 500, `long-poll woke ${Math.round(elapsed)}ms after the webhook`);
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'dep-1', name: 'deploy.finished', timestamp: new Date().toISOString(), data: { sha: 'abc123' } }, { deliveryId })).status,
            200
        );

        assert.equal(await getWake(worker.origin), firstSignal, 'repeated GET must not consume the signal');
        const secondSignal = await awaitWake(worker.origin, firstSignal);
        const firstRead = await callTool(worker.origin, readerKey, 'read_batch', { signal: firstSignal });
        const batchRes = await callTool(worker.origin, readerKey, 'read_batch', { signal: secondSignal });
        assert.deepEqual(firstRead, batchRes, 'both wake offers refer to the exact same batch');
        const parsed = JSON.parse(batchRes.content[0]!.text) as { batch: string; untrustedEvents: Array<{ eventId: string }> };
        assert.equal(parsed.untrustedEvents.length, 1);
        assert.equal(parsed.untrustedEvents[0]!.eventId, 'dep-1');
        const badAck = await callTool(worker.origin, readerKey, 'ack_batch', { signal: '0'.repeat(32) });
        assert.equal(badAck.isError, true);
        const health = await callTool(worker.origin, readerKey, 'list_watches');
        const batch = JSON.parse(health.content[0]!.text).delivery.batch as string;
        assert.equal(batch, parsed.batch);
        for (const args of [{ batch: batch.replace(/-e\d+$/, '-e9999') }, { signal: firstSignal, batch }]) {
            assert.equal((await callTool(worker.origin, readerKey, 'ack_batch', args)).isError, true);
        }
        for (const ref of [batch, batch]) {
            const ack = await callTool(worker.origin, readerKey, 'ack_batch', { batch: ref });
            assert.deepEqual(JSON.parse(ack.content[0]!.text), { acknowledged: true });
        }
        for (const signal of [firstSignal, secondSignal]) {
            const ack = await callTool(worker.origin, readerKey, 'ack_batch', { signal });
            assert.deepEqual(JSON.parse(ack.content[0]!.text), { acknowledged: true });
        }
        assert.equal(await getWake(worker.origin), null);

        const tracesUrl = worker.origin + '/admin/traces';
        const admin = { authorization: 'Bearer ' + adminKey };
        assert.equal((await fetch(tracesUrl)).status, 401);
        assert.equal((await fetch(tracesUrl, { headers: { authorization: 'Bearer ' + readerKey } })).status, 401);
        assert.equal((await fetch(tracesUrl, { method: 'POST', headers: admin })).status, 405);
        const traceRes = await fetch(tracesUrl, { headers: admin });
        assert.equal(traceRes.status, 200);
        assert.equal(traceRes.headers.get('cache-control'), 'no-store');
        const { traces } = await traceRes.json() as { traces: Array<{ hop: string; batch: string; watch_id: string; event_id: string }> };
        for (const hop of ['webhook', 'wake_offer', 'wake_delivered', 'batch_read', 'batch_ack']) {
            assert.ok(traces.some((trace) => trace.hop === hop && (trace.batch === batch || trace.watch_id === watchId)), hop);
        }
        assert.ok(traces.some((trace) => trace.hop === 'webhook' && /^e\d+$/.test(trace.event_id)));
        const serialized = JSON.stringify(traces);
        for (const redacted of ['dep-1', 'abc123', firstSignal, readerKey, adminKey,
            'upstream-secret-token', upstream.subscriptions[0]!.secret, upstream.subscriptions[0]!.url]) {
            assert.ok(!serialized.includes(redacted), 'trace includes data from a private field');
        }
        for (let i = 0; i < 105; i++) {
            const duplicate = await upstream.sendWebhook(0, { eventId: 'dep-1' }, { deliveryId });
            assert.equal(duplicate.status, 200);
            await duplicate.body?.cancel();
        }
        const ringRes = await fetch(tracesUrl, { headers: admin });
        const ring = await ringRes.json() as { traces: Array<{ id: number; status: string }> };
        assert.equal(ring.traces.length, 100);
        assert.ok(ring.traces.every((trace, i) => trace.status === 'duplicate' && trace.id === ring.traces[0]!.id - i));

        // HeaderMismatch (-32020) on unwatch triggers header rediscovery & succeeds on retry.
        upstream.failUnsubWithHeaderMismatchOnce = true;
        const unwatched = await callTool(worker.origin, readerKey, 'unwatch_event', { watch: watchId });
        assert.ok(!unwatched.isError, unwatched.content[0]!.text);
        assert.equal(upstream.unsubscribed.length, 1);
    });

    test('read_batch auto-ack waits for the final page and retry offers leave room for another batch', async (t) => {
        const source = await startModernUpstream();
        t.after(source.close);
        const instance = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url } }),
            MUSE_WAKE_SIGNALS: '1', WAKES_PER_HOUR: '2', WAKE_GAP_S: '1',
            BATCH_MS: '200', RETRY_BASE_MS: '80', RETRY_MAX_MS: '200'
        });
        t.after(instance.stop);
        const tool = (name: string, args: Record<string, unknown>) => callTool(instance.origin, readerKey, name, args);
        const watched = await tool('watch_event', { server: 'fixture', event: 'deploy.finished', arguments: { env: 'test' } });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const idleStart = performance.now();
        assert.equal(await getWake(instance.origin, 1), null);
        assert.ok(performance.now() - idleStart >= 900);
        assert.equal((await fetch(instance.origin + '/wake?wait=21')).status, 400);
        const abort = new AbortController();
        const abandoned = assert.rejects(getWake(instance.origin, 5, abort.signal), { name: 'AbortError' });
        await sleep(40);
        abort.abort();
        await abandoned;

        for (const eventId of ['one', 'two']) {
            const res = await source.sendWebhook(0, { eventId, data: { text: 'a'.repeat(28_000) } });
            assert.equal(res.status, 200);
            await res.body?.cancel();
        }
        const first = await awaitWake(instance.origin);
        const retry = await awaitWake(instance.origin, first);
        const signal = await awaitWake(instance.origin, retry);
        const read = await tool('read_batch', { signal, ack: true });
        assert.ok(!read.isError, read.content[0]!.text);
        const page = JSON.parse(read.content[0]!.text);
        assert.equal(page.nextOffset, 1);
        assert.equal(page.acknowledged, undefined);
        assert.deepEqual(page.untrustedEvents.map((event: { eventId: string }) => event.eventId), ['one']);
        const last = await tool('read_batch', { signal, offset: page.nextOffset, ack: true });
        const final = JSON.parse(last.content[0]!.text);
        assert.equal(final.nextOffset, null);
        assert.equal(final.acknowledged, true);
        assert.deepEqual(final.untrustedEvents.map((event: { eventId: string }) => event.eventId), ['two']);
        assert.equal(await getWake(instance.origin), null);

        const res = await source.sendWebhook(0, { eventId: 'three' });
        assert.equal(res.status, 200);
        const next = await awaitWake(instance.origin);
        assert.notEqual(next, signal);
        const ack = await tool('ack_batch', { signal: next });
        assert.deepEqual(JSON.parse(ack.content[0]!.text), { acknowledged: true });
    });

    test('KV offers wait for pickup, coalesce queued events, and serialize and trace KV writes', async (t) => {
        const source = await startModernUpstream();
        const kv = await startWakeKvFixture();
        const deleteGate = gate();
        let instance: Awaited<ReturnType<typeof startWorker>> | undefined;
        t.after(async () => {
            deleteGate.open();
            await instance?.stop();
            await kv.close();
            await source.close();
        });
        instance = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url } }),
            MUSE_WAKE_SIGNALS: '1', WAKE_GAP_S: '1', BATCH_MS: '25', RETRY_BASE_MS: '250', RETRY_MAX_MS: '300'
        }, undefined, undefined, kv.config);
        const { origin } = instance;
        const tool = (name: string, args: Record<string, unknown>) => callTool(origin, readerKey, name, args);
        const watched = await tool('watch_event', { server: 'fixture', event: 'deploy.finished', arguments: { env: 'test' } });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const idlePoll = () => fetch(origin + '/wake?wait=15', { headers: { 'x-test-no-hub': '1' } });
        assert.equal((await idlePoll()).status, 204);
        kv.signal = 'malformed';
        assert.equal((await idlePoll()).status, 204);
        kv.signal = null;

        const send = async (eventId: string) => {
            const response = await source.sendWebhook(0, { eventId });
            assert.equal(response.status, 200);
            await response.body?.cancel();
        };
        await send('first');
        await until(() => kv.signal !== null);
        const first = kv.signal;
        const initial = await fetchDelivery(origin);
        await send('second');
        // With the previous retry policy all four offers would have run by now.
        await sleep(3500);
        await send('third');
        const coalesced = await fetchDelivery(origin);
        assert.notEqual(coalesced.batch, initial.batch);
        assert.equal(coalesced.pending, 3);
        assert.equal(coalesced.held, false);
        assert.equal(coalesced.offers, 1);
        assert.equal(coalesced.nextRetryAt, null);
        assert.equal(kv.signal, first);
        assert.deepEqual(kv.writes, ['PUT']);
        assert.equal((await fetchTraces(origin)).filter((trace) => trace.hop === 'wake_delivered').length, 0);

        const pickupTime = Date.now();
        assert.equal(await getWake(origin), first);
        assert.equal(await getWake(origin), first);
        await until(async () => (await fetchTraces(origin)).some((trace) => trace.hop === 'wake_delivered'));
        const delivered = await fetchDelivery(origin);
        assert.ok(delivered.nextRetryAt && delivered.nextRetryAt >= pickupTime + 250);
        assert.equal((await fetchTraces(origin)).filter((trace) => trace.hop === 'wake_delivered').length, 1);
        await send('after-pickup');
        await until(() => kv.signal !== first && kv.signal !== null);
        const retry = kv.signal;
        assert.equal((await fetchDelivery(origin)).nextRetryAt, null, 'the retry also waits for pickup');
        assert.equal(await getWake(origin), retry);
        await until(async () => (await fetchTraces(origin)).filter((trace) => trace.hop === 'wake_delivered').length === 2);
        const result = await tool('read_batch', { signal: retry });
        const batch = JSON.parse(result.content[0]!.text);
        assert.deepEqual(batch.untrustedEvents.map((event: { eventId: string }) => event.eventId), ['first', 'second', 'third']);
        assert.equal(batch.batch, coalesced.batch);

        kv.beforeWrite = (method) => { if (method === 'DELETE') return deleteGate.promise; };
        const ack = await tool('ack_batch', { signal: retry });
        assert.equal(ack.isError, undefined);
        await until(() => kv.writes.includes('DELETE'));
        await until(async () => (await fetchTraces(origin)).filter((trace) => trace.hop === 'wake_offer').length === 3);
        await sleep(75);
        assert.deepEqual(kv.writes, ['PUT', 'PUT', 'DELETE']);
        deleteGate.open();
        await until(() => kv.signal !== retry && kv.signal !== null);
        assert.deepEqual(kv.writes, ['PUT', 'PUT', 'DELETE', 'PUT']);
        const next = kv.signal;
        assert.equal(await getWake(origin), next);
        const nextRead = await tool('read_batch', { signal: next });
        assert.deepEqual(JSON.parse(nextRead.content[0]!.text).untrustedEvents.map((event: { eventId: string }) => event.eventId), ['after-pickup']);

        kv.beforeWrite = () => { throw new Error('fixture write failed'); };
        assert.equal((await tool('ack_batch', { signal: next })).isError, undefined);
        await send('failed-put');
        let errors: Awaited<ReturnType<typeof fetchTraces>> = [];
        await until(async () => {
            errors = (await fetchTraces(origin)).filter((trace) => trace.hop === 'delivery' && trace.status === 'error');
            return errors.length === 2;
        });
        assert.deepEqual(errors.map((trace) => trace.detail), ['wake_kv_put', 'wake_kv_delete']);
        assert.doesNotMatch(JSON.stringify(errors), /private KV failure details/);

        kv.beforeWrite = undefined;
        const recovered = await fetch(origin + '/admin/delivery/retry', {
            method: 'POST', headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(recovered.status, 200);
        await until(() => kv.signal !== next && kv.signal !== null);
        assert.equal((await fetchDelivery(origin)).offers, 1);
        const finalSignal = await getWake(origin);
        assert.equal((await tool('ack_batch', { signal: finalSignal })).isError, undefined);
        await until(() => kv.signal === null);
        assert.equal((await idlePoll()).status, 204);
    });

    test('an unfetched KV offer expires at its safety TTL and leaves an inbox notice', async (t) => {
        const source = await startModernUpstream();
        const kv = await startWakeKvFixture();
        let instance: Awaited<ReturnType<typeof startWorker>> | undefined;
        t.after(async () => {
            await instance?.stop();
            await kv.close();
            await source.close();
        });
        instance = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url } }),
            MUSE_WAKE_SIGNALS: '1', WAKE_GAP_S: '1', BATCH_MS: '25', UNFETCHED_BATCH_TTL_MS: '1500'
        }, undefined, undefined, kv.config);
        const { origin } = instance;
        const tool = (name: string, args: Record<string, unknown> = {}) => callTool(origin, readerKey, name, args);
        const watched = await tool('watch_event', { server: 'fixture', event: 'deploy.finished', arguments: { env: 'test' } });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const offer = async (eventId: string) => {
            const response = await source.sendWebhook(0, { eventId });
            assert.equal(response.status, 200);
            await response.body?.cancel();
            await until(() => kv.signal !== null);
        };
        await offer('abandoned');
        const active = await fetchDelivery(origin);
        assert.ok(active.batch);
        assert.equal(active.pending, 1);
        assert.equal(active.nextRetryAt, null);
        await until(() => kv.signal === null);
        assert.deepEqual(kv.writes, ['PUT', 'DELETE']);
        assert.equal(await getWake(origin), null);
        const expired = await fetchDelivery(origin);
        assert.equal(expired.pending, 0);
        assert.equal(expired.held, false);
        const traces = await fetchTraces(origin);
        assert.ok(traces.some((trace) => trace.status === 'expired' && trace.batch === active.batch));
        assert.ok(!traces.some((trace) => trace.hop === 'wake_delivered' || trace.status === 'held'));
        const inbox = await tool('recent_events');
        const { untrustedEvents } = JSON.parse(inbox.content[0]!.text);
        assert.ok(untrustedEvents.some((row: { kind?: string; text?: string }) =>
            row.kind === 'notice' && row.text?.includes(active.batch!)));
        assert.deepEqual(kv.writes, ['PUT', 'DELETE'], 'the expiry notice alone creates no wake');

        await offer('picked-up');
        const pickupTime = Date.now();
        const signal = await getWake(origin);
        await until(async () => (await fetchDelivery(origin)).nextRetryAt !== null);
        assert.ok((await fetchDelivery(origin)).nextRetryAt! >= pickupTime + 90_000);
        assert.equal((await tool('ack_batch', { signal })).isError, undefined);
    });

    test('WAKE_DB serves wakes without touching HUB on idle 204, prefers D1 over KV, serializes writes, and traces errors', async (t) => {
        const source = await startModernUpstream();
        const db = await startWakeDbFixture();
        const deleteGate = gate();
        let instance: Awaited<ReturnType<typeof startWorker>> | undefined;
        t.after(async () => {
            deleteGate.open();
            await instance?.stop();
            await db.close();
            await source.close();
        });
        instance = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url } }),
            MUSE_WAKE_SIGNALS: '1', WAKE_GAP_S: '1', BATCH_MS: '25', RETRY_BASE_MS: '250', RETRY_MAX_MS: '300'
        }, undefined, undefined, db.config);
        const { origin } = instance;
        const tool = (name: string, args: Record<string, unknown> = {}) => callTool(origin, readerKey, name, args);
        const idlePoll = () => fetch(origin + '/wake?wait=15', { headers: { 'x-test-no-hub': '1' } });
        // Before table creation, idle /wake returns 204 without touching HUB.
        assert.equal((await idlePoll()).status, 204);

        const watched = await tool('watch_event', { server: 'fixture', event: 'deploy.finished', arguments: { env: 'test' } });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const send = async (eventId: string) => {
            const response = await source.sendWebhook(0, { eventId });
            assert.equal(response.status, 200);
            await response.body?.cancel();
        };
        await send('first');
        await until(() => db.signal !== null);
        const first = db.signal;
        assert.equal(db.kvTouched, false);

        assert.equal(await getWake(origin), first);
        await until(async () => (await fetchTraces(origin)).some((trace) => trace.hop === 'wake_delivered'));
        await send('second');

        db.beforeWrite = (op) => { if (op === 'DELETE') return deleteGate.promise; };
        assert.equal((await tool('ack_batch', { signal: first })).isError, undefined);
        await until(() => db.writes.includes('DELETE'));
        await until(async () => (await fetchTraces(origin)).filter((trace) => trace.hop === 'wake_offer').length === 2);
        await sleep(75);
        assert.deepEqual(db.writes, ['PUT', 'DELETE']);
        deleteGate.open();
        await until(() => db.signal !== first && db.signal !== null);
        assert.deepEqual(db.writes, ['PUT', 'DELETE', 'PUT']);
        const second = db.signal;
        assert.equal(await getWake(origin), second);

        db.beforeWrite = () => { throw new Error('fixture D1 write failed'); };
        assert.equal((await tool('ack_batch', { signal: second })).isError, undefined);
        await send('third');
        let errors: Awaited<ReturnType<typeof fetchTraces>> = [];
        await until(async () => {
            errors = (await fetchTraces(origin)).filter((trace) => trace.hop === 'delivery' && trace.status === 'error');
            return errors.length === 2;
        });
        assert.deepEqual(errors.map((trace) => trace.detail), ['wake_db_put', 'wake_db_delete']);
        assert.doesNotMatch(JSON.stringify(errors), /private D1 failure details/);

        db.beforeWrite = undefined;
        const recovered = await fetch(origin + '/admin/delivery/retry', {
            method: 'POST', headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(recovered.status, 200);
        await until(() => db.signal !== second && db.signal !== null);
        const third = await getWake(origin);
        assert.equal((await tool('ack_batch', { signal: third })).isError, undefined);
        await until(() => db.signal === null);
        assert.equal((await idlePoll()).status, 204);
        assert.equal(db.kvTouched, false);
    });

    test('poll delivery preserves cursors and an unacknowledged batch can be retried or accepted', async () => {
        const watched = await callTool(worker.origin, readerKey, 'watch_event', {
            server: 'mock',
            event: 'demo.button',
            arguments: { channel: 'ch-1' },
            note: 'Button press'
        });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const watchId = /w-[0-9a-f]{6}/.exec(watched.content[0]!.text)![0]!;

        // Clear cursor on next poll -> Worker must send `cursor: null` on the subsequent poll!
        upstream.clearCursorOnNextPoll = true;
        await until(() => upstream.pollCursorsSeen.filter((c) => c === null).length >= 2);

        // Leave every wake offer unacknowledged so the batch becomes held.
        upstream.pollEvents.push({
            eventId: 'press-held-1',
            name: 'demo.button',
            timestamp: new Date().toISOString(),
            data: { count: 1 }
        });
        const initialSignal = await awaitWake(worker.origin);
        let lastSignal = initialSignal;
        for (let i = 1; i < 4; i++) lastSignal = await awaitWake(worker.origin, lastSignal);
        const deliveryHealth = async () => {
            const res = await fetch(worker.origin + '/admin/servers', { headers: { authorization: 'Bearer ' + adminKey } });
            assert.equal(res.status, 200);
            return (await res.json() as {
                delivery: { pending: number; held: boolean; heldBatch: string | null; lastAcknowledgedBy: string | null };
            }).delivery;
        };
        await until(async () => (await deliveryHealth()).held);
        const { heldBatch } = await deliveryHealth();
        assert.ok(heldBatch);
        assert.equal(await getWake(worker.origin), null);
        const held = await callTool(worker.origin, readerKey, 'read_batch', { signal: initialSignal });
        assert.equal(JSON.parse(held.content[0]!.text).batch, heldBatch);

        // Wrong batch rejected on /admin/delivery/accept with 409.
        const wrongAccept = await fetch(`${worker.origin}/admin/delivery/accept`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ batch: '0'.repeat(32) + '.e1-e1' })
        });
        assert.equal(wrongAccept.status, 409);

        // Retry offers the same held batch with a fresh signal.
        const retryRes = await fetch(`${worker.origin}/admin/delivery/retry`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(retryRes.status, 200);
        const retryBody = (await retryRes.json()) as { delivery: { held: boolean; pending: number } };
        assert.equal(retryBody.delivery.held, false);
        assert.equal(retryBody.delivery.pending, 1);
        const retrySignal = await awaitWake(worker.origin, initialSignal);
        const retried = await callTool(worker.origin, readerKey, 'read_batch', { signal: retrySignal });
        assert.equal(JSON.parse(retried.content[0]!.text).batch, heldBatch);

        const accept = await fetch(worker.origin + '/admin/delivery/accept', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ batch: heldBatch })
        });
        assert.equal(accept.status, 200);
        assert.equal((await deliveryHealth()).pending, 0);
        assert.equal((await deliveryHealth()).lastAcknowledgedBy, 'operator');

        // Terminal Forbidden (-32024) must end the watch rather than retrying forever.
        upstream.failPollWithForbidden = true;
        await until(async () => {
            const result = await callTool(worker.origin, readerKey, 'list_watches');
            const { watches } = JSON.parse(result.content[0]!.text) as { watches: Array<{ id: string; status: string }> };
            return watches.find((w) => w.id === watchId)?.status === 'ended';
        });
        assert.equal(await getWake(worker.origin), null, 'a watch status notice alone must not wake Muse');
        upstream.failPollWithForbidden = false;
        await callTool(worker.origin, readerKey, 'unwatch_event', { watch: watchId });
    });

    test('a persisted held batch expires after restart and newer events are delivered', async (t) => {
        const persist = mkdtempSync(join(tmpdir(), 'muse-held-test-'));
        const source = await startModernUpstream();
        t.after(source.close);
        const vars = {
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url } }),
            MUSE_WAKE_SIGNALS: '1', WAKE_GAP_S: '1', BATCH_MS: '25', RETRY_BASE_MS: '50', RETRY_MAX_MS: '100'
        };
        const admin = { authorization: 'Bearer ' + adminKey };
        const deliveryHealth = async (origin: string) => {
            const response = await fetch(origin + '/admin/servers', { headers: admin });
            assert.equal(response.status, 200);
            return (await response.json() as {
                delivery: { pending: number; held: boolean; heldBatch: string | null;
                    nextRetryAt: number | null; lastError: string | null; lastAcknowledgedAt: string | null }
            }).delivery;
        };
        const sendEvent = async (eventId: string) => {
            const response = await source.sendWebhook(0, { eventId });
            assert.equal(response.status, 200);
            await response.body?.cancel();
        };

        const first = await startWorker(vars, persist);
        t.after(() => rmSync(persist, { recursive: true, force: true }));
        let expiredBatch: string;
        let oldSignal: string;
        try {
            const watched = await callTool(first.origin, readerKey, 'watch_event', {
                server: 'fixture', event: 'deploy.finished', arguments: { env: 'test' }
            });
            assert.ok(!watched.isError, watched.content[0]!.text);
            await sendEvent('unanswered');
            oldSignal = await awaitWake(first.origin);
            const original = await callTool(first.origin, readerKey, 'read_batch', { signal: oldSignal });
            expiredBatch = JSON.parse(original.content[0]!.text).batch;
            await sendEvent('newer');
            let lastSignal = oldSignal;
            for (let i = 1; i < 4; i++) lastSignal = await awaitWake(first.origin, lastSignal);
            await until(async () => (await deliveryHealth(first.origin)).held);
            const held = await deliveryHealth(first.origin);
            assert.equal(held.heldBatch, expiredBatch);
            assert.equal(held.pending, 2);
            assert.ok(held.nextRetryAt && held.nextRetryAt > Date.now());
            assert.equal(await getWake(first.origin), null);
        } finally {
            await first.stop();
        }

        // The prior alarm is far in the future. A restarted object must schedule the hold using its current policy.
        const resumed = await startWorker({ ...vars, HELD_BATCH_TTL_MS: '1000' }, persist);
        try {
            await deliveryHealth(resumed.origin);
            const signal = await awaitWake(resumed.origin, oldSignal);
            const health = await deliveryHealth(resumed.origin);
            assert.equal(health.pending, 1);
            assert.equal(health.held, false);
            assert.equal(health.lastAcknowledgedAt, null);
            assert.match(health.lastError ?? '', /expired/);

            const staleRead = await callTool(resumed.origin, readerKey, 'read_batch', { signal: oldSignal });
            assert.equal(staleRead.isError, true);
            const staleAck = await callTool(resumed.origin, readerKey, 'ack_batch', { batch: expiredBatch });
            assert.equal(staleAck.isError, true);
            assert.match(staleAck.content[0]!.text, /expired before acknowledgment/);
            const inbox = await callTool(resumed.origin, readerKey, 'recent_events');
            assert.match(inbox.content[0]!.text, /unanswered/);
            const { untrustedEvents } = JSON.parse(inbox.content[0]!.text);
            assert.ok(untrustedEvents.some((row: { kind?: string; text?: string }) =>
                row.kind === 'notice' && row.text?.includes(expiredBatch)));

            const next = await callTool(resumed.origin, readerKey, 'read_batch', { signal });
            const batch = JSON.parse(next.content[0]!.text);
            assert.deepEqual(batch.untrustedEvents.map((event: { eventId: string }) => event.eventId), ['newer']);
            for (let i = 0; i < 2; i++) {
                const ack = await callTool(resumed.origin, readerKey, 'ack_batch', { batch: batch.batch });
                assert.deepEqual(JSON.parse(ack.content[0]!.text), { acknowledged: true });
            }
            assert.equal((await deliveryHealth(resumed.origin)).pending, 0);
            const response = await fetch(resumed.origin + '/admin/traces', { headers: admin });
            const { traces } = await response.json() as { traces: Array<{ batch: string; status: string }> };
            assert.ok(traces.some((trace) => trace.batch === expiredBatch && trace.status === 'expired'));
        } finally {
            await resumed.stop();
        }
    });

    test('a healthy poll wakes Muse while a slow poll is in flight, then reuses and recovers its session', { timeout: 20_000 }, async (t) => {
        const [blocker, healthy, slow] = await Promise.all([startModernUpstream(), startModernUpstream(), startModernUpstream()]);
        const block = gate();
        const stall = gate();
        const startedSlow = gate();
        let instance: Awaited<ReturnType<typeof startWorker>> | undefined;
        t.after(async () => {
            block.open();
            stall.open();
            await instance?.stop();
            await Promise.all([blocker.close(), healthy.close(), slow.close()]);
        });
        blocker.beforePoll = async (cursor) => {
            if (cursor !== null) await block.promise;
        };
        slow.beforePoll = async (cursor) => {
            if (cursor === null) return;
            startedSlow.open();
            await stall.promise;
        };
        const running = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            UPSTREAM_SERVERS: JSON.stringify({ blocker: { url: blocker.url }, healthy: { url: healthy.url }, slow: { url: slow.url } }),
            MUSE_WAKE_SIGNALS: '1', BATCH_MS: '25', MIN_POLL_MS: '100', AUTO_ACK_ON_READ: '1'
        });
        instance = running;
        const tool = (name: string, args: Record<string, unknown> = {}) => callTool(running.origin, readerKey, name, args);
        const watchPoll = async (server: string) => {
            const result = await tool('watch_event', { server, event: 'demo.button', arguments: { channel: 'test' } });
            assert.ok(!result.isError, result.content[0]!.text);
            return /w-[0-9a-f]{6}/.exec(result.content[0]!.text)![0]!;
        };

        // Hold the current alarm until both new watches are due in the same tick.
        const blockerId = await watchPoll('blocker');
        await until(() => blocker.pollCursorsSeen.length >= 2);
        const [, slowId] = await Promise.all([watchPoll('healthy'), watchPoll('slow')]);
        await sleep(150);
        await tool('unwatch_event', { watch: blockerId });
        const wake = getWake(running.origin, 5);
        await sleep(30);
        healthy.pollEvents.push({ eventId: 'press-live', name: 'demo.button', timestamp: new Date().toISOString(), data: {} });
        const releasedAt = performance.now();
        block.open();
        const signal = await wake;
        const elapsed = performance.now() - releasedAt;
        assert.ok(signal);
        assert.ok(elapsed < 500, `healthy poll woke Muse after ${Math.round(elapsed)}ms`);
        assert.ok(await Promise.race([startedSlow.promise.then(() => true), sleep(500, false)]), 'the slow poll started in the same alarm');
        const read = await tool('read_batch', { signal });
        const batch = JSON.parse(read.content[0]!.text);
        assert.equal(batch.untrustedEvents[0].eventId, 'press-live');
        assert.equal(batch.acknowledged, true);
        assert.equal(await getWake(running.origin), null);

        await until(async () => {
            const state = await tool('list_watches');
            const { watches } = JSON.parse(state.content[0]!.text);
            return watches.some((watch: { id: string; status: string; error?: string }) =>
                watch.id === slowId && watch.status === 'retrying' && watch.error === 'Upstream poll timed out.');
        }, 10_000);
        assert.ok(performance.now() - releasedAt >= 7_500);
        stall.open();
        await tool('unwatch_event', { watch: slowId });

        const discoveries = healthy.discoveries;
        const polls = healthy.pollCursorsSeen.length;
        await until(() => healthy.pollCursorsSeen.length >= polls + 3);
        assert.equal(healthy.discoveries, discoveries, 'a healthy session is reused across polls');
        healthy.expireSessionOnNextPoll = true;
        await until(() => healthy.discoveries > discoveries);
        const afterRecovery = healthy.pollCursorsSeen.length;
        await until(() => healthy.pollCursorsSeen.length >= afterRecovery + 2);
        assert.equal(healthy.discoveries, discoveries + 1, 'a 404 triggers one fresh session');
    });

    test('OAuth 2.1 PKCE login: overbroad revocation reporting (confirmed & unconfirmed), valid login, auto-refresh, and DELETE server retiring hooks', async () => {
        // 1. Overbroad grant with revocation endpoint -> confirms revocation of access + refresh tokens.
        oauthSrv.setConfig({ advertiseRevocation: true, grantScope: 'orchestration:read orchestration:write', expiresIn: 3600 });
        const start1 = await (await fetch(`${worker.origin}/oauth/start`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'oauth-test', url: oauthSrv.url, scope: 'orchestration:read' })
        })).json() as { authorizeUrl: string };
        const state1 = new URL(start1.authorizeUrl).searchParams.get('state')!;
        const cb1 = await fetch(`${worker.origin}/oauth/callback?state=${encodeURIComponent(state1)}&code=code1`);
        assert.equal(cb1.status, 403);
        const html1 = await cb1.text();
        assert.ok(html1.includes('rejected and revoked'), html1);
        assert.ok(oauthSrv.revokedTokens.includes('tok_initial_1'));
        assert.ok(oauthSrv.revokedTokens.includes('ref_initial_1'));

        // 2. Overbroad grant WITHOUT revocation endpoint -> truthfully reports unconfirmed revocation!
        oauthSrv.setConfig({ advertiseRevocation: false, grantScope: 'orchestration:read orchestration:write', expiresIn: 3600 });
        const start2 = await (await fetch(`${worker.origin}/oauth/start`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'oauth-test', url: oauthSrv.url, scope: 'orchestration:read' })
        })).json() as { authorizeUrl: string };
        const state2 = new URL(start2.authorizeUrl).searchParams.get('state')!;
        const cb2 = await fetch(`${worker.origin}/oauth/callback?state=${encodeURIComponent(state2)}&code=code2`);
        assert.equal(cb2.status, 403);
        const html2 = await cb2.text();
        assert.ok(html2.includes('revocation unconfirmed'), html2);

        // 3. Valid read-only grant with immediate expiry (expiresIn: 1) -> auto-refreshes via refresh_token!
        oauthSrv.setConfig({ advertiseRevocation: true, grantScope: 'orchestration:read', expiresIn: 1 });
        const start3 = await (await fetch(`${worker.origin}/oauth/start`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'oauth-test', url: oauthSrv.url, scope: 'orchestration:read' })
        })).json() as { authorizeUrl: string };
        const state3 = new URL(start3.authorizeUrl).searchParams.get('state')!;
        const authorize = new URL(start3.authorizeUrl);
        assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
        assert.match(authorize.searchParams.get('code_challenge') ?? '', /^[A-Za-z0-9_-]{43}$/);
        assert.equal(authorize.searchParams.get('scope'), 'orchestration:read');
        const cb3 = await fetch(`${worker.origin}/oauth/callback?state=${encodeURIComponent(state3)}&code=code3&iss=${encodeURIComponent(authorize.origin)}`);
        assert.equal(cb3.status, 200);

        // Appears in GET /admin/servers without exposing token!
        const inv = await (await fetch(`${worker.origin}/admin/servers`, { headers: { authorization: 'Bearer ' + adminKey } })).json() as {
            servers: Array<{ name: string; source: string; authenticated: boolean }>;
        };
        assert.ok(inv.servers.some((s) => s.name === 'oauth-test' && s.source === 'oauth' && s.authenticated));

        // Calling list_event_types triggers automatic refresh (expiresIn=1 is within 60s lead window).
        const listTypes = () => callTool(worker.origin, readerKey, 'list_event_types', { server: 'oauth-test' });
        const results = await Promise.all([listTypes(), listTypes()]);
        for (const types of results) {
            assert.ok(!types.isError, types.content[0]!.text);
            assert.ok(types.content[0]!.text.includes('thread.run_settled'));
        }
        assert.equal(oauthSrv.refreshCount, 1, 'concurrent reads must share one refresh');
        oauthSrv.expireActiveToken();
        const after401 = await listTypes();
        assert.equal(after401.isError, undefined, after401.content[0]!.text);
        assert.deepEqual(oauthSrv.refreshTokensSeen, ['ref_initial_1', 'ref_rotated_1']);

        oauthSrv.expireTokenOnNextPoll();
        const watch = await callTool(worker.origin, readerKey, 'watch_event', { server: 'oauth-test', event: 'thread.poll_only' });
        assert.equal(watch.isError, undefined, watch.content[0]!.text);
        assert.match(watch.content[0]!.text, /via poll/);
        assert.deepEqual(oauthSrv.refreshTokensSeen, ['ref_initial_1', 'ref_rotated_1', 'ref_rotated_2']);

        const revoke = await fetch(worker.origin + '/admin/servers/oauth-test', {
            method: 'DELETE',
            headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(revoke.status, 200);
        assert.equal((await revoke.json() as { revocation: string }).revocation, 'confirmed');
        assert.deepEqual(oauthSrv.revokedTokens.slice(-2), ['tok_refreshed_3', 'ref_rotated_3']);

        // Create a webhook watch on `mock`, then DELETE /admin/servers/mock -> hook must return 410!
        const w = await callTool(worker.origin, readerKey, 'watch_event', {
            server: 'mock',
            event: 'deploy.finished',
            arguments: { env: 'staging' }
        });
        assert.ok(!w.isError, w.content[0]!.text);
        const subIdx = upstream.subscriptions.length - 1;
        const del = await fetch(`${worker.origin}/admin/servers/mock`, {
            method: 'DELETE',
            headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(del.status, 200);
        const delBody = (await del.json()) as { retiredWatches: number };
        assert.equal(delBody.retiredWatches, 1);
        const afterDelHook = await upstream.sendWebhook(subIdx, { eventId: 'after-del', name: 'deploy.finished', data: {} });
        assert.equal(afterDelHook.status, 410);
    });

    test('removing an OAuth server cancels an exchange already in progress', async (t) => {
        let exchanging = false;
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        const provider = await startMockOAuthServer(() => {
            exchanging = true;
            return held;
        });
        t.after(async () => { release(); await provider.close(); });
        const headers = { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' };
        const start = await fetch(worker.origin + '/oauth/start', {
            method: 'POST', headers, body: JSON.stringify({ name: 'cancel-test', url: provider.url, scope: 'orchestration:read' })
        });
        assert.equal(start.status, 200);
        const { authorizeUrl } = await start.json() as { authorizeUrl: string };
        const state = new URL(authorizeUrl).searchParams.get('state');
        const callback = fetch(worker.origin + '/oauth/callback?' + new URLSearchParams({ state: state!, code: 'one-time-code' }));
        await until(() => exchanging);
        const duplicate = await fetch(worker.origin + '/oauth/callback?' + new URLSearchParams({ state: state!, code: 'one-time-code' }));
        assert.equal(duplicate.status, 400);
        const removed = await fetch(worker.origin + '/admin/servers/cancel-test', { method: 'DELETE', headers });
        assert.equal(removed.status, 200);
        release();
        const response = await callback;
        assert.equal(response.status, 409);
        assert.match(await response.text(), /confirmed revocation/);
        assert.deepEqual(provider.revokedTokens, ['tok_initial_1', 'ref_initial_1']);
        const inventory = await fetch(worker.origin + '/admin/servers', { headers });
        const { servers } = await inventory.json() as { servers: Array<{ name: string }> };
        assert.ok(servers.every(({ name }) => name !== 'cancel-test'));
    });

    test('an interrupted subscription resumes after a Worker restart with the same webhook identity', async (t) => {
        const persist = mkdtempSync(join(tmpdir(), 'muse-subscribe-test-'));
        t.after(() => rmSync(persist, { recursive: true, force: true }));
        let resume!: () => void;
        const held = new Promise<void>((resolve) => { resume = resolve; });
        const source = await startModernUpstream(() => held);
        t.after(async () => { resume(); await source.close(); });
        const vars = {
            READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_DEV: '1', NO_DEFAULT_DEMO: '1',
            WEBHOOK_START_TIMEOUT_MS: '5000',
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url, bearer: 'fixture-key' } })
        };
        const first = await startWorker(vars, persist);
        let interrupted: Promise<unknown> | undefined;
        try {
            interrupted = callTool(first.origin, readerKey, 'watch_event', {
                server: 'fixture', event: 'deploy.finished', arguments: { env: 'prod' }
            }).catch(() => undefined);
            await until(() => source.subscriptions.length === 1);
        } finally {
            await first.stop();
            resume();
        }
        assert.equal(await interrupted, undefined);

        const restarted = await startWorker(vars, persist, Number(new URL(first.origin).port));
        try {
            await until(async () => {
                const result = await callTool(restarted.origin, readerKey, 'list_watches');
                const { watches } = JSON.parse(result.content[0]!.text) as { watches: Array<{ status: string }> };
                return source.subscriptions.length === 2 && watches.length === 1 && watches[0]?.status === 'active';
            });
            assert.equal(source.subscriptions[1]!.url, source.subscriptions[0]!.url);
            assert.equal(source.subscriptions[1]!.secret, source.subscriptions[0]!.secret);
        } finally {
            await restarted.stop();
        }
    });

    test('a parked inbox enforces backpressure and resumes retained events after redeploy', async (t) => {
        const persist = mkdtempSync(join(tmpdir(), 'muse-parked-test-'));
        t.after(() => rmSync(persist, { recursive: true, force: true }));
        const source = await startModernUpstream();
        const vars = {
            READER_KEY: readerKey,
            ADMIN_KEY: adminKey,
            UPSTREAM_SERVERS: JSON.stringify({ fixture: { url: source.url, bearer: 'fixture-key' } }),
            NO_DEFAULT_DEMO: '1',
            MCP_EVENTS_DEV: '1',
            MAX_PENDING_EVENTS: '10',
            BATCH_MS: '25'
        };
        const parked = await startWorker(vars, persist);
        try {
            const watch = await callTool(parked.origin, readerKey, 'watch_event', {
                server: 'fixture', event: 'deploy.finished', arguments: { env: 'prod' }
            });
            assert.equal(watch.isError, undefined, watch.content[0]!.text);
            for (let index = 1; index <= 10; index++) {
                const response = await source.sendWebhook(0, { eventId: 'd' + index, name: 'deploy.finished', data: {} });
                assert.equal(response.status, 200);
                await response.body?.cancel();
            }
            const overflow = await source.sendWebhook(0, { eventId: 'overflow', name: 'deploy.finished', data: {} });
            assert.equal(overflow.status, 503);
            assert.equal(overflow.headers.get('retry-after'), '60');
            assert.equal(await getWake(parked.origin), null);
        } finally {
            await parked.stop();
            await source.close();
        }

        const resumed = await startWorker({ ...vars, MUSE_WAKE_SIGNALS: '1' }, persist);
        try {
            assert.equal((await fetch(resumed.origin + '/admin/delivery/retry', {
                method: 'POST', headers: { authorization: 'Bearer ' + adminKey }
            })).status, 200);
            const signal = await awaitWake(resumed.origin);
            const read = await callTool(resumed.origin, readerKey, 'read_batch', { signal });
            assert.equal(JSON.parse(read.content[0]!.text).untrustedEvents.length, 10);
            const ack = await callTool(resumed.origin, readerKey, 'ack_batch', { signal });
            assert.deepEqual(JSON.parse(ack.content[0]!.text), { acknowledged: true });
            assert.equal(await getWake(resumed.origin), null);
        } finally {
            await resumed.stop();
        }
    });

    test('MCP_EVENTS_PRE_STANDARD=off rejects pre-standard servers, and MCP_EVENTS_OFF=1 blocks hooks & OAuth', async () => {
        const pre = await startPreStandardUpstream();
        const strictWorker = await startWorker({
            READER_KEY: readerKey,
            ADMIN_KEY: adminKey,
            UPSTREAM_SERVERS: JSON.stringify({ legacy: { url: pre.url } }),
            NO_DEFAULT_DEMO: '1',
            MCP_EVENTS_DEV: '1',
            MCP_EVENTS_PRE_STANDARD: 'off'
        });
        try {
            const types = await callTool(strictWorker.origin, readerKey, 'list_event_types', { server: 'legacy' });
            assert.ok(types.content[0]!.text.includes('MCP_EVENTS_PRE_STANDARD disabled it'), types.content[0]!.text);
            const lw = JSON.parse((await callTool(strictWorker.origin, readerKey, 'list_watches')).content[0]!.text) as {
                delivery: { wakeEnabled: boolean };
            };
            assert.equal(lw.delivery.wakeEnabled, false);
        } finally {
            await strictWorker.stop();
            await pre.close();
        }

        const offWorker = await startWorker({ READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_OFF: '1' });
        try {
            const list = await mcpCall(offWorker.origin, readerKey, 'tools/list');
            assert.deepEqual((list.result as { tools: unknown[] }).tools, []);
            assert.equal((await callTool(offWorker.origin, readerKey, 'list_watches')).isError, true);
            assert.equal(await getWake(offWorker.origin), null);
            assert.equal((await fetch(`${offWorker.origin}/hooks/${'a'.repeat(32)}`, { method: 'POST', body: '{}' })).status, 503);
            assert.equal(
                (await fetch(`${offWorker.origin}/oauth/start`, {
                    method: 'POST',
                    headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
                    body: '{}'
                })).status,
                503
            );
            assert.equal((await fetch(`${offWorker.origin}/oauth/callback?state=x&code=y`)).status, 503);
        } finally {
            await offWorker.stop();
        }
    });
});

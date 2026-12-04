import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
    clearCursorOnNextPoll: boolean;
    failPollWithForbidden: boolean;
    failUnsubWithHeaderMismatchOnce: boolean;
    redirectNext: boolean;
    discoveries: number;
    stalledPolls: number;
    abortedPolls: number;
    stallPollChannel?: string;
    waitForSubscribe?: Promise<void>;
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
async function startModernUpstream(): Promise<MockModernUpstream> {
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
        clearCursorOnNextPoll: false,
        failPollWithForbidden: false,
        failUnsubWithHeaderMismatchOnce: false,
        redirectNext: false,
        discoveries: 0,
        stalledPolls: 0,
        abortedPolls: 0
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
            await state.waitForSubscribe;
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
            if (p.arguments.channel === state.stallPollChannel && state.stallPollChannel !== undefined) {
                state.stalledPolls++;
                res.once('close', () => { state.abortedPolls++; });
                return;
            }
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
        get clearCursorOnNextPoll() { return state.clearCursorOnNextPoll; },
        set clearCursorOnNextPoll(v: boolean) { state.clearCursorOnNextPoll = v; },
        get failPollWithForbidden() { return state.failPollWithForbidden; },
        set failPollWithForbidden(v: boolean) { state.failPollWithForbidden = v; },
        get failUnsubWithHeaderMismatchOnce() { return state.failUnsubWithHeaderMismatchOnce; },
        set failUnsubWithHeaderMismatchOnce(v: boolean) { state.failUnsubWithHeaderMismatchOnce = v; },
        get redirectNext() { return state.redirectNext; },
        set redirectNext(v: boolean) { state.redirectNext = v; },
        get discoveries() { return state.discoveries; },
        get stalledPolls() { return state.stalledPolls; },
        get abortedPolls() { return state.abortedPolls; },
        set stallPollChannel(v: string | undefined) { state.stallPollChannel = v; },
        set waitForSubscribe(v: Promise<void> | undefined) { state.waitForSubscribe = v; },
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
async function startMockOAuthServer() {
    const revokedTokens: string[] = [];
    let advertiseRevocation = true;
    let grantScope = 'orchestration:read';
    let expiresIn = 1;
    let activeToken = 'tok_initial_1';
    let refreshCount = 0;
    let validRefreshToken = 'ref_initial_1';
    let refreshDelayMs = 0;
    let rejectBearer: string | undefined;
    let rejectedBearerCount = 0;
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
                validRefreshToken = 'ref_initial_1';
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
                refreshCount++;
                if (form.get('refresh_token') !== validRefreshToken) {
                    res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid_grant"}');
                    return;
                }
                validRefreshToken = `ref_rotated_${refreshCount}`;
                if (refreshDelayMs) await sleep(refreshDelayMs);
                activeToken = `tok_refreshed_${refreshCount}`;
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({
                    access_token: activeToken,
                    refresh_token: validRefreshToken,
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
            if (auth === rejectBearer) {
                rejectedBearerCount++;
                // Both early 401s overlap, while the last arrives after the successful rotation.
                if (rejectedBearerCount === 3) await sleep(refreshDelayMs * 2);
                res.writeHead(401, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'expired token' }, id: null }));
                return;
            }
            if (auth !== `Bearer ${activeToken}`) {
                res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"unauthorized"}');
                return;
            }
            const msg = JSON.parse(await readBody(req)) as { id?: number; method: string };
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
                return reply({ events: [{ name: 'thread.run_settled', delivery: ['webhook', 'poll'] }] });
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
        mcpAuthHeadersSeen,
        get refreshCount() { return refreshCount; },
        rejectCurrentBearer(delayMs: number) {
            rejectBearer = `Bearer ${activeToken}`;
            refreshDelayMs = delayMs;
        },
        setConfig(opts: { advertiseRevocation?: boolean; grantScope?: string; expiresIn?: number }) {
            if (opts.advertiseRevocation !== undefined) advertiseRevocation = opts.advertiseRevocation;
            if (opts.grantScope !== undefined) grantScope = opts.grantScope;
            if (opts.expiresIn !== undefined) expiresIn = opts.expiresIn;
        },
        close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
    };
}

type MockRoutine = {
    url: string;
    calls: Array<{ auth: string | undefined; body: { source: string; batch: string } }>;
    setNextStatuses: (statuses: Array<{ status: number; retryAfter?: string }>) => void;
    close: () => Promise<void>;
};

async function startMockRoutine(): Promise<MockRoutine> {
    const calls: MockRoutine['calls'] = [];
    let queue: Array<{ status: number; retryAfter?: string }> = [];
    const srv = createServer(async (req, res) => {
        const raw = await readBody(req);
        calls.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
        const next = queue.shift();
        if (next) {
            const headers: Record<string, string> = {};
            if (next.retryAfter) headers['retry-after'] = next.retryAfter;
            res.writeHead(next.status, headers).end('{}');
        } else {
            res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"ok"}');
        }
    });
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const port = (srv.address() as { port: number }).port;
    return {
        url: `http://127.0.0.1:${port}/routine`,
        calls,
        setNextStatuses: (s) => { queue = [...s]; },
        close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
    };
}

async function startWorker(vars: Record<string, string>, options: { port?: number; persist?: string } = {}) {
    const port = options.port ?? await freePort();
    const persist = options.persist ?? mkdtempSync(join(tmpdir(), 'grok-worker-test-'));
    const cleanup = () => {
        if (!options.persist) rmSync(persist, { recursive: true, force: true });
    };
    const args = ['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', persist, '--log-level', 'error'];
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
        cleanup();
        throw new Error(`wrangler dev failed to start: ${stderr}`);
    }
    return {
        origin,
        async stop() {
            if (child.exitCode !== null || child.signalCode !== null) return cleanup();
            const exited = once(child, 'exit');
            child.kill('SIGTERM');
            await Promise.race([exited, sleep(3000, undefined, { ref: false })]);
            if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGKILL');
                await exited;
            }
            cleanup();
        }
    };
}

function editLocalHub(persist: string, edit: (db: DatabaseSync) => void) {
    const files = readdirSync(persist, { recursive: true, encoding: 'utf8' })
        .filter((path) => path.includes('GrokEventsHub') && path.endsWith('.sqlite'));
    let edited = 0;
    for (const file of files) {
        const db = new DatabaseSync(join(persist, file));
        try {
            if (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'watches'").get()) {
                edit(db);
                edited++;
            }
        } finally {
            db.close();
        }
    }
    assert.equal(edited, 1);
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

describe('Cloudflare Worker Grok Bot MCP Events polyfill', { concurrency: false }, () => {
    const readerKey = randomBytes(32).toString('hex');
    const adminKey = randomBytes(32).toString('hex');
    const routineKey = 'grok-routine-secret-key';
    let upstream: MockModernUpstream;
    let oauthSrv: Awaited<ReturnType<typeof startMockOAuthServer>>;
    let routine: MockRoutine;
    let worker: { origin: string; stop: () => Promise<void> };
    const adminHeaders = { authorization: 'Bearer ' + adminKey };
    const readerHeaders = { authorization: 'Bearer ' + readerKey };
    const listWatches = async (origin = worker.origin) => JSON.parse(
        (await callTool(origin, readerKey, 'list_watches')).content[0]!.text
    ) as { watches: Array<{ id: string; status: string; events: number; error?: string }>; delivery: { pending: number } };

    before(async () => {
        upstream = await startModernUpstream();
        oauthSrv = await startMockOAuthServer();
        routine = await startMockRoutine();
        worker = await startWorker({
            READER_KEY: readerKey,
            ADMIN_KEY: adminKey,
            GROK_ROUTINE_URL: routine.url,
            GROK_ROUTINE_KEY: routineKey,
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
        await routine?.close();
    });

    test('auth separation (READER_KEY vs ADMIN_KEY), origin guard, and tool listing', async () => {
        const health = await fetch(`${worker.origin}/healthz`);
        assert.deepEqual(await health.json(), { ok: true, off: false });
        assert.ok(health.headers.get('x-worker-version'));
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
        assert.deepEqual(names, ['read_batch', 'list_event_types', 'watch_event', 'unwatch_event', 'list_watches', 'get_event', 'recent_events']);
    });

    test('equal reader and admin keys disable both protected routes', async () => {
        const badWorker = await startWorker({ READER_KEY: readerKey, ADMIN_KEY: readerKey });
        try {
            const mcp = await fetch(`${badWorker.origin}/mcp`, { method: 'POST', headers: readerHeaders, body: '{}' });
            const traces = await fetch(`${badWorker.origin}/admin/traces`, { headers: readerHeaders });
            for (const res of [mcp, traces]) {
                assert.equal(res.status, 503);
                assert.match((await res.text()), /distinct reader and admin keys/);
            }
        } finally {
            await badWorker.stop();
        }
    });

    test('modern 2026-07-28 webhook: challenge, raw timestamp check, dedupe, 503/429 retry, HeaderMismatch unwatch, and redirect refusal', async () => {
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

        routine.setNextStatuses([{ status: 503 }, { status: 429, retryAfter: '0' }]);
        const deliveryId = 'msg_deploy_1';
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'dep-1', name: 'deploy.finished', timestamp: new Date().toISOString(), data: { sha: 'abc123' } }, { deliveryId })).status,
            200
        );
        assert.equal(
            (await upstream.sendWebhook(0, { eventId: 'dep-1', name: 'deploy.finished', timestamp: new Date().toISOString(), data: { sha: 'abc123' } }, { deliveryId })).status,
            200
        );

        await until(() => routine.calls.length >= 3);
        assert.equal(routine.calls[0]!.body.batch, routine.calls[2]!.body.batch);

        const batchRes = await callTool(worker.origin, readerKey, 'read_batch', { batch: routine.calls[2]!.body.batch });
        const parsed = JSON.parse(batchRes.content[0]!.text) as { untrustedEvents: Array<{ eventId: string; data: { sha: string } }> };
        assert.equal(parsed.untrustedEvents.length, 1);
        assert.equal(parsed.untrustedEvents[0]!.eventId, 'dep-1');

        // HeaderMismatch (-32020) on unwatch triggers header rediscovery & succeeds on retry.
        upstream.failUnsubWithHeaderMismatchOnce = true;
        const unwatched = await callTool(worker.origin, readerKey, 'unwatch_event', { watch: watchId });
        assert.ok(!unwatched.isError, unwatched.content[0]!.text);
        assert.equal(upstream.unsubscribed.length, 1);
    });

    test('admin traces distinguish routine acceptance from batch reads and retain the last 100 redacted entries', async () => {
        const url = `${worker.origin}/admin/traces`;
        assert.equal((await fetch(url, { headers: readerHeaders })).status, 401);
        assert.equal((await fetch(url, { method: 'POST', headers: adminHeaders })).status, 405);
        const res = await fetch(url, { headers: adminHeaders });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const raw = await res.text();
        type Trace = { id: number; hop: string; batch: string | null; status: string; detail: string; event_id: string };
        const { traces } = JSON.parse(raw) as { traces: Trace[] };
        const batch = routine.calls[0]!.body.batch;
        const posted = traces.find((r) => r.hop === 'routine_post' && r.batch === batch && r.status === '200');
        const read = traces.find((r) => r.hop === 'read_batch' && r.batch === batch && r.status === 'ok');
        assert.ok(posted && read && posted.id < read.id);
        assert.match(posted.detail, /^latency_ms=\d+$/);
        assert.ok(traces.some((r) => r.hop === 'wake_delivery' && r.status === 'retry'));
        assert.ok(traces.some((r) => r.hop === 'webhook' && r.status === 'appended' && /^e\d+$/.test(r.event_id)));
        for (const secret of [readerKey, adminKey, routineKey, routine.url, 'upstream-secret-token', 'abc123', 'dep-1', 'msg_deploy_1']) {
            assert.equal(raw.includes(secret), false);
        }
        for (let i = 0; i < 11; i++) {
            await Promise.all(Array.from({ length: 10 }, () => callTool(worker.origin, readerKey, 'read_batch', { batch: 'private-input' })));
        }
        const capped = await (await fetch(url, { headers: adminHeaders })).json() as { traces: Trace[] };
        assert.equal(capped.traces.length, 100);
        assert.ok(capped.traces.every((r, i) => r.status === 'unavailable' && r.batch === null && (i === 0 || r.id < capped.traces[i - 1]!.id)));
    });

    test('notices stay readable without waking the routine and ride with a later real event', async () => {
        const subIndex = upstream.subscriptions.length;
        const watched = await callTool(worker.origin, readerKey, 'watch_event', {
            server: 'mock', event: 'deploy.finished', arguments: { env: 'notices' }
        });
        assert.ok(!watched.isError, watched.content[0]!.text);
        const watchId = /w-[0-9a-f]{6}/.exec(watched.content[0]!.text)![0]!;
        const before = routine.calls.length;
        for (let i = 0; i < 45; i++) {
            assert.equal((await upstream.sendWebhook(subIndex, { type: 'gap', cursor: 'gap-' + i })).status, 200);
        }
        await sleep(1150); // Beyond the configured wake gap and batch window.
        assert.equal(routine.calls.length, before);
        assert.equal((await listWatches()).delivery.pending, 0);
        const recent = await callTool(worker.origin, readerKey, 'recent_events', { watch: watchId });
        assert.match(recent.content[0]!.text, /Replay gap reported/);

        assert.equal((await upstream.sendWebhook(subIndex, { name: 'deploy.finished', eventId: 'after-notices' })).status, 200);
        await until(() => routine.calls.length === before + 1);
        const delivered = await callTool(worker.origin, readerKey, 'read_batch', { batch: routine.calls.at(-1)!.body.batch });
        const batch = JSON.parse(delivered.content[0]!.text) as { untrustedEvents: Array<{ eventId: string }>; notices: unknown[] };
        assert.deepEqual(batch.untrustedEvents.map((e) => e.eventId), ['after-notices']);
        assert.ok(batch.notices.length > 0);
        await callTool(worker.origin, readerKey, 'unwatch_event', { watch: watchId });
    });

    test('poll delivery honors supplied cursor, clears null cursor, stops on Forbidden, and recovers from 401 held batch via /admin/delivery/*', async () => {
        const discoveries = upstream.discoveries;
        const pollCount = upstream.pollCursorsSeen.length;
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
        await until(() => upstream.pollCursorsSeen.length >= pollCount + 4);
        assert.equal(upstream.discoveries, discoveries, 'periodic polls reuse the negotiated session');

        // Force a 401 from routine so delivery is held, then recover via /admin/delivery/retry.
        const beforeHold = routine.calls.length;
        routine.setNextStatuses([{ status: 401 }]);
        upstream.pollEvents.push({
            eventId: 'press-held-1',
            name: 'demo.button',
            timestamp: new Date().toISOString(),
            data: { count: 1 }
        });
        await until(() => routine.calls.length > beforeHold);
        await sleep(120);
        const heldWatches = JSON.parse((await callTool(worker.origin, readerKey, 'list_watches')).content[0]!.text) as {
            delivery: { held: boolean; heldBatch: string | null };
        };
        assert.equal(heldWatches.delivery.held, true);
        assert.ok(heldWatches.delivery.heldBatch);

        // Wrong batch rejected on /admin/delivery/accept with 409.
        const wrongAccept = await fetch(`${worker.origin}/admin/delivery/accept`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
            body: JSON.stringify({ batch: '0'.repeat(32) + '.e1-e1' })
        });
        assert.equal(wrongAccept.status, 409);

        // /admin/delivery/retry clears held flag and delivers the held batch!
        const retryRes = await fetch(`${worker.origin}/admin/delivery/retry`, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + adminKey }
        });
        assert.equal(retryRes.status, 200);
        const retryBody = (await retryRes.json()) as { delivery: { held: boolean; pending: number } };
        assert.equal(retryBody.delivery.held, false);
        assert.equal(retryBody.delivery.pending, 0);

        // Terminal Forbidden (-32024) must end the watch rather than retrying forever.
        upstream.failPollWithForbidden = true;
        await until(() => {
            // poll alarm runs every ~60ms
            return false;
        }, 250).catch(() => {});
        const afterForbidden = JSON.parse((await callTool(worker.origin, readerKey, 'list_watches')).content[0]!.text) as {
            watches: Array<{ id: string; status: string }>;
        };
        assert.equal(afterForbidden.watches.find((w) => w.id === watchId)?.status, 'ended');
        upstream.failPollWithForbidden = false;
        await callTool(worker.origin, readerKey, 'unwatch_event', { watch: watchId });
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
        const cb3 = await fetch(`${worker.origin}/oauth/callback?state=${encodeURIComponent(state3)}&code=code3`);
        assert.equal(cb3.status, 200);

        // Appears in GET /admin/servers without exposing token!
        const inv = await (await fetch(`${worker.origin}/admin/servers`, { headers: { authorization: 'Bearer ' + adminKey } })).json() as {
            servers: Array<{ name: string; source: string; authenticated: boolean }>;
        };
        assert.ok(inv.servers.some((s) => s.name === 'oauth-test' && s.source === 'oauth' && s.authenticated));

        // Calling list_event_types triggers automatic refresh (expiresIn=1 is within 60s lead window).
        const types = await callTool(worker.origin, readerKey, 'list_event_types', { server: 'oauth-test' });
        assert.ok(!types.isError, types.content[0]!.text);
        assert.ok(types.content[0]!.text.includes('thread.run_settled'));
        assert.ok(oauthSrv.refreshCount >= 1, 'should refresh expiring OAuth access token');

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

    test('concurrent 401s and a late 401 share one single-use OAuth refresh', async () => {
        const oldCount = oauthSrv.refreshCount;
        oauthSrv.rejectCurrentBearer(180);
        const results = await Promise.all(Array.from(
            { length: 3 },
            () => callTool(worker.origin, readerKey, 'list_event_types', { server: 'oauth-test' })
        ));
        for (const result of results) {
            assert.match(result.content[0]!.text, /thread\.run_settled/);
            assert.match(result.content[0]!.text, /"unavailable": \[\]/);
        }
        assert.equal(oauthSrv.refreshCount, oldCount + 1);
    });

    test('a timed-out starting subscription retires its hook and cleans up a late subscribe response', async () => {
        const mock = await startModernUpstream();
        const local = await startWorker({
            READER_KEY: readerKey, ADMIN_KEY: adminKey,
            UPSTREAM_SERVERS: JSON.stringify({ mock: { url: mock.url } }),
            NO_DEFAULT_DEMO: '1', MCP_EVENTS_DEV: '1', WEBHOOK_START_TIMEOUT_MS: '300'
        });
        let finishSubscribe = () => {};
        mock.waitForSubscribe = new Promise<void>((resolve) => { finishSubscribe = resolve; });
        const pending = callTool(local.origin, readerKey, 'watch_event', {
            server: 'mock', event: 'deploy.finished', arguments: { env: 'interrupt' }
        });
        try {
            await until(() => mock.subscriptions.length === 1);
            const starting = await listWatches(local.origin);
            assert.equal(starting.watches[0]?.status, 'starting');
            await until(async () => (await listWatches(local.origin)).watches[0]?.status === 'ended');
            assert.equal((await mock.sendWebhook(0, { eventId: 'too-late', name: 'deploy.finished' })).status, 410);
            finishSubscribe();
            const result = await pending;
            assert.ok(result.isError);
            assert.match(result.content[0]!.text, /ended before its subscription finished/);
            assert.deepEqual(mock.unsubscribed, [mock.subscriptions[0]!.url]);
        } finally {
            finishSubscribe();
            await pending.catch(() => {});
            await local.stop();
            await mock.close();
        }
    });

    test('startup recovery schedules cancellation of a legacy starting webhook with no deadline', async () => {
        const persist = mkdtempSync(join(tmpdir(), 'grok-worker-legacy-'));
        const vars = { READER_KEY: readerKey, ADMIN_KEY: adminKey, NO_DEFAULT_DEMO: '1' };
        let local = await startWorker(vars, { persist });
        try {
            await listWatches(local.origin);
            await local.stop();
            editLocalHub(persist, (db) => db.prepare(`
                INSERT INTO watches (id, server, event, arguments_json, mode, status, hook_id, hook_secret, headers_json, created_at, seen_json)
                VALUES ('w-123456', 'legacy', 'deploy.finished', '{}', 'webhook', 'starting', ?, ?, '[]', ?, '[]')
            `).run('b'.repeat(32), 'whsec_' + randomBytes(32).toString('base64'), new Date().toISOString()));
            local = await startWorker(vars, { persist });
            await until(async () => (await listWatches(local.origin)).watches[0]?.status === 'ended');
            const [watch] = (await listWatches(local.origin)).watches;
            assert.match(watch!.error!, /recovery deadline/);
            assert.equal((await fetch(`${local.origin}/hooks/${'b'.repeat(32)}`, { method: 'POST' })).status, 410);
            assert.equal((await listWatches(local.origin)).delivery.pending, 0);
        } finally {
            await local.stop();
            rmSync(persist, { recursive: true, force: true });
        }
    });

    test('due polls append healthy events while a stalled upstream is cut off after eight seconds', async () => {
        const persist = mkdtempSync(join(tmpdir(), 'grok-worker-parallel-'));
        const fast = await startModernUpstream();
        const slow = await startModernUpstream();
        const parallelRoutine = await startMockRoutine();
        const vars = {
            READER_KEY: readerKey, ADMIN_KEY: adminKey, NO_DEFAULT_DEMO: '1', MCP_EVENTS_DEV: '1', MIN_POLL_MS: '300000',
            GROK_ROUTINE_URL: parallelRoutine.url, GROK_ROUTINE_KEY: routineKey,
            UPSTREAM_SERVERS: JSON.stringify({ slow: { url: slow.url }, fast: { url: fast.url } })
        };
        let local = await startWorker(vars, { persist });
        try {
            for (const server of ['slow', 'fast']) {
                const watch = await callTool(local.origin, readerKey, 'watch_event', {
                    server, event: 'demo.button', arguments: { channel: server }
                });
                assert.ok(!watch.isError, watch.content[0]!.text);
            }
            await local.stop();
            // Give both watches the same due time after restarting the isolated Worker.
            editLocalHub(persist, (db) => db.prepare('UPDATE watches SET next_poll_ms = ?').run(Date.now()));
            slow.stallPollChannel = 'slow';
            fast.pollEvents.push({ eventId: 'fast-1', name: 'demo.button', timestamp: new Date().toISOString(), data: {} });
            local = await startWorker(vars, { persist });
            assert.equal((await fetch(`${local.origin}/admin/delivery/retry`, { method: 'POST', headers: adminHeaders })).status, 200);
            await until(() => slow.stalledPolls === 1, 4000);
            await until(async () => (await listWatches(local.origin)).watches.some((w) => w.events === 1), 4000);
            await until(() => parallelRoutine.calls.length === 1, 4000);
            assert.equal(slow.abortedPolls, 0, 'the healthy watch finishes while the slow request remains open');
            const trace = await (await fetch(`${local.origin}/admin/traces`, { headers: adminHeaders })).json() as {
                traces: Array<{ hop: string; server: string; status: string }>;
            };
            assert.ok(trace.traces.some((r) => r.hop === 'poll' && r.server === 'fast' && r.status === 'appended'));
            await until(() => slow.abortedPolls === 1, 10_000);
            await until(async () => (await listWatches(local.origin)).watches.some((w) => w.error === 'Poll exceeded 8000 ms.'));
        } finally {
            await local.stop();
            await Promise.all([fast.close(), slow.close(), parallelRoutine.close()]);
            rmSync(persist, { recursive: true, force: true });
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
            // Missing routine credentials -> routineConfigured: false without spinning alarms.
            const lw = JSON.parse((await callTool(strictWorker.origin, readerKey, 'list_watches')).content[0]!.text) as {
                delivery: { routineConfigured: boolean };
            };
            assert.equal(lw.delivery.routineConfigured, false);
        } finally {
            await strictWorker.stop();
            await pre.close();
        }

        const offWorker = await startWorker({ READER_KEY: readerKey, ADMIN_KEY: adminKey, MCP_EVENTS_OFF: '1' });
        try {
            const list = await mcpCall(offWorker.origin, readerKey, 'tools/list');
            assert.deepEqual((list.result as { tools: unknown[] }).tools, []);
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

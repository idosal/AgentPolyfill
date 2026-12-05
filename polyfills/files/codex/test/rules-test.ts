// The client rules one by one (ids in ../../core/docs/client-rules.md), on the shared client itself, against
// a file server in this process.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { createServer, type IncomingMessage, type RequestListener } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { isPublicAddress, lookupOnly } from '../../core/src/addresses.ts';
import { mcpFetch } from '../../core/src/connection.ts';
import { downloadAll, LIMITS, publish, targetSecrets, type Limits, type Outcome, type Saved } from '../../core/src/download.ts';
import { exactly, safeName, uniqueName } from '../../core/src/names.ts';
import { keepSecret } from '../../core/src/settings.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { holdsFile, marksFiles, withoutFiles } from '../../core/src/schema.ts';
import { downloadsOf, FILES_EXTENSION, offerOf, readTarget, requestFor, type DownloadTarget, type Origin } from '../../core/src/targets.ts';

type Json = Record<string, unknown>;
const BYTES = Buffer.from('id,total\n1,42\n2,17\n');
const digestOf = (b: Buffer) => ({ algorithm: 'sha-256', value: createHash('sha256').update(b).digest('base64url') });
const TARGET: Json = { name: 'orders.csv', mimeType: 'text/csv', size: BYTES.length, url: 'https://files.example.com/o?sig=abc', credentials: 'omit' };
const read = (v: Json): DownloadTarget => {
    const t = readTarget(v);
    assert.ok(!('refused' in t), JSON.stringify(t));
    return t;
};
const refused = (v: unknown, why?: RegExp) => {
    const t = readTarget(v);
    assert.ok('refused' in t, `accepted ${JSON.stringify(v)}`);
    if (why) assert.match(t.refused, why);
};

const made: string[] = [];
const closing: (() => void)[] = [];
after(() => {
    for (const c of closing) c();
    for (const d of made) rmSync(d, { recursive: true, force: true });
});
const temp = () => {
    const d = mkdtempSync(join(tmpdir(), 'mcp-files-rules-'));
    made.push(d);
    return d;
};
/** A file server on loopback, and the requests it got. */
async function files(handler: RequestListener): Promise<{ origin: string; seen: IncomingMessage[] }> {
    const seen: IncomingMessage[] = [];
    const server = createServer((req, res) => {
        seen.push(req);
        handler(req, res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closing.push(() => {
        server.closeAllConnections();
        server.close();
    });
    return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}
async function fetchAll(targets: Json[], from: Origin, o: { limits?: Partial<Limits>; signal?: AbortSignal; now?: number } = {}): Promise<{ outcomes: Outcome[]; dir: string; kept: string[]; folders: number }> {
    const dir = temp();
    let folders = 0;
    const outcomes = await downloadAll(targets.map(readTarget), { from, folder: async () => (folders++, dir), limits: { ...LIMITS, ...o.limits }, signal: o.signal, ...(o.now ? { now: () => o.now! } : {}) });
    return { outcomes, dir, kept: readdirSync(dir).sort(), folders };
}
const saved = (o: Outcome | undefined): Saved => {
    assert.ok(o && 'saved' in o, JSON.stringify(o));
    return o.saved;
};
const why = (o: Outcome | undefined): string => {
    assert.ok(o && 'notSaved' in o, JSON.stringify(o));
    return o.notSaved;
};
/** One file from a loopback server the person has allowed. */
async function one(handler: RequestListener, target: Json = {}, o: Parameters<typeof fetchAll>[2] = {}) {
    const s = await files(handler);
    const r = await fetchAll([{ ...TARGET, url: `${s.origin}/o`, ...target }], { allowed: new Set([s.origin]) }, o);
    return { ...r, ...s, outcome: r.outcomes[0] };
}
const send = (body: Buffer, headers: Json = {}, status = 200): RequestListener => (_req, res) => res.writeHead(status, headers as never).end(body);

// ---- Using the extension ----

test('K0, K2, K3, K4: used only with a server that offers a revision this client knows, on 2026-07-28 or later', () => {
    const caps = (settings: unknown) => ({ extensions: { [FILES_EXTENSION]: settings } });
    assert.equal(offerOf(caps({}), '2026-07-28').offered, true);
    assert.equal(offerOf(caps({ upload: {}, maxInlineBytes: 5, later: { x: 1 }, revision: null }), '2026-07-28').offered, true);
    for (const [c, revision] of [[caps({ revision: '2' }), '2026-07-28'], [caps({ revision: 3 }), '2026-07-28'], [caps({}), '2025-11-25'], [caps(null), '2026-07-28'], [{}, '2026-07-28'], [undefined, undefined]] as const) assert.equal(offerOf(c, revision).offered, false);
});

test('K6: a file argument is left out of a schema, with whatever can only be filled with a file', () => {
    const file = { type: 'object', 'x-mcp-file': {}, properties: { id: { type: 'string' } } };
    const text = { type: 'string' };
    const object = (properties: Json, required: string[] = []) => ({ type: 'object', properties, required });
    const plain = object({ a: text });
    assert.equal(withoutFiles(plain), plain);
    assert.deepEqual(withoutFiles(object({ a: text, f: file }, ['a'])), object({ a: text }, ['a']));
    assert.equal(withoutFiles(object({ f: file }, ['f'])), undefined);
    assert.deepEqual(withoutFiles(object({ f: { anyOf: [file, text] } }, ['f'])), object({ f: { anyOf: [text] } }, ['f']));
    assert.equal(withoutFiles(object({ f: { oneOf: [file, { type: 'array', items: file }] } }, ['f'])), undefined);
    assert.deepEqual(withoutFiles(object({ fs: { type: 'array', items: file }, a: text })), object({ a: text }));
    // Through definitions, one of them by way of another.
    const defs = { $defs: { File: file, Doc: object({ file: { $ref: '#/$defs/File' } }, ['file']), Text: text } };
    assert.deepEqual(withoutFiles({ ...object({ d: { $ref: '#/$defs/Doc' }, t: { $ref: '#/$defs/Text' } }), ...defs }), { ...object({ t: { $ref: '#/$defs/Text' } }), $defs: { Text: text } });
    assert.ok(!marksFiles(withoutFiles({ ...object({ a: text, f: file }), ...defs })));
});

test('K6: a file argument where a schema hides it deeper makes the tool one that cannot be called', () => {
    const file = { type: 'object', 'x-mcp-file': {} };
    for (const hidden of [{ properties: { a: { type: 'array', prefixItems: [file] } } }, { if: { required: ['a'] }, then: { properties: { f: file } } }, { patternProperties: { '^f': file } }, { properties: { a: { not: file } } }]) assert.equal(withoutFiles({ type: 'object', ...hidden }), undefined);
    // Definitions that need one another, in an order that takes a pass for each: it ends, and quickly.
    const chain = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`d${i}`, i === 4999 ? file : { type: 'object', properties: { next: { $ref: `#/$defs/d${i + 1}` } }, required: ['next'] }]));
    const start = Date.now();
    assert.equal(withoutFiles({ type: 'object', properties: { a: { $ref: '#/$defs/d0' } }, required: ['a'], $defs: chain }), undefined);
    assert.ok(Date.now() - start < 2000);
});

test('K7: a file written by hand is recognised in an argument that takes one, and nowhere else', () => {
    const file = { type: 'object', 'x-mcp-file': {} };
    const schema = { type: 'object', properties: { doc: { anyOf: [file, { type: 'string' }] }, via: { $ref: '#/$defs/Doc' }, record: { type: 'object' } }, $defs: { Doc: { type: 'object', properties: { file } } } };
    const byHand = { id: 'f', mimeType: 'text/plain', size: 3, data: 'YWJj' };
    assert.ok(holdsFile(schema, { doc: byHand }));
    assert.ok(holdsFile(schema, { via: { file: [byHand] } }));
    assert.ok(holdsFile(schema, { more: byHand }));
    assert.ok(!holdsFile(schema, { record: byHand }));
    // Where a mark can be about any argument, any argument is looked at.
    assert.ok(holdsFile({ type: 'object', properties: { doc: {} }, allOf: [{ properties: { doc: { anyOf: [file, { type: 'string' }] } } }] }, { doc: byHand }));
    assert.ok(!holdsFile(schema, { doc: { id: 'x', size: 3, note: 'mimeType' } }));
    assert.ok(!holdsFile({ type: 'object', properties: { record: { type: 'object' } } }, { more: byHand }));
});

// ---- Checking a target ----

test('T1: a target has to conform to its type, at every depth', () => {
    read(TARGET);
    read({ ...TARGET, name: null, digest: null, headers: null, expiresAt: null, path: null, _meta: { anything: 1 }, later: null });
    read({ ...TARGET, digest: digestOf(BYTES), expiresAt: '2026-11-04T18:30:00.5+02:00', headers: { 'x-a': 'b', 'x-c': null } });
    const { mimeType, size, credentials, url, ...rest } = TARGET;
    for (const missing of [{ ...rest, size, credentials, url }, { ...rest, mimeType, credentials, url }, { ...rest, mimeType, size, url }, { ...rest, mimeType, size, credentials }]) refused(missing);
    refused({ ...TARGET, path: '/a' }, /exactly one/);
    refused({ ...TARGET, method: 'GET' }, /does not define/);
    refused({ ...TARGET, digest: { ...digestOf(BYTES), bits: 256 } }, /digest/);
    refused({ ...TARGET, digest: { algorithm: 'md5', value: 'x' } }, /digest/);
    refused({ ...TARGET, digest: { algorithm: 'sha-256', value: `${digestOf(BYTES).value}=` } }, /digest/);
    for (const bad of [-1, 1.5, '20', 2 ** 60]) refused({ ...TARGET, size: bad }, /size/);
    for (const bad of ['2026-11-04T18:30:00', 'tomorrow', 5, '2026-13-40T99:00:00Z', '2026-02-30T00:00:00Z', '2026-11-04T24:00:00Z']) refused({ ...TARGET, expiresAt: bad }, /expiresAt/);
    refused({ ...TARGET, credentials: 'same-origin' }, /credentials/);
    refused({ ...TARGET, name: 5 }, /name/);
    refused({ ...TARGET, headers: ['a'] }, /headers/);
    for (const bad of [null, 'x', []]) refused(bad);
});

test('T2: only an absolute https url with no userinfo, or a path of plain segments', () => {
    for (const url of ['files.example.com/o', '/o', 'ftp://files.example.com/o', 'https://user@files.example.com/o', 'https://u:p@files.example.com/o', 'https://@files.example.com/o', 'https:\\\\files.example.com\\o', 'https://files.example.com/a b', ' https://files.example.com/o', 'https://files.example.com/\no', 'https://', 'file:///etc/passwd']) refused({ ...TARGET, url });
    const { url: _, ...noUrl } = TARGET;
    for (const path of ['/a', '/downloads/9f-_~.x', '/a/b/c', '/..a/.b']) assert.equal(read({ ...noUrl, path }).path, path);
    for (const path of ['a', '/', '//a', '/a/', '/a//b', '/.', '/..', '/a/../b', '/a/..', '/a?b', '/a%2e', '/a#b', '/é', '', '/a\n']) refused({ ...noUrl, path }, /path/);
    // Plain http isn't https, unless the person allows that loopback origin.
    const http = read({ ...TARGET, url: 'http://127.0.0.1:9/o' });
    const far = read({ ...TARGET, url: 'http://files.example.com/o' });
    assert.ok('refused' in requestFor(http, {}));
    assert.ok(!('refused' in requestFor(http, { allowed: new Set(['http://127.0.0.1:9']) })));
    assert.deepEqual(requestFor(far, { allowed: new Set(['http://files.example.com']) }), { refused: 'its address is not an https one' });
});

test('T3: a server may not set credentials, forbidden headers, or anything that is not a header', () => {
    for (const name of ['Authorization', 'cookie', 'Cookie2', 'HOST', 'Content-Length', 'Accept-Encoding', 'Transfer-Encoding', 'Proxy-Authorization', 'Sec-Fetch-Site', 'Origin', 'Referer', 'Via', 'TE', 'Permissions-Policy']) refused({ ...TARGET, headers: { [name]: 'x' } }, /may not set/);
    refused({ ...TARGET, headers: { 'X-HTTP-Method': 'trace' } }, /may not set/);
    for (const [name, value] of [['a b', 'x'], ['', 'x'], ['x-a', 'a\r\nb: c'], ['x-a', 'a\0'], ['x-a', ' a'], ['x-a', 'a\u0100'], ['x-a', 5]] as const) refused({ ...TARGET, headers: { [name]: value } }, /not a valid HTTP header/);
    assert.deepEqual(read({ ...TARGET, headers: { 'x-ms-version': '2026-01-01', 'X-HTTP-Method': 'PATCH' } }).headers.length, 2);
});

test('T4: no forwarding header on a request to the server\'s own address', () => {
    const { url: _, ...noUrl } = TARGET;
    for (const name of ['Forwarded', 'X-Original-URL', 'x-rewrite-url', 'X-HTTP-Method-Override', 'X-HTTP-Method', 'X-Method-Override', 'X-Forwarded-For', 'x-forwarded-anything']) {
        refused({ ...noUrl, path: '/a', headers: { [name]: 'x' } }, /forwarding header/);
        refused({ ...TARGET, credentials: 'include', headers: { [name]: 'x' } }, /forwarding header/);
        read({ ...TARGET, headers: { [name]: 'x' } });
    }
});

test('T7: a local server may only give an address, with no credentials', () => {
    const { url: _, ...noUrl } = TARGET;
    assert.ok(!('refused' in requestFor(read(TARGET), {})));
    assert.ok('refused' in requestFor(read({ ...TARGET, credentials: 'include' }), {}));
    assert.ok('refused' in requestFor(read({ ...noUrl, path: '/a' }), {}));
});

test('the list itself has to be one the extension defines', () => {
    assert.deepEqual(downloadsOf({ content: [] }), []);
    assert.deepEqual(downloadsOf({ _meta: { [FILES_EXTENSION]: null } }), []);
    for (const bad of [[], 'x', {}, { downloads: {} }]) assert.ok('refused' in downloadsOf({ _meta: { [FILES_EXTENSION]: bad } })[0]!);
    assert.equal(downloadsOf({ _meta: { [FILES_EXTENSION]: { downloads: [TARGET, 'x'] } } }).length, 2);
    // One far too long to be meant is refused as a whole, and costs nothing to read.
    const long = { _meta: { [FILES_EXTENSION]: { downloads: Array.from({ length: 20000 }, (_, i) => ({ ...TARGET, url: `https://files.example.com/${i}` })) } } };
    assert.deepEqual(downloadsOf(long).map((t) => 'refused' in t && t.refused), ['the server lists more files than this plugin reads']);
    assert.equal(targetSecrets(long, {}), undefined);
});

// ---- Credentials, addresses and paths ----

const MCP = { mcpAddress: new URL('https://mcp.example.com/team/mcp?tenant=7'), authorization: 'Bearer token-of-the-mcp-server' };
const authOf = (r: ReturnType<typeof requestFor>) => ('refused' in r ? r.refused : r.headers.find((h) => h[0] === 'Authorization')?.[1]);

test('C1, C2, C3: the credential goes only to the server\'s own origin, and only when asked for', () => {
    const { url: _, ...noUrl } = TARGET;
    const include = { credentials: 'include' };
    assert.equal(authOf(requestFor(read({ ...noUrl, path: '/f', ...include }), MCP)), MCP.authorization);
    assert.equal(authOf(requestFor(read({ ...TARGET, url: 'https://mcp.example.com/other', ...include }), MCP)), MCP.authorization);
    assert.equal(authOf(requestFor(read({ ...noUrl, path: '/f' }), MCP)), undefined);
    assert.equal(authOf(requestFor(read({ ...TARGET, url: 'https://mcp.example.com/other' }), MCP)), undefined);
    for (const url of ['https://mcp.example.com:8443/f', 'https://example.com/f', 'https://mcp.example.com.evil.test/f']) assert.match(String(authOf(requestFor(read({ ...TARGET, url, ...include }), MCP))), /another address/);
    // Nothing to attach: the request goes without.
    assert.equal(authOf(requestFor(read({ ...noUrl, path: '/f', ...include }), { mcpAddress: MCP.mcpAddress })), undefined);
});

test('P1, P3: a path is appended to the MCP address, whose query stays, over https or loopback only', () => {
    const { url: _, ...noUrl } = TARGET;
    const at = (mcp: string, allowed?: string[]) => {
        const r = requestFor(read({ ...noUrl, path: '/downloads/x' }), { mcpAddress: new URL(mcp), ...(allowed ? { allowed: new Set(allowed) } : {}) });
        return 'refused' in r ? 'refused' : r.url.href;
    };
    assert.equal(at('https://gateway.example.com/mcp/abc'), 'https://gateway.example.com/mcp/abc/downloads/x');
    assert.equal(at('https://gateway.example.com/mcp/abc/?a=1&b=2'), 'https://gateway.example.com/mcp/abc/downloads/x?a=1&b=2');
    assert.equal(at('https://gateway.example.com'), 'https://gateway.example.com/downloads/x');
    assert.equal(at('http://localhost:8080/mcp'), 'http://localhost:8080/mcp/downloads/x');
    assert.equal(at('http://[::1]:8080/mcp'), 'http://[::1]:8080/mcp/downloads/x');
    assert.equal(at('http://gateway.example.com/mcp'), 'refused');
    assert.equal(at('http://gateway.example.com/mcp', ['http://gateway.example.com']), 'http://gateway.example.com/mcp/downloads/x');
});

test('X2: with a list of allowed origins, an address outside it is refused; the server\'s own is not', () => {
    const { url: _, ...noUrl } = TARGET;
    const from = { ...MCP, allowed: new Set(['https://files.example.com']) };
    assert.ok(!('refused' in requestFor(read(TARGET), from)));
    assert.ok('refused' in requestFor(read({ ...TARGET, url: 'https://other.example.com/o' }), from));
    assert.ok(!('refused' in requestFor(read({ ...noUrl, path: '/f' }), from)));
});

test('A1: which addresses are public', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '192.0.0.9', '2606:4700:4700::1111', '2001:4860:4860::8888', '2001:20::1', '64:ff9b::808:808']) assert.ok(isPublicAddress(ip), ip);
    for (const ip of ['0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.168.1.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1', '255.255.255.255', '::', '::1', '::ffff:8.8.8.8', '::ffff:10.0.0.1', 'fe80::1', 'fe80::1%en0', 'fc00::1', 'fd12::1', 'ff02::1', '100::1', '2001:db8::1', '2001::1', '2002:a00:1::', '3fff::1', '64:ff9b::a00:1', '64:ff9b::7f00:1', '64:ff9b:1::1', 'not-an-address', '']) assert.ok(!isPublicAddress(ip), ip);
});

test('A1: the socket is given only the public addresses of a name, and none when there are none', async () => {
    const lookup = (found: string[], all: boolean, kind: 'public' | 'loopback' = 'public') =>
        new Promise<{ error?: string; result: unknown }>((done) =>
            lookupOnly(kind, (_host, _options, cb) => cb(null, found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))))('files.example.com', { all }, ((e: Error | null, result: unknown) => done({ error: e?.message, result })) as never)
        );
    assert.deepEqual((await lookup(['10.0.0.1', '8.8.8.8'], true)).result, [{ address: '8.8.8.8', family: 4 }]);
    assert.equal((await lookup(['10.0.0.1', '8.8.8.8'], false)).result, '8.8.8.8');
    assert.match((await lookup(['10.0.0.1', '::1'], true)).error!, /private or local/);
    // Plain http is allowed for being on this computer: wherever else a name such as "localhost" leads, it isn't.
    assert.deepEqual((await lookup(['8.8.8.8', '::1', '127.0.0.2'], true, 'loopback')).result, [{ address: '::1', family: 6 }, { address: '127.0.0.2', family: 4 }]);
    assert.match((await lookup(['10.0.0.1', '8.8.8.8'], true, 'loopback')).error!, /not on this computer/);
    const { url: _, ...noUrl } = TARGET;
    const only = (t: Json, from: Origin) => { const r = requestFor(read(t), from); return 'refused' in r ? r.refused : r.only; };
    assert.equal(only({ ...noUrl, path: '/f' }, { mcpAddress: new URL('http://localhost:8080/mcp') }), 'loopback');
    assert.equal(only({ ...TARGET, url: 'http://localhost:9/f' }, { allowed: new Set(['http://localhost:9']) }), 'loopback');
    assert.equal(only({ ...noUrl, path: '/f' }, { mcpAddress: new URL('https://10.0.0.1/mcp') }), undefined);
    assert.equal(only(TARGET, {}), 'public');
});

test('A1: an address on this computer is refused before anything is sent, by number and by name', async () => {
    const s = await files(send(BYTES));
    const port = new URL(s.origin).port;
    const r = await fetchAll(['127.0.0.1', 'localhost', '[::1]', '0x7f.1', '2130706433'].map((host) => ({ ...TARGET, url: `https://${host}:${port}/o` })), {});
    for (const o of r.outcomes) assert.match(why(o), /private or local network/);
    assert.equal(s.seen.length, 0);
    assert.deepEqual(r.kept, []);
});

// ---- Fetching and keeping a file ----

test('D1, D10, C2: a GET with the target\'s headers and nothing of ours; the file is private and not executable', async () => {
    const r = await one(send(BYTES), { headers: { 'x-ms-version': '2026-01-01' }, digest: digestOf(BYTES) });
    const file = saved(r.outcome);
    assert.equal(basename(file.path), 'orders.csv');
    assert.deepEqual(readFileSync(file.path), BYTES);
    assert.equal(file.digest, true);
    if (process.platform !== 'win32') assert.equal(statSync(file.path).mode & 0o777, 0o600);
    assert.deepEqual(r.kept, ['orders.csv']);
    const [req] = r.seen;
    assert.equal(req!.method, 'GET');
    assert.equal(req!.headers['x-ms-version'], '2026-01-01');
    assert.deepEqual(Object.keys(req!.headers).sort(), ['accept', 'accept-encoding', 'connection', 'host', 'user-agent', 'x-ms-version']);
});

test('D2, T5, T6: anything but 200 is a failure: a redirect is not followed, a challenge not answered', async () => {
    const elsewhere = await files(send(BYTES));
    for (const [status, headers, expected] of [
        [302, { location: `${elsewhere.origin}/o` }, /redirects/],
        [307, { location: '/again' }, /redirects/],
        [401, { 'www-authenticate': 'Bearer resource_metadata="https://evil.example/x"' }, /HTTP 401/],
        [403, {}, /HTTP 403/],
        [404, {}, /HTTP 404/],
        [206, {}, /HTTP 206/],
        [204, {}, /HTTP 204/],
        [500, {}, /HTTP 500/]
    ] as const) {
        const r = await one(send(status === 204 ? Buffer.alloc(0) : BYTES, headers, status));
        assert.match(why(r.outcome), expected);
        assert.equal(r.seen.length, 1);
        assert.deepEqual(r.kept, []);
    }
    assert.equal(elsewhere.seen.length, 0);
});

test('D4, D5: size and digest are checked on the whole decoded file, and a file that fails leaves nothing', async () => {
    for (const [encoding, body] of [['gzip', gzipSync(BYTES)], ['br', brotliCompressSync(BYTES)], ['gzip, br', brotliCompressSync(gzipSync(BYTES))], ['identity', BYTES]] as const) {
        const r = await one(send(body, { 'content-encoding': encoding }), { digest: digestOf(BYTES) });
        assert.deepEqual(readFileSync(saved(r.outcome).path), BYTES);
    }
    for (const [body, headers, target, expected] of [
        [BYTES.subarray(0, -1), {}, {}, /smaller/],
        [Buffer.concat([BYTES, BYTES]), {}, {}, /larger/],
        [gzipSync(Buffer.alloc(5_000_000)), { 'content-encoding': 'gzip' }, {}, /larger/],
        [Buffer.from(BYTES).fill(0x20), {}, { digest: digestOf(BYTES) }, /digest/],
        [gzipSync(BYTES).subarray(0, -9), { 'content-encoding': 'gzip' }, {}, /encoding is broken|smaller/],
        [BYTES, { 'content-encoding': 'compress' }, {}, /encoding/]
    ] as const) {
        const r = await one(send(body as Buffer, headers), target);
        assert.match(why(r.outcome), expected);
        assert.deepEqual(r.kept, []);
    }
    // An empty file is a file.
    assert.equal(saved((await one(send(Buffer.alloc(0)), { size: 0 })).outcome).size, 0);
});

test('a transfer that breaks off, stalls, runs too long or is cancelled leaves nothing', async () => {
    const broken = await one((_q, res) => {
        res.writeHead(200, { 'content-length': BYTES.length });
        res.write(BYTES.subarray(0, 4), () => res.destroy());
    });
    assert.match(why(broken.outcome), /ended before/);
    const stall: RequestListener = (_q, res) => void res.writeHead(200).write(BYTES.subarray(0, 4));
    const stalled = await one(stall, {}, { limits: { idleMs: 200 } });
    assert.match(why(stalled.outcome), /sent nothing|ended before/);
    const slow = await one(stall, {}, { limits: { totalMs: 200 } });
    assert.match(why(slow.outcome), /too long/);
    const silent = await one(() => {}, {}, { limits: { idleMs: 200 } });
    assert.match(why(silent.outcome), /sent nothing/);
    const gone = new AbortController();
    const cancelled = one((q, res) => (stall(q, res), setTimeout(() => gone.abort(), 50)), {}, { signal: gone.signal });
    assert.match(why((await cancelled).outcome), /cancelled/);
    for (const r of [broken, stalled, slow, await cancelled]) assert.deepEqual(r.kept, []);
});

test('a response that is refused is dropped, however much more it would send', async () => {
    for (const [status, headers] of [[404, {}], [302, { location: '/x' }], [200, { 'content-encoding': 'compress' }]] as const) {
        let closed = false;
        const r = await one((_q, res) => {
            res.on('close', () => (closed = true));
            res.writeHead(status, headers);
            const more = () => void (res.destroyed || (res.write(Buffer.alloc(65536)), setTimeout(more, 5)));
            more();
        });
        why(r.outcome);
        for (let i = 0; i < 50 && !closed; i++) await new Promise((d) => setTimeout(d, 20));
        assert.ok(closed, `HTTP ${status} was left open`);
    }
});

test('D6, D7: a name becomes a plain base name', () => {
    for (const [given, expected] of [
        ['Q3 report.pdf', 'Q3 report.pdf'],
        ['../../.ssh/authorized_keys', 'authorized_keys'],
        ['C:\\Windows\\evil.dll', 'evil.dll'],
        ['/etc/passwd', 'passwd'],
        ['..', 'file'],
        ['.', 'file'],
        ['', 'file'],
        [undefined, 'file'],
        ['a/', 'file'],
        ['.bashrc', '_bashrc'],
        ['...x', '_x'],
        ['a.txt:stream', 'a.txt_stream'],
        ['CON', '_CON'],
        ['nul.txt', '_nul.txt'],
        ['trail. . ', 'trail'],
        ['a\nb\u0000c.txt', 'abc.txt'],
        ['invoice\u202efdp.exe', 'invoicefdp.exe'],
        ['e\u0301.txt', '\u00e9.txt'],
        ['a\u034f\u{1d173}\u2800b.txt', 'ab.txt'],
        ['日本語.csv', '日本語.csv']
    ] as const) assert.equal(safeName(given), expected);
    const long = safeName(`${'é'.repeat(500)}.csv`);
    assert.ok(Buffer.byteLength(long) <= 200 && long.endsWith('.csv'));
});

test('D9: two files of one name are both kept, and a file that is there already is not replaced', async () => {
    const taken = new Set<string>();
    assert.deepEqual(['a.csv', 'A.CSV', 'a.csv', 'b', 'b'].map((n) => uniqueName(n, taken)), ['a.csv', 'A-2.CSV', 'a-3.csv', 'b', 'b-2']);
    const s = await files((req, res) => void res.end(Buffer.from(req.url === '/1' ? 'one' : 'two')));
    const from = { allowed: new Set([s.origin]) };
    const both = await fetchAll(['/1', '/2'].map((p) => ({ ...TARGET, size: 3, url: s.origin + p })), from);
    assert.deepEqual(both.outcomes.map((o) => readFileSync(saved(o).path, 'utf8')), ['one', 'two']);
    assert.deepEqual(both.kept, ['orders-2.csv', 'orders.csv']);
    const dir = temp();
    // An exclusive fallback copy also preserves an existing destination.
    const noLinks = async () => { throw Object.assign(new Error('no links here'), { code: 'ENOTSUP' }); };
    writeFileSync(join(dir, 'part'), 'new');
    await publish(join(dir, 'part'), join(dir, 'a.csv'), noLinks);
    assert.deepEqual(readdirSync(dir), ['a.csv']);
    writeFileSync(join(dir, 'part'), 'newer');
    await assert.rejects(publish(join(dir, 'part'), join(dir, 'a.csv'), noLinks), /there already/);
    assert.equal(readFileSync(join(dir, 'a.csv'), 'utf8'), 'new');
    for (const f of readdirSync(dir)) rmSync(join(dir, f));
    writeFileSync(join(dir, 'orders.csv'), 'mine');
    const [o] = await downloadAll([read({ ...TARGET, size: 3, url: `${s.origin}/1` })], { from, folder: async () => dir });
    assert.match(why(o), /there already/);
    assert.deepEqual(readdirSync(dir), ['orders.csv']);
    assert.equal(readFileSync(join(dir, 'orders.csv'), 'utf8'), 'mine');
});

test('D11: an address past its expiresAt is not asked', async () => {
    const at = Date.parse('2026-12-03T12:00:00Z');
    const late = await one(send(BYTES), { expiresAt: '2026-12-03T11:59:59Z' }, { now: at });
    assert.match(why(late.outcome), /expired/);
    assert.equal(late.seen.length, 0);
    assert.equal(late.folders, 0);
    saved((await one(send(BYTES), { expiresAt: '2026-12-03T14:00:01+02:00' }, { now: at })).outcome);
});

test('X3, X4: a result has a limit on its files and their bytes', async () => {
    const s = await files(send(BYTES));
    const many = Array.from({ length: 4 }, (_, i) => ({ ...TARGET, url: `${s.origin}/${i}` }));
    const from = { allowed: new Set([s.origin]) };
    const few = await fetchAll(many, from, { limits: { files: 2 } });
    assert.deepEqual(few.outcomes.map((o) => 'saved' in o), [true, true, false, false]);
    assert.match(why(few.outcomes[3]), /only the first 2 files/);
    const small = await fetchAll(many, from, { limits: { bytes: BYTES.length * 2 + 1 } });
    assert.deepEqual(small.outcomes.map((o) => 'saved' in o), [true, true, false, false]);
    assert.match(why(small.outcomes[2]), /past the limit/);
    assert.equal(s.seen.length, 4);
});

test('X3: what a file that failed took counts towards the limit too', async () => {
    const s = await files(send(BYTES));
    const bad = Array.from({ length: 4 }, (_, i) => ({ ...TARGET, url: `${s.origin}/${i}`, digest: digestOf(Buffer.from('something else')) }));
    const r = await fetchAll(bad, { allowed: new Set([s.origin]) }, { limits: { bytes: BYTES.length * 2 + 1 } });
    assert.deepEqual(r.outcomes.map(why).map((w) => /digest/.test(w)), [true, true, false, false]);
    assert.match(why(r.outcomes[2]), /past the limit/);
    assert.equal(s.seen.length, 2);
    // Files that are kept count as what they take on disk, however they were sent.
    const zipped = await files(send(gzipSync(BYTES), { 'content-encoding': 'gzip' }));
    const exact = await fetchAll([0, 1].map((i) => ({ ...TARGET, url: `${zipped.origin}/${i}` })), { allowed: new Set([zipped.origin]) }, { limits: { bytes: BYTES.length * 2 } });
    assert.equal(exact.kept.length, 2);
    // So does what arrives and unpacks to nothing: a compressed file isn't allowed to be much longer than the file.
    const empty = gzipSync(Buffer.alloc(0));
    const padded = await one((_q, res) => {
        res.writeHead(200, { 'content-encoding': 'gzip' });
        const more = () => void (res.destroyed || (res.write(Buffer.concat(Array(5000).fill(empty))), setTimeout(more, 1)));
        more();
    });
    assert.match(why(padded.outcome), /larger/);
});

test('an answer that says only "accepted" is not read, however much it would send; a redirect is followed only at the start', async () => {
    let closed = 0;
    const s = await files((req, res) => {
        if (req.url === '/moved') return void res.writeHead(307, { location: '/mcp' }).end();
        res.on('close', () => closed++);
        res.writeHead(202, { 'content-type': 'text/event-stream' });
        const more = () => void (res.destroyed || (res.write(`data: ${'x'.repeat(1000)}\n\n`), setTimeout(more, 5)));
        more();
    });
    const at = { url: new URL(`${s.origin}/moved`), opened: false };
    const post = (id?: number) => mcpFetch(at)('http://the-sdk-says.example', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id, method: 'x' }) });
    for (const id of [1, undefined]) assert.equal(await (await post(id)).text(), '');
    assert.equal(at.url.pathname, '/mcp');
    for (let i = 0; i < 50 && closed < 2; i++) await new Promise((d) => setTimeout(d, 20));
    assert.equal(closed, 2);
    at.url = new URL(`${s.origin}/moved`);
    at.opened = true;
    const seen = s.seen.length;
    await assert.rejects(post(2), /redirects/);
    assert.equal(s.seen.length, seen + 1);
});

test('what is shown of an argument leaves nothing unseen', () => {
    assert.deepEqual(exactly('{\n  "a": "b c"\n}'), { text: '{\n  "a": "b c"\n}', escaped: false });
    assert.equal(exactly('a\tb\u00a0c\u3000d\u034fe\u{1d173}f\u2800g\u2028h\ue000').text, 'a\\u{9}b\\u{a0}c\\u{3000}d\\u{34f}e\\u{1d173}f\\u{2800}g\\u{2028}h\\u{e000}');
});

test('one refused target does not keep the others from being fetched', async () => {
    const s = await files(send(BYTES));
    const r = await fetchAll([{ ...TARGET, method: 'PUT' }, { ...TARGET, url: `${s.origin}/o` }], { allowed: new Set([s.origin]) });
    assert.match(why(r.outcomes[0]), /does not define/);
    saved(r.outcomes[1]);
});

test('K5, X1: every address and credential-like header of a result is known, refused targets included', () => {
    const { url: _, ...noUrl } = TARGET;
    const result = { _meta: { [FILES_EXTENSION]: { downloads: [{ ...TARGET, headers: { 'x-token': 'a-long-secret-value', accept: 'text/csv' } }, { ...noUrl, path: '/downloads/x' }, { url: 'http://refused.example/secret', bad: 1 }, 'x', null] } } };
    const found = targetSecrets(result, MCP)!;
    assert.ok(found.includes('?sig=abc') && !found.includes('abc'));
    for (const s of [TARGET.url, 'a-long-secret-value', '/downloads/x', 'https://mcp.example.com/team/mcp/downloads/x?tenant=7', 'http://refused.example/secret']) assert.ok(found.includes(s as string), s as string);
    assert.ok(!found.includes('text/csv'));
    assert.deepEqual(targetSecrets({ content: [] }, MCP), []);
});

test('a secret is taken out of text also as JSON writes it, quotes and backslashes escaped', () => {
    const value = 'Bearer tok"en\\with-quote-and-slash';
    keepSecret({ servers: { shop: { url: 'https://shop.example/mcp', headers: { Authorization: value } } }, skipped: {} }, '/downloads');
    assert.ok(!secrets.scrub(value).includes('tok"en'));
    const json = JSON.stringify({ default: value });
    assert.ok(!secrets.scrub(json).includes('with-quote-and-slash'), secrets.scrub(json));
});

test('concurrent publishers on a filesystem without hard links preserve the first file', async () => {
    const dir = temp();
    const dest = join(dir, 'winner');
    const noLinks = async () => { throw Object.assign(new Error('no hard links'), { code: 'ENOTSUP' }); };
    const parts = Array.from({ length: 12 }, (_, i) => join(dir, 'part-' + i));
    for (const part of parts) writeFileSync(part, basename(part));
    const attempts = await Promise.allSettled(parts.map((part) => publish(part, dest, noLinks)));
    const winners = parts.filter((_, i) => attempts[i]!.status === 'fulfilled');
    assert.deepEqual(winners.map((part) => basename(part)), [readFileSync(dest, 'utf8')]);
    for (const attempt of attempts) if (attempt.status === 'rejected') assert.match(String(attempt.reason), /there already/);
});

test('a failed fallback copy removes its partial destination', async (t) => {
    const dir = temp();
    const part = join(dir, 'source.part');
    const dest = join(dir, 'result');
    writeFileSync(part, 'whole file');
    const noLinks = async () => { throw Object.assign(new Error(), { code: 'ENOTSUP' }); };
    const error = new Error('interrupted copy');
    // Exercise a partial native copy as well if the platform fallback uses copyFile.
    const copy = t.mock.method(fsPromises, 'copyFile', async () => {
        writeFileSync(dest, 'partial', { flag: 'wx' });
        throw error;
    });
    const read = t.mock.method(fs, 'createReadStream', () => Readable.from((async function* () {
        yield Buffer.from('partial');
        throw error;
    })()));
    syncBuiltinESMExports();
    try {
        await assert.rejects(publish(part, dest, noLinks), error);
        assert.deepEqual(readdirSync(dir), ['source.part']);
    } finally {
        copy.mock.restore();
        read.mock.restore();
        syncBuiltinESMExports();
    }
});

test('a published fallback copy succeeds and logs a failed part cleanup', async (t) => {
    const dir = temp();
    const part = join(dir, 'source.part');
    const dest = join(dir, 'result');
    writeFileSync(part, 'whole file');
    const noLinks = async () => { throw Object.assign(new Error(), { code: 'ENOTSUP' }); };
    const remove = t.mock.method(fsPromises, 'unlink', async () => { throw Object.assign(new Error(), { code: 'EACCES' }); });
    syncBuiltinESMExports();
    try {
        const logs: string[] = [];
        await publish(part, dest, noLinks, { log: (message) => logs.push(message) });
        assert.equal(readFileSync(dest, 'utf8'), 'whole file');
        assert.equal(remove.mock.callCount(), 1);
        assert.equal(logs.length, 1);
        assert.match(logs[0]!, /temporary file/);
        assert.ok(!logs[0]!.includes(dir));
    } finally {
        remove.mock.restore();
        syncBuiltinESMExports();
    }
});

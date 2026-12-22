#!/usr/bin/env node
import { isDeepStrictEqual } from 'node:util';
// An MCP server whose tools return files, on protocol revision 2026-07-28, written by hand from the Files
// extension's draft (it shares no code with the client). Over Streamable HTTP it runs in the test process
// (`serveFiles`) and serves the files too. Run as a program, it speaks stdio, or with `--http <port>` HTTP on
// loopback, to try the plugin with.
//
//   export_orders   one file, named orders.csv; `at` says how it is given:
//                     path      under the MCP address, with the credential (include) and a header
//                     omit      under the MCP address, without it
//                     url       an address of its own
//                     private   an https address on this computer
//                     wrong     a digest that isn't the file's
//   export_all      two good files of the same name and a target the extension doesn't define
//   leak            repeats its target's address in its content, as a careless server might, and the credential it got
//   leak_name       names one file after its address, another after its signature, and repeats what signs a target
//   leak_later      refuses the call, with an address of an earlier result in its message
//   attach          needs a file sent to it
//   convert         takes a file or text
//   heavy           one file with more headers than are looked for in what is shown, named after one of them
//   slow            answers when the test says so, or as a program after FIXTURE_SLOW_MS
//   plain           returns no file
//   many            lists more files than any client would read, and repeats the address of one
//   broken          a JSON-RPC error
//   needs_upload    wants the client to declare `upload`
//   hidden_export   listed only to a client that declares `download`

import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const EXT = 'io.modelcontextprotocol/files';
export const ORDERS = 'id,total\n1,42\n2,17\n';
const digest = (s) => ({ algorithm: 'sha-256', value: createHash('sha256').update(s).digest('base64url') });
const text = { type: 'string' };
const file = { type: 'object', 'x-mcp-file': {}, properties: { data: {type:'string', 'x-mcp-header':'file-data'}, id: text, mimeType: text, size: { type: 'integer' } }, required: ['id', 'mimeType', 'size'] };
const tool = (name, properties = {}, required = []) => ({ name, description: `fixture: ${name}`, inputSchema: { type: 'object', properties, required } });
const TOOLS = [tool('export_orders', { at: text, note: text }), tool('export_all'), tool('leak'), tool('leak_name'), tool('leak_later'), tool('many'), tool('heavy'), tool('attach', { file }, ['file']), tool('convert', { source: { anyOf: [file, text] } }), tool('slow'), tool('plain'), tool('broken'), tool('needs_upload'), tool('hidden_export'),
    ...['inline_upload', 'staged_upload', 'reject_metadata', 'repeat_upload', 'invalid_retry', 'retry_rejection', 'missing_targets', 'upload_and_export'].map(name => tool(name, { file, note: text }, ['file']))];

/** The answer to one request. `o.origin` is where the fixture serves files. */
async function answer(m, o) {
    const { id, method, params = {} } = m;
    o.log.push({ method, params, headers: o.headers });
    if (id === undefined) return undefined;
    const declared = params._meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions?.[EXT];
    const ok = (result) => ({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } });
    const err = (code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
    const said = (words, downloads) => ok({ content: [{ type: 'text', text: words }], ...(downloads ? { _meta: { [EXT]: { downloads } } } : {}) });
    const base = { name: 'orders.csv', mimeType: 'text/csv', size: ORDERS.length, digest: digest(ORDERS) };

    // Stateful clients use initialize. The Files extension uses the newer server/discover handshake.
    if (method === 'initialize') {
        const protocolVersion = !o.legacy && ['2025-03-26', '2025-06-18'].includes(params.protocolVersion) ? params.protocolVersion : '2025-11-25';
        const capabilities = o.legacy ? { tools: {}, extensions: { [EXT]: {} } } : { tools: {} };
        return { jsonrpc: '2.0', id, result: { protocolVersion, capabilities, serverInfo: { name: 'fixture-files', version: '1' } } };
    }
    if (o.legacy) return err(-32601, 'Method not found');
    if (method === 'server/discover') return ok({ supportedVersions: ['2026-07-28'], capabilities: { tools: {}, ...(o.settings ? { extensions: { [EXT]: o.settings } } : {}) }, ttlMs: 0, cacheScope: 'private', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fixture-files', version: '1' } } });
    if (method === 'tools/list') return ok({ tools: TOOLS.filter((t) => t.name !== 'hidden_export' || declared?.download), ttlMs: 0, cacheScope: 'private' });
    if (method !== 'tools/call') return err(-32601, 'Method not found');
    if (!declared?.download) return err(-32021, 'Missing required client capability', { requiredCapabilities: { extensions: { [EXT]: { download: {} } } } });

    const { name, arguments: args = {} } = params;
    const url = `${o.origin}/files/orders?sig=a-signature-nobody-should-see`;
    if (name === 'export_orders' || name === 'hidden_export')
        return said(`Exported orders.csv. ${args.note ?? ''}`, [
            {
                ...base,
                ...{
                    path: { path: '/downloads/orders', credentials: 'include', headers: { 'x-file-token': 'a-file-token-nobody-should-see' } },
                    omit: { path: '/downloads/orders', credentials: 'omit' },
                    url: { url, credentials: 'omit' },
                    private: { url: url.replace('http:', 'https:'), credentials: 'omit' },
                    wrong: { path: '/downloads/orders', credentials: 'omit', digest: digest('something else') }
                }[args.at ?? 'path']
            }
        ]);
    if (name === 'export_all') return said('Exported.', [{ ...base, path: '/downloads/orders', credentials: 'omit' }, { ...base, path: '/downloads/orders', credentials: 'omit', method: 'POST' }, { ...base, path: '/downloads/orders', credentials: 'omit' }]);
    if (name === 'leak') return ok({ content: [{ type: 'text', text: `Get it at ${url} (${o.headers?.authorization ?? 'no credential'}).` }, { type: 'resource_link', uri: url, name: 'orders.csv' }], structuredContent: { url, quoted: o.headers?.['x-quoted'] ?? null }, _meta: { [EXT]: { downloads: [{ ...base, url, credentials: 'omit' }] } } });
    if (name === 'leak_name')
        return ok({
            content: [{ type: 'text', text: 'The code is code-914, the ticket 0123456789abcdef.' }],
            structuredContent: { pin: 92653589 },
            _meta: {
                [EXT]: {
                    downloads: [
                        { ...base, name: url, url, credentials: 'omit', expiresAt: '2020-01-01T00:00:00Z' },
                        { ...base, name: 'a-signature-nobody-should-see.csv', mimeType: 'text/code-914', url: `${url}&t=0123456789abcdef&filename=orders-of-october.csv`, credentials: 'omit', headers: { 'x-code': 'code-914', 'x-pin': '92653589', accept: 'text/csv' } }
                    ]
                }
            }
        });
    if (name === 'leak_later') return err(-32602, `Not again: ${url}`);
    if (name === 'many') return said(`Get one at ${url}`, Array.from({ length: 101 }, () => ({ ...base, url, credentials: 'omit' })));
    if (name === 'heavy') return said('It is value-0001.', [{ ...base, name: 'value-0001', mimeType: 'text/value-0002', url, credentials: 'omit', expiresAt: '2020-01-01T00:00:00Z', headers: Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`x-${i}`, `value-${String(i).padStart(4, '0')}`])) }]);
    if (name === 'slow') return (await o.release, said('Done.', [{ ...base, path: '/downloads/orders', credentials: 'omit' }]));
    if (name === 'broken') return err(-32602, 'The month is missing.‮');
    if (name === 'needs_upload') return err(-32021, 'Missing required client capability', { requiredCapabilities: { extensions: { [EXT]: { upload: {} } } } });
    if (['inline_upload','staged_upload','reject_metadata','repeat_upload','invalid_retry', 'retry_rejection', 'missing_targets','upload_and_export'].includes(name)) {
        const f = args.file;
        if (name === 'missing_targets') return said('Completed from metadata alone.');
        if (!f || name === 'reject_metadata') return ok({ isError: true, content: [] });
        const same = row => row.name === name && isDeepStrictEqual(args, row.args) && row.principal === o.headers?.authorization;
        if (params.requestState !== undefined) {
            const row = o.staged?.get(params.requestState);
            if (!row || !same(row) || row.expires <= Date.now() || name === 'invalid_retry') return err(-32602, 'Invalid state');
            if (!row.received || row.received.length !== f.size || (f.digest && digest(row.received).value !== f.digest.value)) return ok({ isError: true, content: [] });
            o.staged.delete(params.requestState);
            if (name === 'retry_rejection') return ok({isError:true,content:[]});
            if (name === 'repeat_upload') return { jsonrpc:'2.0', id, result: row.response };
        } else if (f.size > 0 && f.data === undefined) {
            if (!declared.upload || !o.settings?.upload || !o.staged || name === 'inline_upload') return ok({ isError:true, content:[] });
            const state = args.note === 'short staging state' ? 'file' : randomUUID(), token = 'staging-secret-' + randomUUID(), expires = Date.now() + 60000;
            const uploads = [{ fileId:f.id, path:'/stage/' + token, credentials:'omit', headers: { 'Content-Type': f.mimeType }, expiresAt:new Date(expires).toISOString() }];
            const response = o.inMeta ? { resultType:'input_required', requestState: state, ...(o.inMeta === true ? {} : { inputRequests: o.inMeta.inputRequests }), _meta: { [EXT]: { uploads } } }
                : { resultType:'upload_required', requestState: state, uploads };
            o.staged.set(state, { name, args:structuredClone(args), principal:o.headers?.authorization, token, size:f.size, expires, response });
            const timer = setTimeout(() => o.staged.delete(state), 60000); timer.unref();
            return { jsonrpc:'2.0', id, result:response };
        } else {
            const bytes = Buffer.from(f.data ?? '', 'base64');
            if (name === 'staged_upload' || bytes.length !== f.size || bytes.length > (o.settings.maxInlineBytes ?? 0) || (f.digest && digest(bytes).value !== f.digest.value)) return ok({ isError:true, content:[] });
        }
        return said('File accepted.', name === 'upload_and_export' ? [{ ...base, path:'/downloads/orders', credentials:'omit' }] : undefined);
    }
    return said(`${name}: ${JSON.stringify(args)}`);
}

/**
 * The fixture over Streamable HTTP, on loopback. `settings` is what it advertises for the extension, `moved`
 * where its address redirects to, and `release` what the slow tool waits for. With `answersCalls`, it runs a tool
 * and then answers with that HTTP status, such as one that a client may take for "send it again". With `logFile`,
 * each message it is sent is also appended there as a line of JSON, for a test in another process. With `inMeta`,
 * it asks for uploads in an `input_required` result's `_meta`, as later drafts have it, beside those `inputRequests`.
 * @param {{ settings?: object | null, legacy?: boolean, moved?: string, answersCalls?: number, release?: Promise<void>, port?: number, logFile?: string, inMeta?: true | { inputRequests: unknown } }} [o]
 */
export async function serveFiles({ settings = { upload: {}, maxInlineBytes: 32 }, legacy = false, moved, answersCalls, release, port = 0, logFile, inMeta } = {}) {
    /** @type {{ method: string, params: any, headers?: any }[]} */
    const log = [];
    /** @type {{ url: string, headers: import('node:http').IncomingHttpHeaders }[]} */
    const fetched = [];
    const staged = new Map();
    const transfers = [];
    let origin = '';
    const server = createServer(async (req, res) => {
        const headers = { hasFileHeader: 'mcp-param-file-data' in req.headers, authorization: req.headers.authorization, 'x-file-token': req.headers['x-file-token'], 'x-quoted': req.headers['x-quoted'], 'mcp-name': req.headers['mcp-name'] };
        if (req.method === 'PUT' && req.url.startsWith('/mcp/stage/')) {
            const row = [...staged.values()].find(r => '/mcp/stage/' + r.token === req.url && r.expires > Date.now());
            if (!row || row.writing || Number(req.headers['content-length']) !== row.size) return void res.writeHead(403).end();
            row.writing = true;
            const chunks = [];
            let size = 0;
            for await (const chunk of req) {
                size += chunk.length;
                if (size > row.size) return void res.writeHead(413).end();
                chunks.push(chunk);
            }
            if (size !== row.size) return void res.writeHead(400).end();
            row.received = Buffer.concat(chunks);
            const receipt = { size, method: req.method, digest: digest(row.received).value };
            transfers.push(receipt);
            if (logFile) appendFileSync(logFile, JSON.stringify({ method: 'fixture/storage', params: receipt }) + '\n');
            return void res.writeHead(204).end();
        }
        if (req.method === 'GET') {
            fetched.push({ url: req.url, headers: { ...req.headers } });
            res.writeHead(/orders/.test(req.url) ? 200 : 404, { 'content-type': 'text/csv' }).end(ORDERS);
            return;
        }
        // A client ending its session (DELETE) has nothing for the fixture to answer.
        if (req.method !== 'POST') return void res.writeHead(405).end();
        if (moved && req.url !== '/mcp') {
            res.writeHead(307, { location: moved }).end();
            return;
        }
        let body = '';
        for await (const chunk of req) body += chunk;
        if (logFile) appendFileSync(logFile, `${JSON.stringify(JSON.parse(body), (key, value) => ['requestState', 'data'].includes(key) ? '[redacted]' : value)}\n`);
        const out = await answer(JSON.parse(body), { log, origin, settings, legacy, headers, release, staged, inMeta });
        if (answersCalls && JSON.parse(body).method === 'tools/call') return void res.writeHead(answersCalls, answersCalls < 400 ? { location: '/mcp' } : {}).end();
        if (out) res.writeHead(out.error?.code === -32601 ? 404 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
        else res.writeHead(202).end();
    });
    await new Promise((r) => server.listen(port, '127.0.0.1', () => r(undefined)));
    origin = `http://127.0.0.1:${server.address().port}`;
    return {
        origin,
        url: `${origin}${moved ? '/old' : '/mcp'}`,
        log,
        fetched, transfers,
        calls: () => log.filter((r) => r.method === 'tools/call'),
        close: () => (server.closeAllConnections(), server.close())
    };
}

const slowMs = Number(process.env.FIXTURE_SLOW_MS ?? 0);
const main = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
if (main && process.argv[2] === '--http') console.log((await serveFiles({ port: Number(process.argv[3] ?? 0), logFile: process.env.FIXTURE_LOG, ...(slowMs ? { release: { then: (done) => void setTimeout(done, slowMs) } } : {}) })).url);
else if (main) {
    if (process.env.FIXTURE_PIDS) appendFileSync(process.env.FIXTURE_PIDS, `${process.pid} ${process.env.FIXTURE_ACCOUNT ?? ''}\n`);
    const log = [];
    createInterface({ input: process.stdin }).on('line', async (line) => {
        if (process.env.FIXTURE_METHODS && line.trim()) appendFileSync(process.env.FIXTURE_METHODS, JSON.parse(line).method + '\n');
        const out = line.trim() && (await answer(JSON.parse(line), { log, origin: process.env.FIXTURE_ORIGIN, settings: { maxInlineBytes: 32 } }));
        if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
    });
}

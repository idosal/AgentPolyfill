// PDF Tools (https://github.com/Open-Document-Alliance/PDF-Tools, MIT), run from a checkout: its own MCP
// server and its own side of the Files extension, with its own in-memory file store. Only the plumbing is
// here: an HTTP port on loopback for its handler, and for the store's addresses, which its hosted service
// leaves to S3.
//
//   node pdf-tools-server.mjs <checkout>        prints its port

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const checkout = process.argv[2] ?? '';
/** @param {string} path @returns {Promise<any>} */
const from = (path) => import(pathToFileURL(path).href);
const { createMcpHandler } = await from(createRequire(join(checkout, 'package.json')).resolve('@modelcontextprotocol/server'));
const { createRemoteServer } = await from(join(checkout, 'remote/server.mjs'));
const { createFilesHandler } = await from(join(checkout, 'remote/files.mjs'));
const { createMemoryFileStore } = await from(join(checkout, 'remote/file-store.mjs'));
const { parseSealingKeys } = await from(join(checkout, 'remote/sealed.mjs'));

/** @type {any} */
let store;
/** @type {any} */
let handler;
const http = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname.startsWith('/dl/')) {
        const bytes = store.fetchDownload(decodeURIComponent(url.pathname.slice('/dl/'.length)));
        res.writeHead(bytes ? 200 : 404, { 'content-type': 'application/pdf' }).end(bytes ?? undefined);
        return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const answer = await handler.fetch(new Request(url, { method: req.method, headers: /** @type {any} */ (req.headers), ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
});
http.listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (http.address());
    store = createMemoryFileStore({ origin: `http://127.0.0.1:${port}` });
    const files = createFilesHandler({ store, keys: parseSealingKeys(`f1:${'a1'.repeat(32)}`) });
    handler = createMcpHandler((/** @type {any} */ { era }) => createRemoteServer({ era, files }));
    console.log(port);
});

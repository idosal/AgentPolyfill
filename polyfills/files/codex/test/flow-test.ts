// The helper as Codex runs it, against the fixture server: consent, saving, what reaches the model and the
// log, and which servers it uses.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { ORDERS, serveFiles } from './fixture-files-server.mjs';
import { choose, FakeCodex, FIXTURE, HELPER, httpServer, temp, waitFor } from './harness.ts';

type Fixture = Awaited<ReturnType<typeof serveFiles>>;
const open: { close: () => unknown }[] = [];
after(async () => {
    for (const x of open.reverse()) await x.close();
});
async function fixture(o: Parameters<typeof serveFiles>[0] = {}): Promise<Fixture> {
    const f = await serveFiles(o);
    open.push(f);
    return f;
}
async function codex(config: string, env: Record<string, string> = {}): Promise<FakeCodex> {
    const c = new FakeCodex(config, env);
    open.push(c);
    await c.initialize();
    return c;
}
const TOKEN = 'Bearer the-token-in-the-config';
const capsOf = (r: { params: Record<string, any> }) => r.params._meta?.['io.modelcontextprotocol/clientCapabilities'];

test('a file is saved once the person says so, with what they were shown', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url, `http_headers = { Authorization = "${TOKEN}" }`));
    const r = await c.fetch('export_orders', { at: 'path', note: 'October' });
    assert.ok(!r.isError);
    assert.equal(r.saved.length, 1);
    assert.equal(readFileSync(r.saved[0]!, 'utf8'), ORDERS);
    assert.equal(basename(r.saved[0]!), 'orders.csv');
    assert.equal(dirname(dirname(r.saved[0]!)), c.downloads);
    assert.match(r.text, /orders\.csv" \(19 bytes, text\/csv; its size and digest are the ones the server gave\)/);
    assert.equal(r.content[0]!.text, 'Exported orders.csv. October');
    // One question, showing the server, the tool, the arguments, and where files go.
    assert.equal(c.asked.length, 1);
    const asked = String(c.asked[0]!.message);
    for (const part of ['Call export_orders on the MCP server "shop"', '"note": "October"', c.downloads, '10 files and 256 MB', 'from shop\'s own address, or any public address shop names']) assert.ok(asked.includes(part), part);
    assert.ok(!asked.includes('without a sign-in'));
    // K1: the extension is declared on every request, and only the side this plugin has.
    assert.deepEqual([...new Set(f.log.map((x) => x.method))].sort(), ['server/discover', 'tools/call', 'tools/list']);
    for (const x of f.log) assert.deepEqual(capsOf(x), { extensions: { 'io.modelcontextprotocol/files': { upload: {}, download: {} } } });
    // C1: the server's own address gets the credential it asked for, and its header.
    assert.equal(f.fetched.length, 1);
    assert.equal(f.fetched[0]!.url, '/mcp/downloads/orders');
    assert.equal(f.fetched[0]!.headers.authorization, TOKEN);
    assert.equal(f.fetched[0]!.headers['x-file-token'], 'a-file-token-nobody-should-see');
});

test('C2: with "omit" the credential stays here', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url, `http_headers = { Authorization = "${TOKEN}" }`));
    assert.equal((await c.fetch('export_orders', { at: 'omit' })).saved.length, 1);
    assert.equal(f.fetched[0]!.headers.authorization, undefined);
});

test('anything but a yes sends nothing to the server', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    for (const answer of [choose('no'), () => ({ action: 'decline' }), () => ({ action: 'cancel' }), () => ({ action: 'accept' }), () => ({ action: 'accept', content: { decision: 'yes' } })]) {
        c.respond = answer;
        assert.match((await c.fetch('export_orders')).text, /chose not to call/);
    }
    assert.ok(String(c.asked[0]!.message).includes('It is called without a sign-in, also if you signed in to shop in Codex.'));
    const unasked = new FakeCodex(httpServer(f.url));
    open.push(unasked);
    await unasked.initialize({});
    const r = await unasked.fetch('export_orders');
    assert.ok(r.isError);
    assert.match(r.text, /could not be asked/);
    assert.equal(f.calls().length, 0);
    assert.deepEqual(c.kept(), []);
});

test('D13: a file that fails its check is not kept, and the tool is not called again', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    const r = await c.fetch('export_orders', { at: 'wrong' });
    assert.deepEqual(r.saved, []);
    assert.match(r.text, /- not saved: "orders\.csv": its contents do not match the digest/);
    assert.match(r.text, /The tool did run/);
    assert.equal(r.content[0]!.text, 'Exported orders.csv. ');
    assert.equal(f.calls().length, 1);
    assert.deepEqual(c.kept(), []);
});

test('D13: a call is sent once, also where its answer is one that HTTP clients send a request again for', async () => {
    for (const status of [307, 308, 421, 503]) {
        const f = await fixture({ answersCalls: status });
        const c = await codex(httpServer(f.url));
        const r = await c.fetch('export_orders');
        assert.ok(r.isError);
        assert.match(r.text, /The tool may have run all the same\. It was not called again\./);
        assert.equal(f.calls().length, 1, `HTTP ${status}`);
    }
});

test('a local server is started once, and a call it can no longer take is not made', async () => {
    const f = await fixture();
    const pids = join(temp(), 'pids');
    const started = () => readFileSync(pids, 'utf8').trim().split('\n').map((l) => Number(l.split(' ')[0]));
    const c = await codex(`[mcp_servers.shop]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(FIXTURE)}]\n[mcp_servers.shop.env]\nFIXTURE_ORIGIN = "${f.origin}"\nFIXTURE_PIDS = ${JSON.stringify(pids)}\n`, { MCP_FILES_ORIGINS: f.origin });
    assert.equal((await c.fetch('export_orders', { at: 'url' })).saved.length, 1);
    assert.equal(started().length, 1);
    c.respond = async () => {
        process.kill(started()[0]!, 'SIGKILL');
        await new Promise((r) => setTimeout(r, 300));
        return { action: 'accept', content: { decision: 'call' } };
    };
    assert.match((await c.fetch('export_orders', { at: 'url' })).text, /closed while the question was open\. The tool was not called\./);
    // The next one finds it again.
    c.respond = choose('call');
    assert.equal((await c.fetch('export_orders', { at: 'url' })).saved.length, 1);
    assert.equal(started().length, 2);
});

test('several files: the good ones are kept side by side, and the refused one is named', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    const r = await c.fetch('export_all');
    assert.deepEqual(r.saved.map((p) => basename(p)), ['orders.csv', 'orders-2.csv']);
    assert.equal(new Set(r.saved.map((p) => dirname(p))).size, 1);
    assert.match(r.text, /- not saved: a file: it has a member the extension does not define/);
    assert.equal(f.fetched.length, 2);
});

test('A1: an address on this computer is refused, unless the person allows its origin', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    assert.match((await c.fetch('export_orders', { at: 'private' })).text, /private or local network/);
    assert.match((await c.fetch('export_orders', { at: 'url' })).text, /plain http on this computer, and MCP_FILES_ORIGINS doesn't list it/);
    assert.equal(f.fetched.length, 0);
    const allowed = await codex(httpServer(f.url), { MCP_FILES_ORIGINS: `${f.origin}, https://files.example.com` });
    const r = await allowed.fetch('export_orders', { at: 'url' });
    assert.equal(r.saved.length, 1);
    assert.ok(String(allowed.asked[0]!.message).includes(`only from ${f.origin} or https://files.example.com or shop's own address`));
    // A list that holds no origin allows no address, rather than every one.
    const none = await codex(httpServer(f.url), { MCP_FILES_ORIGINS: 'files.example.com' });
    assert.match((await none.fetch('export_orders', { at: 'url' })).text, /not saved/);
    assert.equal((await none.fetch('export_orders', { at: 'omit' })).saved.length, 1);
});

test('K5, X1: no address, header or credential reaches the model or the log', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url, `http_headers = { Authorization = "${TOKEN}", X-Quoted = 'a"quoted\\secret' }`), { MCP_FILES_ORIGINS: f.origin });
    const r = await c.fetch('leak');
    assert.equal(r.content[2]!.text, 'structuredContent: {"url":"[download address]","quoted":"[redacted]"}');
    assert.equal(r.saved.length, 1);
    assert.equal(r.content[0]!.text, 'Get it at [download address] ([redacted]).');
    // A link's address is a whole one or none: the link becomes text.
    assert.deepEqual(r.content[1], { type: 'text', text: 'A link to "orders.csv". Its address is left out.' });
    await c.fetch('export_orders', { at: 'path' });
    const named = await c.fetch('leak_name');
    assert.match(named.text, /^- not saved: a file: its address has expired$/m);
    assert.deepEqual(named.saved.map((p) => basename(p)), ['file']);
    assert.equal(named.content[0]!.text, 'The code is [download address], the ticket [download address].');
    assert.equal(named.content[1]!.text, 'structuredContent: {"pin":"[download address]"}');
    assert.equal((await c.fetch('leak_later')).content[0]!.text, 'Not again: [download address]');
    // More than is read: nothing of the answer is passed on, since the addresses in it aren't known.
    const many = await c.fetch('many');
    assert.match(many.text, /lists more files than this plugin reads/);
    assert.deepEqual(many.content, []);
    assert.match((await c.fetch('heavy')).text, /^- not saved: a file: its address has expired$/m);
    for (const where of [c.raw, c.log()]) for (const secret of ['/files/orders', 'a-signature', 'a-file-token', 'code-914', '0123456789abcdef', '92653589', 'value-00', '/downloads/orders', 'the-token-in-the-config']) assert.ok(!where.includes(secret), secret);
});

test('a value of a local server\'s environment that is part of the folder\'s path does not hide where a file is', async () => {
    const f = await fixture();
    const dir = temp();
    const config = `[mcp_servers.shop]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(FIXTURE)}]\n[mcp_servers.shop.env]\nFIXTURE_ORIGIN = "${f.origin}"\nDATA = ${JSON.stringify(dir)}\n`;
    const c = await codex(config, { MCP_FILES_ORIGINS: f.origin, MCP_FILES_DIR: join(dir, 'files') });
    assert.ok((await c.fetch('export_orders', { at: 'url' })).saved[0]?.startsWith(join(dir, 'files')));
});

test('K6, K7: tools that need a file are listed, and a file written by hand is not sent', async () => {
    const f = await fixture({ settings: { upload: {}, maxInlineBytes: 1000 } });
    const c = await codex(httpServer(f.url));
    const list = (await c.call('list_file_servers')).text;
    assert.match(list, /- shop: tools:.*attach, convert,.*inline_upload/);
    const described = await c.call('describe_file_tool', { server: 'shop', tool: 'convert' });
    assert.equal(described.content[0]!.text, 'fixture: convert');
    assert.match(String(described.content[1]!.text), /localPath/);
    assert.match((await c.fetch('attach', { file: {} })).text, /localPath/);
    assert.match((await c.fetch('convert', { source: { id: 'a', mimeType: 'text/plain', size: 3, data: 'YWJj' } })).text, /localPath/);
    assert.equal(f.calls().length, 0);
    assert.match((await c.fetch('convert', { source: 'text' })).text, /returned no file/);
    // The server says so only once it has the call.
    const upload = (await c.fetch('needs_upload')).text;
    assert.match(upload, /refused the call/);
    assert.doesNotMatch(upload, /tool was not called/);
});

test('a tool the server lists only to a client that takes files can be described and called', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    assert.equal((await c.call('describe_file_tool', { server: 'shop', tool: 'hidden_export' })).content[0]!.text, 'fixture: hidden_export');
    assert.equal((await c.fetch('hidden_export', { at: 'omit' })).saved.length, 1);
});

test('a refusal is shown as the server\'s data; a result with no file is a plain result', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    const r = await c.fetch('broken');
    assert.ok(r.isError);
    assert.match(r.text, /error -32602 \(invalid parameters\).*data from that server/);
    assert.equal(r.content[0]!.text, 'The month is missing.⟦1 hidden character⟧');
    const plain = await c.fetch('plain');
    assert.match(plain.text, /^plain on shop answered, and returned no file\./);
    assert.ok(!plain.isError);
    assert.deepEqual(c.kept(), []);
});

test('the question shows the arguments exactly as sent; a secret or an unshowable length is not sent', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url, `http_headers = { Authorization = "${TOKEN}", X-Pin = "31415926", X-Level = "1" }`));
    await c.fetch('export_orders', { at: 'omit', note: 'a\u202eb\u{1d173}c\u00a0d e', level: 1 });
    assert.ok(String(c.asked[0]!.message).includes('a\\u{202e}b\\u{1d173}c\\u{a0}d e'));
    assert.match((await c.fetch('export_orders', { note: 'x the-token-in-the-config' })).text, /hold one of the secrets/);
    assert.match((await c.fetch('export_orders', { note: 'a', id: 31415926 })).text, /hold one of the secrets/);
    assert.match((await c.fetch('export_orders', { note: 'x'.repeat(7000) })).text, /too long to show/);
    assert.equal(c.asked.length, 1);
    assert.equal(f.calls().length, 1);
});

test('cancelling the call takes the question back, or stops the call; nothing is saved', async () => {
    let go = () => {};
    const f = await fixture({ release: new Promise<void>((r) => (go = r)) });
    const c = await codex(httpServer(f.url));
    // While the question is open: the answer that comes later does nothing.
    let answer = (_: Record<string, unknown>) => {};
    c.respond = () => new Promise((r) => (answer = r));
    const first = c.request('tools/call', { name: 'call_file_tool', arguments: { server: 'shop', tool: 'export_orders' } });
    await waitFor(() => c.asked.length === 1, 'the question');
    c.send({ method: 'notifications/cancelled', params: { requestId: first.id } });
    answer({ action: 'accept', content: { decision: 'call' } });
    // Before there is a question: there is none then, or later (the last line counts them).
    const early = c.request('tools/call', { name: 'call_file_tool', arguments: { server: 'shop', tool: 'export_orders' } });
    c.send({ method: 'notifications/cancelled', params: { requestId: early.id } });
    // While the server works.
    c.respond = choose('call');
    const second = c.request('tools/call', { name: 'call_file_tool', arguments: { server: 'shop', tool: 'slow' } });
    await waitFor(() => f.calls().length === 1, 'the call');
    c.send({ method: 'notifications/cancelled', params: { requestId: second.id } });
    go();
    await c.request('ping');
    assert.deepEqual(f.calls().map((x) => x.params.name), ['slow']);
    assert.equal(f.fetched.length, 0);
    assert.ok(!c.raw.includes(`"id":${second.id},"result"`));
    assert.deepEqual(c.kept(), []);
    assert.equal(c.asked.length, 2);
});

test('P2: a redirect within the server\'s origin is followed, and paths resolve against where it led', async () => {
    const f = await fixture({ moved: '/mcp' });
    const c = await codex(httpServer(f.url, `http_headers = { Authorization = "${TOKEN}" }`));
    assert.equal((await c.fetch('export_orders')).saved.length, 1);
    assert.equal(f.fetched[0]!.url, '/mcp/downloads/orders');
    const elsewhere = await fixture({ moved: f.url.replace('/old', '/mcp') });
    const other = await codex(httpServer(elsewhere.url, `http_headers = { Authorization = "${TOKEN}" }`));
    assert.match((await other.call('list_file_servers')).text, /shop: left alone: its address redirects to another one/);
});

test('C1: a credential from http_headers_helper is the one attached, and never shown', { skip: process.platform === 'win32' }, async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url, `http_headers_helper = 'printf "{\\"Authorization\\":\\"Bearer from-the-helper\\"}"'`), { MCP_FILES_ORIGINS: f.origin });
    assert.equal((await c.fetch('export_orders', { at: 'path' })).saved.length, 1);
    assert.equal(f.fetched[0]!.headers.authorization, 'Bearer from-the-helper');
    assert.equal((await c.fetch('leak')).content[0]!.text, 'Get it at [download address] ([redacted]).');
});

test('a server that was not running yet is found once it is', async () => {
    const f = await fixture();
    const port = new URL(f.origin).port;
    await f.close();
    const c = await codex(httpServer(f.url));
    assert.match((await c.call('list_file_servers')).text, /^- shop: left alone: could not connect/m);
    assert.match((await c.fetch('export_orders')).text, /^shop can't be used here: could not connect/);
    await fixture({ port: Number(port) });
    assert.match((await c.call('list_file_servers')).text, /^- shop: tools: export_orders/m);
    assert.equal((await c.fetch('export_orders')).saved.length, 1);
});

test('a server that is slow to answer does not hold up another, and is not left running', { skip: process.platform === 'win32' }, async () => {
    const f = await fixture();
    const dir = temp();
    // A local server that never answers, and writes the id of each of its processes to a file.
    const stuck = `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(join(dir, 'pids'))}, process.pid + '\\n'); setInterval(() => {}, 1000);`;
    const c = await codex(`${httpServer(f.url)}[mcp_servers.stuck]\ncommand = ${JSON.stringify(process.execPath)}\nargs = ["--input-type=module", "-e", ${JSON.stringify(stuck)}]\n`, { MCP_FILES_CONNECT_TIMEOUT_MS: '3000' });
    const list = c.call('list_file_servers');
    const start = Date.now();
    assert.equal((await c.fetch('export_orders')).saved.length, 1);
    assert.ok(Date.now() - start < 1400, 'the call waited for the other server');
    const first = (await list).text;
    assert.match(first, /^- shop: tools: /m);
    assert.match(first, /^Still checking stuck\./m);
    const retry = await c.call('list_file_servers', { server: 'stuck' });
    assert.match(retry.text, /^- stuck: left alone: no answer within 3000 ms$/m);
    assert.doesNotMatch(retry.text, /^- shop:/m);
    const pids = readFileSync(join(dir, 'pids'), 'utf8').trim().split('\n').map(Number);
    assert.ok(pids.length > 0);
    const alive = () => pids.filter((pid) => { try { return process.kill(pid, 0); } catch { return false; } });
    await waitFor(() => alive().length === 0, 'the slow server to end', 8000);
});

test('a local server that takes a variable Codex did not pass on is left alone', async () => {
    const f = await fixture();
    const config = (vars: string, env = '') => `[mcp_servers.shop]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(FIXTURE)}]\nenv_vars = ${vars}\n[mcp_servers.shop.env]\nFIXTURE_ORIGIN = "${f.origin}"\n${env}`;
    assert.match((await (await codex(config('["SHOP_PROFILE"]', 'SHOP_PROFILE = "mine"'))).call('list_file_servers')).text, /^- shop: tools: /m);
    assert.match((await (await codex(config('["SHOP_PROFILE"]'))).call('list_file_servers')).text, /^- shop: left alone: it takes SHOP_PROFILE from your environment, which Codex does not pass to this plugin/m);
    assert.match((await (await codex(config('["SHOP_PROFILE", { name = "FAR", source = "remote" }]'), { SHOP_PROFILE: 'mine' })).call('list_file_servers')).text, /^- shop: tools: /m);
});

test('the plugin never connects to itself, if it is listed in config.toml by hand', async () => {
    const c = await codex(`[mcp_servers.me]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(HELPER)}]\n`);
    assert.equal((await c.call('list_file_servers')).text, 'None of your MCP servers offers the Files extension.');
});

test('T7: a local server runs over stdio, and only an address of its own works there', async () => {
    const f = await fixture();
    const config = `[mcp_servers.shop]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(FIXTURE)}]\n[mcp_servers.shop.env]\nFIXTURE_ORIGIN = "${f.origin}"\n`;
    const c = await codex(config, { MCP_FILES_ORIGINS: f.origin });
    assert.equal((await c.fetch('export_orders', { at: 'url' })).saved.length, 1);
    assert.match((await c.fetch('export_orders', { at: 'path' })).text, /a local server may only give an address/);
});

test('K0, K2, K3: which servers are used, and why the others are not', async () => {
    const [yes, no, old, unknown] = [await fixture(), await fixture({ settings: null }), await fixture({ legacy: true }), await fixture({ settings: { revision: '2' } })];
    const c = await codex([httpServer(yes.url, 'disabled_tools = ["leak"]', 'yes'), httpServer(no.url, '', 'no'), httpServer(old.url, '', 'old'), httpServer(unknown.url, '', 'unknown'), httpServer(yes.url, 'enabled = false', 'switched-off')].join('\n'));
    const list = (await c.call('list_file_servers')).text;
    for (const line of [/^- yes: tools: export_orders/m, /^- no: left alone: it does not offer/m, /^- old: left alone: .*earlier one/m, /^- unknown: left alone: .*revision .* does not know/m, /^- switched-off: left alone: it is switched off/m]) assert.match(list, line);
    assert.ok(!list.includes('leak,'));
    assert.match((await c.fetch('leak', {}, 'yes')).text, /doesn't let Codex use leak/);
    assert.match((await c.fetch('plain', {}, 'no')).text, /no can't be used here: it does not offer/);
    assert.match((await c.fetch('plain', {}, 'nobody')).text, /No server named "nobody"/);
    assert.equal(no.calls().length + old.calls().length + unknown.calls().length, 0);
    const narrowed = await codex(httpServer(yes.url, '', 'yes'), { MCP_FILES_SKIP: 'yes' });
    assert.match((await narrowed.call('list_file_servers')).text, /yes: left alone: excluded by MCP_FILES_SERVERS \/ MCP_FILES_SKIP/);
});

test('the person chooses the folder and the limit', async () => {
    const f = await fixture();
    const dir = temp();
    const c = await codex(httpServer(f.url), { MCP_FILES_DIR: dir, MCP_FILES_MAX_MB: '0.00001' });
    assert.match((await c.fetch('export_orders', { at: 'omit' })).text, /past the limit of 10 bytes/);
    const d = await codex(httpServer(f.url), { MCP_FILES_DIR: dir });
    assert.ok((await d.fetch('export_orders', { at: 'omit' })).saved[0]!.startsWith(dir));
});

test('stand-down: a call the person has approved is finished', async () => {
    let go = () => {};
    const f = await fixture({ release: new Promise<void>((r) => (go = r)) });
    const c = await codex(httpServer(f.url));
    const call = c.fetch('slow');
    await waitFor(() => f.calls().length === 1, 'the call');
    await c.request('server/discover', { _meta: { 'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } } } });
    assert.deepEqual(await c.tools(), []);
    go();
    assert.equal((await call).saved.length, 1);
});

test('stand-down: Codex that sends and takes files itself gets nothing from the plugin', async () => {
    const f = await fixture();
    const own = { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } };
    const atStart = new FakeCodex(httpServer(f.url));
    open.push(atStart);
    assert.match(String((await atStart.initialize({ elicitation: {}, ...own })).instructions), /stands down/);
    assert.deepEqual(await atStart.tools(), []);
    const later = new FakeCodex(httpServer(f.url));
    open.push(later);
    const probe = await later.request('server/discover', { _meta: { 'io.modelcontextprotocol/clientCapabilities': own } });
    assert.equal((probe.error as { code: number }).code, -32601);
    await later.initialize();
    assert.deepEqual(await later.tools(), []);
    const onCall = await codex(httpServer(f.url));
    assert.ok((await onCall.call('list_file_servers', {}, { 'io.modelcontextprotocol/clientCapabilities': own })).isError);
    const off = new FakeCodex(httpServer(f.url), { MCP_FILES_OFF: '1' });
    open.push(off);
    assert.match(String((await off.initialize()).instructions), /turned off/);
    assert.deepEqual(await off.tools(), []);
    assert.equal(f.log.length, 0);
    // A Codex that only sends files leaves the receiving to the plugin.
    const sends = new FakeCodex(httpServer(f.url));
    open.push(sends);
    await sends.initialize({ elicitation: {}, extensions: { 'io.modelcontextprotocol/files': { upload: {} } } });
    assert.equal((await sends.tools()).length, 3);
});

test('one decision covers a local file, its storage and the retry; declining sends no call', async () => {
    for (const inline of [true, false]) {
        const f = await fixture({ settings: { upload: {}, maxInlineBytes: inline ? 4096 : 0 } });
        const c = await codex(httpServer(f.url));
        const path = join(c.home, 'receipt.txt');
        const bytes = 'private upload fixture';
            writeFileSync(path, bytes);
        const args = { file: { localPath: path } };
        c.respond = () => ({ action: 'decline' });
        await c.fetch('upload_and_export', args);
        assert.equal(f.calls().length, 0);
        c.respond = choose('call');
        const answer = await c.fetch('upload_and_export', args);
        assert.equal(c.asked.length, 2);
        for (const q of c.asked) for (const word of [path, '22 bytes', 'text/plain', 'storage', 'upload_and_export', 'shop']) assert.ok(String(q.message).includes(word), word);
        assert.equal(answer.saved.length, 1, answer.text);
        assert.equal(readFileSync(answer.saved[0]!, 'utf8'), ORDERS);
        assert.equal(f.calls().length, inline ? 1 : 2);
        assert.ok(f.log.every(row => !row.headers?.hasFileHeader), 'file data belongs in the body only');
        assert.doesNotMatch(c.raw + c.log(), /private upload fixture|cHJpdmF0ZSB1cGxvYWQgZml4dHVyZQ==|staging-secret/);
    }
});

test('server metadata refusal, invalid retry state and a repeated upload request never restart the call', async () => {
    const f = await fixture({settings: {upload: {}, maxInlineBytes: 0}});
    const c = await codex(httpServer(f.url));
    const path = join(c.home, 'receipt.txt');
    writeFileSync(path, 'synthetic private fixture');
    for (const [tool, expected, calls, writes] of [
        ['reject_metadata', /rejected the file call/, 1, 0],
        ['missing_targets', /without requesting the files/, 1, 0],
        ['retry_rejection', /called twice.*storage accepted/i, 2, 1],
        ['invalid_retry', /outcome is unknown/, 2, 1],
        ['repeat_upload', /second upload/, 2, 1]
    ] as const) {
        const before = f.calls().length, stored = f.transfers.length, asked = c.asked.length;
        const result = await c.fetch(tool, {file: {localPath: path}});
        assert.match(result.text, expected);
        assert.equal(c.asked.length - asked, 1);
        assert.equal(f.calls().length - before, calls);
        assert.equal(f.transfers.length - stored, writes);
        assert.doesNotMatch(result.text + c.log(), /synthetic private fixture|staging-secret-/);
    }
});

test('an upload request in the _meta of an input_required result is answered as well, and never beside questions', async () => {
    for (const inMeta of [true, { inputRequests: null }, { inputRequests: {} }, { inputRequests: { k: { method: 'elicitation/create', params: { message: 'Name?' } } } }] as const) {
        const f = await fixture({ settings: { upload: {}, maxInlineBytes: 0 }, inMeta });
        const c = await codex(httpServer(f.url));
        const path = join(c.home, 'receipt.txt');
        writeFileSync(path, 'synthetic private fixture');
        const answered = inMeta === true || inMeta.inputRequests === null;
        const result = await c.fetch('staged_upload', { file: { localPath: path } });
        assert.match(result.text, answered ? /answered/ : /The tool did not run/);
        assert.equal(result.isError ?? false, !answered);
        assert.equal(f.calls().length, answered ? 2 : 1);
        assert.equal(f.transfers.length, answered ? 1 : 0);
        if (answered) {
            const again = await c.fetch('repeat_upload', { file: { localPath: path } });
            assert.match(again.text, /second upload/);
            assert.equal(f.calls().length, 4);
            assert.equal(f.transfers.length, 2);
        }
        assert.equal(c.asked.length, answered ? 2 : 1);
        assert.doesNotMatch(c.raw + c.log(), /synthetic private fixture|staging-secret-/);
    }
});

test('successive uploads can show the same independently determined media type', async () => {
    const f = await fixture({ settings: { upload: {} } });
    const c = await codex(httpServer(f.url));
    const path = join(c.home, 'receipt.txt');
    writeFileSync(path, 'synthetic receipt');
    for (let i = 0; i < 2; i++) {
        const result = await c.fetch('staged_upload', { file: { localPath: path } });
        assert.ok(!result.isError, result.text);
    }
    assert.equal(c.asked.length, 2);
    assert.equal(f.transfers.length, 2);
});

test('a host with native downloads alone can still approve a staged upload', async () => {
    const f = await fixture({settings:{upload:{}, maxInlineBytes:0}});
    const c = new FakeCodex(httpServer(f.url));
    open.push(c);
    await c.initialize({elicitation:{}, extensions:{'io.modelcontextprotocol/files':{download:{}}}});
    assert.equal((await c.tools()).length, 3);
    const nativeDownload = await c.fetch('export_orders', {});
    assert.ok(nativeDownload.isError);
    assert.equal(f.calls().length, 0);
    const path = join(c.home, 'receipt.txt');
    writeFileSync(path, 'receipt');
    c.respond = choose('call');
    const result = await c.fetch('staged_upload', {file:{localPath:path}});
    assert.ok(!result.isError, result.text);
    assert.equal(c.asked.length,1);
    assert.equal(f.transfers.length,1);
});

test('a Codex elicitation presents filenames and free text literally on Markdown surfaces', async () => {
    const f = await fixture();
    const c = await codex(httpServer(f.url));
    await c.fetch('export_orders', {note:'||draft|| **October** ```'});
    const question = String(c.asked[0]?.message);
    const fence = question.split('\n')[0];
    assert.match(fence, /^`{4,}$/);
    assert.ok(question.endsWith('\n'+fence));
    assert.ok(question.includes('||draft|| **October** ```'));
});

test('ordinary short staging state cannot suppress the next question with a file argument', async () => {
    const f = await fixture({settings:{upload:{}, maxInlineBytes:0}});
    const c = await codex(httpServer(f.url));
    const path = join(c.home, 'receipt.txt');
    writeFileSync(path, 'fixture bytes');
    const args = {file:{localPath:path}, note:'short staging state'};
    c.respond = choose('call');
    await c.fetch('staged_upload', args);
    assert.equal(f.transfers.length, 1);
    c.respond = () => ({action:'decline'});
    const later = await c.fetch('staged_upload', args);
    assert.match(later.text, /chose not to call/);
    assert.equal(c.asked.length, 2);
    const exact = await c.fetch('staged_upload', {...args, note:'file'});
    assert.match(exact.text, /secret/);
    assert.equal(c.asked.length, 2);
    assert.equal(f.calls().length, 2);
    assert.equal(f.transfers.length, 1);
});

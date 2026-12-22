// The built plugin (plugin/dist/server.mjs) run as Antigravity runs it: as its PreToolUse and Stop hooks, with the
// input Antigravity documents, and as its MCP server over stdio, in a throwaway home with its own
// mcp_config.json, against the fixture server.

import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { issueTicket } from '../../../server-cards/antigravity/src/gate.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { claimTicket, handlers, settingsKey } from '../src/approval.ts';

type Json = Record<string, unknown>;
const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = join(root, 'plugin', 'dist', 'server.mjs');
const EAGER = 'mcp_mcp-files_files_call_file_tool';
const open: (() => unknown)[] = [];
after(async () => {
    for (const close of open.reverse()) await close();
});

async function world(o: { server?: Parameters<typeof serveFiles>[0]; entry?: Json; settings?: Json; env?: Record<string, string> } = {}) {
    const f = await serveFiles(o.server);
    const home = mkdtempSync(join(tmpdir(), 'antigravity-files-'));
    const state = join(home, 'state');
    mkdirSync(join(home, '.gemini', 'config'), { recursive: true });
    const config = (servers: Json) => writeFileSync(join(home, '.gemini', 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: servers }));
    config({ shop: { serverUrl: f.url, headers: { Authorization: 'Bearer the-token-in-the-config' }, ...o.entry }, off: { serverUrl: f.url, disabled: true } });
    const saveSettings = (settings: Json) => {
        mkdirSync(join(state, 'mcp-files'), { recursive: true });
        writeFileSync(join(state, 'mcp-files', 'settings.json'), JSON.stringify(settings));
    };
    if (o.settings) saveSettings(o.settings);
    const env = { PATH: dirname(process.execPath), HOME: home, AGENTPOLYFILL_STATE_DIR: state, ...o.env };
    const conversationId = randomUUID();
    const transcriptPath = join(home, '.gemini', 'antigravity-cli', 'brain', conversationId, 'transcript.jsonl');
    /** The PreToolUse hook's answer to a call, as Antigravity would ask for it. */
    const hook = (args: Json, name = EAGER, extra: Json = {}): Json =>
        JSON.parse(execFileSync(process.execPath, [bundle, '--hook'], { cwd: join(root, 'plugin'), env, input: JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name, args }, conversationId, transcriptPath, ...extra }) }).toString());
    const hookFile = (args: Json, workspacePaths?: string[]): Promise<Json> => new Promise((resolve, reject) => {
        const proc = execFile(process.execPath, [bundle, '--hook'], { cwd: join(root, 'plugin'), env }, (err, out) => {
            if (err) reject(err);
            else resolve(JSON.parse(out));
        });
        proc.stdin!.end(JSON.stringify({ hookEventName: 'PreToolUse', toolCall: {name: EAGER, args}, conversationId, transcriptPath, workspacePaths }));
    });
    const stop = () => JSON.parse(execFileSync(process.execPath, [bundle, '--hook', 'stop'], { cwd: join(root, 'plugin'), env, input: JSON.stringify({ hookEventName: 'Stop', conversationId }) }).toString());
    // The MCP server, over stdio.
    const child: ChildProcess = spawn(process.execPath, [bundle], { env, stdio: ['pipe', 'pipe', 'inherit'] });
    const waiting = new Map<number, (m: Json) => void>();
    let next = 1;
    createInterface({ input: child.stdout! }).on('line', (line) => {
        const m = JSON.parse(line) as Json;
        if (typeof m.id === 'number') waiting.get(m.id)?.(m);
        // Antigravity answers a form with "cancel".
        if (m.method === 'elicitation/create') child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { action: 'cancel' } })}\n`);
    });
    const request = (method: string, params: Json = {}) => {
        const id = next++;
        const answer = new Promise<Json>((done) => waiting.set(id, done));
        child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
        return answer;
    };
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 'antigravity', version: '1.5.20' } });
    const call = async (name: string, args: Json) => {
        const r = (await request('tools/call', { name, arguments: args })).result as { content: { text?: string }[]; isError?: boolean };
        return { text: r.content.map((c) => c.text ?? '').join('\n'), isError: r.isError === true };
    };
    const gone = new Promise((r) => child.once('exit', r));
    open.push(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }), () => f.close(), async () => (child.stdin!.end(), child.kill(), await gone));
    const downloads = join(state, 'mcp-files', 'downloads');
    return { f, home, state, config, saveSettings, hook, hookFile, stop, call, request, downloads, kept: () => (existsSync(downloads) ? readdirSync(downloads, { recursive: true }).map(String) : []) };
}
const save = (tool = 'export_orders', args: Json = { note: 'October' }) => ({ server: 'shop', tool, arguments: args });

test("Antigravity's card shows the call in its first two lines, and the ticket it carries lets exactly that call run, once", async () => {
    const w = await world();
    const a = w.hook(save());
    assert.equal(a.decision, 'force_ask');
    const lines = String(a.reason).split('\n');
    assert.equal(lines[0], '`mcp-files: call export_orders on the MCP server "shop" and save the files it returns?`');
    assert.equal(lines[1], '`Arguments: {"note":"October"}`');
    assert.match(String(a.reason), new RegExp(`saved in a new folder in ${w.downloads.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    const ticket = (a.overwrite as Json).agentpolyfill_ticket;
    assert.match(String(ticket), /^[0-9a-f]{32}$/);
    const tools = ((await w.request('tools/list')).result as { tools: { name: string; inputSchema: { properties: Json } }[] }).tools;
    assert.ok(tools.find((t) => t.name === 'call_file_tool')!.inputSchema.properties.agentpolyfill_ticket);
    const r = await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket });
    const path = /^- saved: "([^"]+)"/m.exec(r.text)?.[1];
    assert.ok(path && basename(path) === 'orders.csv', r.text);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(w.f.calls().length, 1);
    assert.equal(w.f.fetched[0]!.headers.authorization, 'Bearer the-token-in-the-config');
    for (const secret of ['/downloads/orders', 'a-file-token', 'the-token-in-the-config']) assert.ok(!r.text.includes(secret), secret);
    // Used once.
    assert.match((await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket })).text, /approval did not reach mcp-files: the approval for this call was not found/);
    assert.equal(w.f.calls().length, 1);
});

test('a call through call_mcp_tool is asked about the same way, and its ticket goes into its Arguments', async () => {
    const w = await world();
    for (const asText of [false, true]) {
        const a = w.hook({ ServerName: 'mcp-files_files', ToolName: 'call_file_tool', Arguments: asText ? JSON.stringify(save()) : save() }, 'call_mcp_tool');
        assert.equal(a.decision, 'force_ask');
        assert.equal(String(a.reason).split('\n')[1], '`Arguments: {"note":"October"}`');
        const inner = (a.overwrite as { Arguments: Json | string }).Arguments;
        const args = (typeof inner === 'string' ? JSON.parse(inner) : inner) as Json;
        assert.equal(typeof inner === 'string', asText);
        assert.match((await w.call('call_file_tool', args)).text, /^- saved: /m);
    }
    assert.equal(w.f.calls().length, 2);
});

test('without the ticket for exactly this call, nothing is called', async () => {
    const w = await world();
    assert.match((await w.call('call_file_tool', save())).text, /PreToolUse hook didn't run for this call/);
    const ticket = (w.hook(save()).overwrite as Json).agentpolyfill_ticket;
    assert.match((await w.call('call_file_tool', { ...save('export_orders', { note: 'November' }), agentpolyfill_ticket: ticket })).text, /changed after the person was asked/);
    // A turn that ends takes the conversation's unused tickets with it.
    const later = (w.hook(save()).overwrite as Json).agentpolyfill_ticket;
    assert.deepEqual(w.stop(), {});
    assert.match((await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: later })).text, /was not found/);
    assert.equal(w.f.calls().length, 0);
    assert.deepEqual(w.kept(), []);
});

test('a server whose configuration changes between the card and the call is not called', async () => {
    const w = await world();
    const ticket = (w.hook(save()).overwrite as Json).agentpolyfill_ticket;
    w.config({ shop: { serverUrl: `${w.f.url}?moved=1`, headers: { Authorization: 'Bearer the-token-in-the-config' } } });
    assert.match((await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket })).text, /changed after the person was asked/);
    assert.equal(w.f.calls().length, 0);
});

test('the hook refuses what the card could not show whole, and lets every other call be', async () => {
    const w = await world();
    const deny = (args: Json) => {
        const a = w.hook(args);
        assert.equal(a.decision, 'deny', JSON.stringify(a));
        return String(a.reason);
    };
    assert.match(deny(save('export_orders', { note: 'x'.repeat(500) })), /too long for Antigravity's approval card/);
    assert.match(deny(save('export_orders', { note: 'Bearer the-token-in-the-config' })), /holds one of the secrets/);
    assert.match(deny({ server: 'off', tool: 'export_orders' }), /off is left alone: it is switched off/);
    assert.match(deny({ server: 'nowhere', tool: 'export_orders' }), /No server of that name/);
    assert.match(String(w.hook(save('export_orders', { note: 'Oct​ober' })).reason), /Oct\\u\{200b\}ober.*characters you could not see/);
    // Another server's call, or the end of a turn with no tickets, leaves no trace.
    const fresh = await world();
    rmSync(join(fresh.home, 'state'), { recursive: true, force: true });
    assert.deepEqual(fresh.hook(save(), 'mcp_other_server_tool'), { decision: 'allow' });
    assert.deepEqual(fresh.stop(), {});
    assert.ok(!existsSync(join(fresh.home, 'state', 'mcp-files')));
    assert.deepEqual(w.hook(save(), 'mcp_other_server_tool'), { decision: 'allow' });
    assert.deepEqual(w.hook({ ServerName: 'other_server', ToolName: 'call_file_tool', Arguments: save() }, 'call_mcp_tool'), { decision: 'allow' });
    assert.deepEqual(w.hook(save(), 'mcp_mcp-files_files_list_file_servers'), { decision: 'allow' });
    assert.equal(w.hook(save(), EAGER, { conversationId: 'not-a-uuid' }).decision, 'deny');
    assert.equal(w.hook(save(), EAGER, { transcriptPath: '/u/.gemini/antigravity-ide/brain/x/t' }).decision, 'deny');
    assert.equal(w.f.calls().length, 0);
});

test("a server's enabledTools and disabledTools hold, and a change to them, or to the allowed origins, voids the card", async () => {
    const w = await world({ entry: { disabledTools: ['export_all'] } });
    assert.match(String(w.hook(save('export_all', {})).reason), /doesn't let Antigravity use export_all on shop \(enabledTools \/ disabledTools\)/);
    assert.doesNotMatch((await w.call('list_file_servers', {})).text, /export_all/);
    const narrow = await world({ entry: { enabledTools: ['plain'] } });
    assert.equal(narrow.hook(save()).decision, 'deny');
    assert.match((await narrow.call('list_file_servers', {})).text, /^- shop: tools: plain$/m);
    // Asked with export_orders allowed; disabled before the call.
    let ticket = (w.hook(save()).overwrite as Json).agentpolyfill_ticket;
    w.config({ shop: { serverUrl: w.f.url, headers: { Authorization: 'Bearer the-token-in-the-config' }, disabledTools: ['export_all', 'export_orders'] } });
    assert.match((await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket })).text, /changed after the person was asked|doesn't let Antigravity use/);
    // The origins a file may come from, changed between the card and the call.
    const o = await world({ settings: { MCP_FILES_ORIGINS: 'https://a.example' } });
    ticket = (o.hook(save()).overwrite as Json).agentpolyfill_ticket;
    o.saveSettings({ MCP_FILES_ORIGINS: 'https://b.example' });
    assert.match((await o.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket })).text, /changed after the person was asked/);
    assert.equal(w.f.calls().length + narrow.f.calls().length + o.f.calls().length, 0);
    // What the server keeps its client by tells one set of origins from another.
    const key = (origins: string[]) => JSON.stringify(settingsKey({ downloads: '/d', allowed: new Set(origins) }));
    assert.notEqual(key(['https://a.example']), key(['https://b.example']));
    assert.equal(key(['https://b.example', 'https://a.example']), key(['https://a.example', 'https://b.example']));
});

test('a secret with a quote in it is found in the arguments, and a ticket is claimed by one process only', async () => {
    const w = await world({ entry: { headers: { Authorization: 'Bearer tok"en\\with-quote' } } });
    assert.match(String(w.hook(save('export_orders', { note: 'Bearer tok"en\\with-quote' })).reason), /holds one of the secrets/);
    const dir = join(w.state, 'claims');
    mkdirSync(dir, { recursive: true });
    const nonce = issueTicket(dir, { tool: 'call_file_tool', digest: 'd', conversationId: 'c' });
    const first = claimTicket(dir, nonce, 'd');
    const second = claimTicket(dir, nonce, 'd');
    assert.deepEqual([first.ok, second.ok], [true, false]);
    const other = issueTicket(dir, { tool: 'call_file_tool', digest: 'd', conversationId: 'c' });
    assert.match(String((claimTicket(dir, other, 'not-d') as { why: string }).why), /changed after the person was asked/);
});

test('the tools that read need no ticket; settings.json can turn the plugin off', async () => {
    const w = await world();
    const listed = await w.call('list_file_servers', {});
    assert.match(listed.text, /^- shop: tools: .*\bexport_orders\b/m);
    assert.match(listed.text, /^- off: left alone: it is switched off/m);
    const off = await world({ settings: { MCP_FILES_OFF: '1' } });
    assert.equal(off.hook(save()).decision, 'deny');
    assert.deepEqual(((await off.request('tools/list')).result as { tools: unknown[] }).tools, []);
});

test('changing only the effective connection timeout applies to the next request', async () => {
    const w = await world();
    const pids = join(w.home, 'pids');
    const fixture = join(root, '../codex/test/fixture-files-server.mjs');
    w.config({ shop: { command: process.execPath, args: [fixture], env: { FIXTURE_PIDS: pids } } });
    const list = async () => (await w.call('list_file_servers', {})).text;
    assert.match(await list(), /shop: tools:/);
    w.saveSettings({ MCP_FILES_CONNECT_TIMEOUT_MS: '010000' });
    assert.match(await list(), /shop: tools:/);
    assert.equal(readFileSync(pids, 'utf8').trim().split('\n').length, 1);
    w.saveSettings({ MCP_FILES_CONNECT_TIMEOUT_MS: '1' });
    assert.match(await list(), /no answer within 1 ms/);
    w.saveSettings({ MCP_FILES_CONNECT_TIMEOUT_MS: '10000' });
    assert.match(await list(), /shop: tools:/);
});

test('a call answered with an HTTP status that invites a resend is not sent again', async () => {
    const w = await world({ server: { answersCalls: 421 } });
    const ticket = (w.hook(save()).overwrite as Json).agentpolyfill_ticket;
    assert.match((await w.call('call_file_tool', { ...save(), agentpolyfill_ticket: ticket })).text, /may have run all the same/);
    assert.equal(w.f.calls().length, 1);
});

test('the bundle is what the sources build to, at the version they say', () => {
    const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('plugin', 'plugin.json')) as { version: string }).version, version);
    assert.ok(read('src', 'main.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
    execFileSync(process.execPath, [join(root, 'build.mjs'), '--check'], { cwd: root, stdio: 'pipe' });
});

test('native uploads and downloads keep the transport stood down across later requests and settings changes', async () => {
    const w = await world();
    const capabilities = { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } };
    const list = async (caps: Json) => ((await w.request('tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': caps } })).result as { tools: unknown[] }).tools;
    assert.deepEqual(await list(capabilities), []);
    assert.deepEqual(await list({}), []);
    w.saveSettings({ MCP_FILES_MAX_MB: '4' });
    assert.equal((await w.call('list_file_servers', {})).isError, true);
    assert.deepEqual(await list({}), []);
    assert.equal(w.f.log.length, 0);
});

test('a hook with target memory refuses the card before issuing a ticket', async () => {
    const header = 'quoted"header\\value';
    const gate = handlers(() => ({ off: false, table: { servers: { shop: { command: 'shop' } }, skipped: {} }, settings: { downloads: '/files' }, memory: { targets: [header] } }));
    const verdict = await gate.call_file_tool!(save('export_orders', { nested: [{ [header]: 'value' }] }), { conversationId: randomUUID() });
    assert.ok('deny' in verdict);
    assert.ok(!JSON.stringify(verdict).includes(JSON.stringify(header).slice(1, -1)));
});

test('plugin file tools retain their host name, filters and one-use approval across inventory changes', async () => {
    const w = await world();
    const install = join(w.home, '.gemini/config/plugins/mcp-files-reports'), cli = join(w.home, '.local/bin');
    mkdirSync(install, { recursive: true }); mkdirSync(cli, { recursive: true });
    writeFileSync(join(cli, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/inventory.json"\n', { mode: 0o700 });
    writeFileSync(join(install, 'plugin.json'), JSON.stringify({ name: 'mcp-files-reports' }));
    const remote = { serverUrl: w.f.url, headers: { Authorization: 'Bearer the-token-in-the-config' }, enabledTools: ['export_orders'] };
    writeFileSync(join(install, 'mcp_config.json'), JSON.stringify({ mcpServers: { shop: remote, private: { ...remote, variables: [{ name: 'TOKEN' }] } } }));
    const row = { name: 'mcp-files-reports', enabled: true, path: install, mcpServers: ['shop', 'private'] };
    const inventory = (rows: Json[]) => writeFileSync(join(w.home, 'inventory.json'), JSON.stringify(rows));
    const list = async () => (await w.call('list_file_servers', {})).text;
    const args = { ...save(), server: 'mcp-files-reports_shop' };
    w.config({}); inventory([row]);
    assert.match(await list(), /^- mcp-files-reports_shop: tools: export_orders$/m);
    assert.equal(w.hook({ ...args, tool: 'export_all' }).decision, 'deny');
    assert.equal((await w.call('call_file_tool', args)).isError, true);
    const approval = w.hook(args); assert.equal(approval.decision, 'force_ask');
    assert.match(String(approval.reason), /export_orders on the MCP server "mcp-files-reports_shop"/);
    const accepted = await w.call('call_file_tool', { ...args, ...approval.overwrite as Json });
    assert.match(accepted.text, /^- saved: /m);
    const second = w.hook(args);
    inventory([{ ...row, enabled: false }]);
    assert.equal((await w.call('call_file_tool', { ...args, ...second.overwrite as Json })).isError, true);
    assert.equal(w.f.calls().length, 1);
    inventory([row]);
    w.config({ 'mcp-files-reports_shop': { disabled: true } });
    assert.doesNotMatch(await list(), /mcp-files-reports_shop: tools/);
    w.config({ mirror: remote });
    assert.doesNotMatch(await list(), /mcp-files-reports_shop/);
    w.config({});
    for (const settings of [{ MCP_FILES_PLUGINS: 'off' }, { MCP_FILES_SKIP: 'mcp-files-reports_shop' }, { MCP_FILES_CONFIG: join(w.home, '.gemini/config/mcp_config.json') }]) {
        w.saveSettings(settings);
        assert.doesNotMatch(await list(), /mcp-files-reports_shop: tools/);
    }
    w.saveSettings({});
    inventory([]);
    assert.doesNotMatch(await list(), /mcp-files-reports_shop/);
});

test('the installed hook binds inline and staged files to one card, and a changed file invalidates its ticket', async () => {
    const w = await world();
    const path = join(w.home, 'receipt.txt');
    for (const [tool, size] of [['inline_upload', 8], ['staged_upload', 64]] as const) {
        writeFileSync(path, 'z'.repeat(size));
        const args = save(tool, {file: {localPath: 'receipt.txt'}});
        for (const yes of [false, true]) {
            const before = w.f.calls().length, writes = w.f.transfers.length;
            const card = await w.hookFile(args, [w.home]);
            assert.equal(card.decision, 'force_ask', String(card.reason));
            for (const item of [path, size + ' bytes', 'text/plain', 'storage', 'shop', tool]) assert.ok(String(card.reason).includes(item), item);
            if (yes) {
                const result = await w.call('call_file_tool', {...args, ...(card.overwrite as Json)});
                assert.match(result.text, /returned no file/);
            } else {
                w.stop();
                assert.doesNotMatch((await w.call('call_file_tool', {...args, ...(card.overwrite as Json)})).text, /returned no file/);
            }
            assert.equal(w.f.calls().length-before, yes ? size === 8 ? 1 : 2 : 0);
            assert.equal(w.f.transfers.length-writes, yes && size === 64 ? 1 : 0);
            console.log('Antigravity hook and helper',tool,yes ? 'approved' : 'declined','upstream calls',w.f.calls().length-before,'storage writes',w.f.transfers.length-writes);
        }
        const before = w.f.calls().length, card = await w.hookFile(args, [w.home]);
        writeFileSync(path, 'changed');
        assert.doesNotMatch((await w.call('call_file_tool', {...args, ...(card.overwrite as Json)})).text, /returned no file/);
        assert.equal(w.f.calls().length, before);
    }
});

test('the hook reads a local server with the environment and the time limit the call itself gets', async () => {
    const w = await world({ env: { SHOP_ACCOUNT: 'october' } });
    const fixture = join(root, '../codex/test/fixture-files-server.mjs');
    w.config({ shop: { command: process.execPath, args: ['--import', 'data:text/javascript,if(!process.env.SHOP_ACCOUNT)process.exit(1)', fixture] } });
    writeFileSync(join(w.home, 'receipt.txt'), 'z'.repeat(8));
    const args = save('inline_upload', { file: { localPath: 'receipt.txt' } });
    const card = await w.hookFile(args, [w.home]);
    assert.equal(card.decision, 'force_ask', String(card.reason));
    assert.match((await w.call('call_file_tool', { ...args, ...(card.overwrite as Json) })).text, /returned no file/);
    w.saveSettings({ MCP_FILES_CONNECT_TIMEOUT_MS: '1' });
    const late = await w.hookFile(args, [w.home]);
    assert.equal(late.decision, 'deny');
    assert.match(String(late.reason), /no answer within 1 ms\. The tool was not called\./);
});

test('the card preserves an unmarked localPath verbatim and rejects a marked parent traversal', async () => {
    const w = await world();
    const args = save('export_orders', {destination:{localPath:'exports/new.csv'}});
    const card = await w.hookFile(args, [w.home]);
    assert.equal(card.decision, 'force_ask', String(card.reason));
    assert.match(String(card.reason), /"localPath":"exports\/new.csv"/);
    const file = await w.hookFile(save('inline_upload', {file:{localPath:'alias/../receipt.txt'}}), [w.home]);
    assert.equal(file.decision,'deny');
    assert.match(String(file.reason), /parent|\.\./);
});

test('the first two approval-card lines preserve Markdown names and arguments as literal text', async () => {
    const w = await world();
    const note = 'brief||draft|| [x](receipt) **October**';
    const card = w.hook(save('export_orders', {note}));
    const [title, details] = String(card.reason).split('\n');
    assert.ok(title.startsWith('`') && title.endsWith('`'));
    assert.equal(details, '`Arguments: ' + JSON.stringify({note}) + '`');
    const ticks = {note: 'publication ``` [draft](hidden)'};
    const next = w.hook(save('export_orders', ticks));
    assert.equal(String(next.reason).split('\n')[1], '```` Arguments: ' + JSON.stringify(ticks) + ' ````');
});

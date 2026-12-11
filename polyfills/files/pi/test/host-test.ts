// The built extension in a real Pi, isolated, with a scripted model, against the fixture server.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BRAIN, Pi, temp, type PiOptions, type Rule } from '../../../events/pi/test/pi-rpc.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';

const extension = fileURLToPath(new URL('../extension', import.meta.url));
const piBin = process.env.PI_TEST_CLI ?? fileURLToPath(new URL('../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js', import.meta.url));
const rules: Rule[] = [
    { when: '^list$', call: { name: 'list_file_servers', args: {} } },
    { when: '^describe (\\S+)$', call: { name: 'describe_file_tool', args: { server: 'shop', tool: '$1' } } },
    { when: '^save (\\S+)$', call: { name: 'call_file_tool', args: { server: 'shop', tool: '$1', arguments: { note: 'October' } } } }
];
const YES = (q: { options?: string[] }) => q.options?.at(-1);

const open: (() => unknown)[] = [];
after(async () => {
    for (const close of open.reverse()) await close();
});

async function world(o: { server?: Parameters<typeof serveFiles>[0]; entry?: Record<string, unknown>; pi?: Partial<PiOptions> } = {}) {
    const f = await serveFiles(o.server);
    const dir = temp('pi-files-');
    const agentDir = join(dir, 'agent');
    mkdirSync(agentDir);
    const config = (entry: Record<string, unknown>) => writeFileSync(join(agentDir, 'mcp.json'), JSON.stringify({ mcpServers: { shop: { url: f.url, ...entry } } }));
    config(o.entry ?? {});
    const pi = new Pi({ piBin, extensions: [extension], rules, cwd: dir, agentDir, answer: YES, ...o.pi });
    open.push(() => rmSync(dir, { recursive: true, force: true }), () => f.close(), () => pi.stop());
    await pi.ready();
    const downloads = join(agentDir, 'mcp-files', 'downloads');
    return { f, pi, dir, agentDir, config, kept: () => (existsSync(downloads) ? readdirSync(downloads, { recursive: true }).map(String) : []) };
}
const last = (pi: Pi, tool: string) => pi.toolResults(tool).at(-1)!;

test('Pi asks, calls the tool once, and is told where the file is', async () => {
    const { f, pi, agentDir } = await world({ entry: { headers: { Authorization: 'Bearer the-token-in-the-config' } } });
    await pi.prompt('list');
    assert.match(last(pi, 'list_file_servers').text, /^- shop: tools: .*\bexport_orders\b/m);
    assert.equal(pi.ui.length, 0);
    await pi.prompt('save export_orders');
    assert.equal(pi.ui.length, 1);
    const [q] = pi.ui;
    assert.deepEqual(q!.options, ['Do not call it', 'Approve this file call']);
    for (const part of ['Call export_orders on the MCP server "shop"', '"note": "October"', join(agentDir, 'mcp-files', 'downloads'), "shop's own address, or any public address shop names", "an extension that checks Pi's MCP tool calls doesn't see it."]) assert.ok(q!.title!.includes(part), part);
    const r = last(pi, 'call_file_tool');
    const path = /^- saved: "([^"]+)"/m.exec(r.text)?.[1];
    assert.ok(path && basename(path) === 'orders.csv', r.text);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.match(r.text, /Exported orders\.csv\. October/);
    assert.equal(f.calls().length, 1);
    assert.equal(f.fetched[0]!.headers.authorization, 'Bearer the-token-in-the-config');
    // Nothing of where the file came from, or of the credential, is in anything Pi was given.
    for (const secret of ['/downloads/orders', 'a-file-token', 'the-token-in-the-config']) assert.ok(!JSON.stringify(pi.records).includes(secret), secret);
});

test('a no, or closing the question, sends nothing', async () => {
    const { f, pi, kept } = await world({ pi: { answer: (q) => q.options?.[0] } });
    await pi.prompt('save export_orders');
    assert.match(last(pi, 'call_file_tool').text, /chose not to call/);
    pi.answer = () => undefined;
    await pi.prompt('save export_orders');
    assert.match(last(pi, 'call_file_tool').text, /chose not to call/);
    assert.equal(f.calls().length, 0);
    assert.deepEqual(kept(), []);
});

test('a tool Pi hides, excludes or does not know is not used here', async () => {
    const hidden = await world({ entry: { toolExposure: { 'export_*': 'hidden' } } });
    await hidden.pi.prompt('list');
    const list = last(hidden.pi, 'list_file_servers').text;
    assert.match(list, /^- shop: tools: .*\bplain\b/m);
    assert.doesNotMatch(list, /export_orders|hidden_export/);
    const excluded = await world({ pi: { args: ['--exclude-tools', 'mcp__shop__export_orders'] } });
    for (const w of [hidden, excluded]) {
        await w.pi.prompt('save export_orders');
        assert.match(last(w.pi, 'call_file_tool').text, /doesn't let Pi use export_orders/);
        assert.equal(w.pi.ui.length, 0);
        assert.equal(w.f.calls().length, 0);
    }
});

test('a server that is switched off while Pi runs is not used any more', async () => {
    const { f, pi, config } = await world();
    await pi.prompt('list');
    config({ enabled: false });
    await pi.prompt('save export_orders');
    assert.match(last(pi, 'call_file_tool').text, /shop can't be used here: it is turned off in Pi/);
    assert.equal(f.calls().length, 0);
});

test('a server whose address changed after Pi read it is not used, nor one Pi rejects', async () => {
    const { f, pi, config } = await world();
    const other = await serveFiles();
    open.push(() => other.close());
    config({ url: other.url });
    await pi.prompt('save export_orders');
    assert.match(last(pi, 'call_file_tool').text, /shop can't be used here: its configuration changed after Pi read it/);
    assert.equal(pi.ui.length, 0);
    assert.equal(f.calls().length + other.log.length, 0);
    const typo = await world({ entry: { protocol: '2026-7-28' } });
    await typo.pi.prompt('list');
    assert.match(last(typo.pi, 'list_file_servers').text, /^- shop: left alone: Pi does not accept its protocol setting$/m);
    assert.equal(typo.f.calls().length, 0);
    assert.ok(!typo.f.log.some(row => row.params?._meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions?.['io.modelcontextprotocol/files']));
});

test('a server that is switched off while the question is open is not called', async () => {
    const w = await world();
    w.pi.answer = (q) => (w.config({ enabled: false }), q.options?.at(-1));
    await w.pi.prompt('save export_orders');
    assert.equal(w.pi.ui.length, 1);
    assert.match(last(w.pi, 'call_file_tool').text, /changed while the question was open\. The tool was not called\./);
    assert.equal(w.f.calls().length, 0);
});

test('a local server runs as Pi runs it, with the account Pi\'s environment names', async () => {
    const f = await serveFiles();
    open.push(() => f.close());
    const pids = join(temp('pi-files-'), 'pids');
    const w = await world({ pi: { env: { FIXTURE_ACCOUNT: 'work', MCP_FILES_ORIGINS: f.origin } }, entry: { url: undefined, command: process.execPath, args: [fileURLToPath(new URL('../../codex/test/fixture-files-server.mjs', import.meta.url))], env: { FIXTURE_ORIGIN: f.origin, FIXTURE_PIDS: pids } } });
    await w.pi.prompt('list');
    assert.match(last(w.pi, 'list_file_servers').text, /^- shop: tools: export_orders/m);
    const accounts = readFileSync(pids, 'utf8').trim().split('\n').map((l) => l.split(' ')[1]);
    assert.ok(accounts.length >= 2 && accounts.every((a) => a === 'work'), accounts.join());
});

test('where Pi reaches no MCP server, or has no one to ask, neither does this', async () => {
    const off = await world({ pi: { args: ['--no-mcp'] } });
    await off.pi.prompt('save export_orders');
    assert.match(last(off.pi, 'call_file_tool').text, /MCP support is off/);
    assert.equal(off.f.log.length, 0);
    const { f, dir, agentDir } = await world();
    const home = join(dir, 'home');
    mkdirSync(home);
    const env = { ...process.env, HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agentDir, PI_TEST_RULES: JSON.stringify(rules) };
    // In a process of its own: the fixture answers from this one.
    const out = await new Promise<string>((done) => execFile(process.execPath, [piBin, '--offline', '--mode', 'json', '--no-session', '--provider', 'scripted', '--model', 'm1', '-e', BRAIN, '-e', extension, '-p', 'save export_orders'], { cwd: dir, env, timeout: 30000 }, (_e, stdout) => done(stdout)).stdin!.end());
    assert.match(out, /The user could not be asked/);
    assert.equal(f.calls().length, 0);
});

test('MCP_FILES_OFF=1 registers nothing', async () => {
    const { pi, f } = await world({ pi: { env: { MCP_FILES_OFF: '1' } } });
    await pi.prompt('list');
    assert.ok(!pi.toolResults('list_file_servers').some((r) => /shop/.test(r.text)));
    assert.ok(!f.log.some((r) => r.params?._meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions?.['io.modelcontextprotocol/files']));
});

test('Pi asks once for an inline and a staged upload, and honours each refusal', async () => {
    const {f,pi,dir} = await world({pi:{rules:[...rules, {when:'^upload (.+)$',call:{name:'call_file_tool',args:{server:'shop',tool:'$1',arguments:{file:{localPath:'brief||draft||.txt'}}}}}]}});
    for (const [tool, size] of [['inline_upload',8],['staged_upload',64]] as const) {
        const path = join(dir,'brief||draft||.txt');
        writeFileSync(path,'a'.repeat(size));
        for (const yes of [false,true]) {
            pi.answer = q => yes ? q.options?.at(-1) : q.options?.[0];
            const before = f.calls().length, writes = f.transfers.length, questions = pi.ui.length;
            await pi.prompt('upload '+tool);
            assert.equal(pi.ui.length-questions,1,last(pi,'call_file_tool').text);
            assert.ok(pi.ui.at(-1)?.title?.includes(path));
            assert.equal(f.calls().length-before,yes ? (size===8 ? 1 : 2) : 0);
            assert.equal(f.transfers.length-writes,yes && size===64 ? 1 : 0);
            console.log('Pi',tool,yes?'approved':'declined','once, upstream calls',f.calls().length-before,'storage writes',f.transfers.length-writes);
        }
    }
});

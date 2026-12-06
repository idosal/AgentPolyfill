// The extension as Copilot runs it, joined to a stand-in for the session (the shapes of Copilot 1.0.105's
// extension API), against the fixture server, with Copilot's own configuration files in a throwaway home.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { askCopilot, PAGE, start, type Join, type Session, type Tool } from '../src/main.ts';

const open: (() => unknown)[] = [];
after(async () => {
    for (const close of open.reverse()) await close();
});

type Answer = (message: string, choices: string[]) => { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> } | Promise<never>;
const yes: Answer = (_, choices) => ({ action: 'accept', content: { decision: choices.at(-1) } });

async function world(o: { plugin?: boolean; server?: Parameters<typeof serveFiles>[0]; entry?: Record<string, unknown>; servers?: Record<string, unknown>; interactive?: boolean; env?: Record<string, string> } = {}) {
    const f = await serveFiles(o.server);
    const home = mkdtempSync(join(tmpdir(), 'copilot-files-'));
    const config = (servers: Record<string, unknown>) => writeFileSync(join(home, 'mcp-config.json'), JSON.stringify({ mcpServers: servers }));
    const servers = { shop: { type: 'http', url: f.url, tools: ['*'], ...o.entry }, ...o.servers };
    const plugin = { name: 'orders', marketplace: 'local', version: '1', enabled: true, rootPath: join(home, 'orders') };
    if (o.plugin) {
        mkdirSync(plugin.rootPath);
        writeFileSync(join(plugin.rootPath, 'plugin.json'), JSON.stringify({ name: 'orders', version: '1', mcpServers: servers }));
        config({ shop: { type: 'http', url: 'http://127.0.0.1:1' } });
    } else config(servers);
    const rows = Object.keys(servers).map(name => o.plugin
        ? { name, enabled: true, source: 'plugin', sourcePlugin: plugin.name, sourcePluginVersion: plugin.version }
        : { name, enabled: true, source: 'user' });
    const sessionId = randomUUID();
    const questions: string[] = [];
    const s = { answer: yes, during: undefined as undefined | (() => void), reload: () => {} };
    let tools: Tool[] = [];
    let context = '';
    const runtime = await start(
        (async (options) => {
            tools = options.tools ?? [];
            context = (await options.hooks?.onSessionStart())?.additionalContext ?? '';
            const session: Session = {
                sessionId,
                on: (type, handler) => {
                    if (type === 'session.mcp_server_status_changed') s.reload = () => handler({});
                    return () => {};
                },
                capabilities: { ui: { elicitation: o.interactive ?? true } },
                rpc: { mcp: { listConfigured: async () => ({ servers: rows }) }, plugins: { list: async () => ({ plugins: [plugin] }) } },
                ui: {
                    elicitation: async ({ message, requestedSchema }) => {
                        questions.push(message);
                        s.during?.();
                        const choices = ((requestedSchema.properties as Record<string, { enum: string[] }>).decision!).enum;
                        return s.answer(message, choices);
                    }
                }
            };
            return session;
        }) as Join,
        { COPILOT_HOME: home, HOME: home, PATH: process.env.PATH, ...o.env }
    );
    open.push(() => rmSync(home, { recursive: true, force: true }), () => f.close(), () => runtime.stop());
    const downloads = join(home, 'mcp-files', 'downloads');
    const run = async (name: string, args: Record<string, unknown>, id = sessionId) => (await tools.find((t) => t.name === name)!.handler(args, { sessionId: id })).textResultForLlm;
    return { f, home, s, plugin, questions, tools: () => tools, context: () => context, config, run, downloads, kept: () => (existsSync(downloads) ? readdirSync(downloads, { recursive: true }).map(String) : []) };
}
const save = (tool: string, args: Record<string, unknown> = { note: 'October' }, server = 'shop') => ({ server, tool, arguments: args });

test('Copilot shows the whole call in pages before the choice, calls the tool once, and is told where the file is', async () => {
    const { f, run, questions, downloads, context, tools } = await world({ entry: { headers: { Authorization: 'Bearer the-token-in-the-config' } } });
    assert.match(await run('list_file_servers', {}), /^- shop: tools: .*\bexport_orders\b/m);
    const r = await run('call_file_tool', save('export_orders', { note: 'October '.repeat(30) }));
    assert.ok(questions.length > 1, 'a long question comes in parts');
    // What the parts show, read as one text: a line broken at a space reads as one space.
    const shown = questions.map((q) => q.split('\n').slice(1).join('\n')).join('\n').replace(/\s+/g, ' ');
    const joined = questions.map((q) => q.split('\n').slice(1).join('')).join('');
    for (const part of ['Call export_orders on the MCP server "shop"', 'October October', "Copilot's own approval of the server's tools"]) assert.ok(shown.includes(part), part);
    assert.ok(joined.includes(downloads), 'the folder, broken across lines where it has no space');
    for (const q of questions) {
        const lines = q.split('\n');
        assert.ok(lines.length <= PAGE.rows + 1 && lines.every((l) => l.length <= PAGE.columns), 'each part fits the dialog');
    }
    assert.match(questions[0]!, /^mcp-files \(part 1 of \d+\)/);
    const path = /^- saved: "([^"]+)"/m.exec(r)?.[1];
    assert.ok(path && basename(path) === 'orders.csv', r);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(f.calls().length, 1);
    assert.equal(f.fetched[0]!.headers.authorization, 'Bearer the-token-in-the-config');
    for (const secret of ['/downloads/orders', 'a-file-token', 'the-token-in-the-config']) assert.ok(!r.includes(secret), secret);
    // The model is told at the session's start to use this tool and not the server's own as well; Copilot's prompt shows the description, which stays short.
    assert.match(context(), /calling both runs it twice/);
    assert.doesNotMatch(tools().find((t) => t.name === 'call_file_tool')!.description, /calling both/);
    assert.deepEqual(tools().filter((t) => t.skipPermission).map((t) => t.name).sort(), ['describe_file_tool', 'list_file_servers']);
});

test('a no on any part, a closed dialog, or no one to ask sends nothing', async () => {
    const w = await world();
    let part = 0;
    w.s.answer = (_, choices) => (++part === 1 ? { action: 'accept', content: { decision: choices.at(-1) } } : { action: 'accept', content: { decision: choices[0] } });
    assert.match(await w.run('call_file_tool', save('export_orders', { note: 'x'.repeat(400) })), /chose not to call/);
    w.s.answer = () => ({ action: 'cancel' });
    assert.match(await w.run('call_file_tool', save('export_orders')), /chose not to call/);
    w.s.answer = () => ({ action: 'accept', content: { decision: 'something typed' } });
    assert.match(await w.run('call_file_tool', save('export_orders')), /chose not to call/);
    w.s.answer = () => Promise.reject(new Error('the dialog failed'));
    assert.match(await w.run('call_file_tool', save('export_orders')), /could not be asked \(Copilot did not show the question/);
    assert.equal(w.f.calls().length, 0);
    assert.deepEqual(w.kept(), []);
    const quiet = await world({ interactive: false });
    assert.match(await quiet.run('call_file_tool', save('export_orders')), /could not be asked \(this Copilot session has no one to ask/);
    assert.equal(quiet.f.calls().length, 0);
});

test("only the tools a server's entry lets Copilot offer are used, and only for the session it joined", async () => {
    const w = await world();
    const narrow = await world({ entry: { tools: ['plain'] } });
    const listed = await narrow.run('list_file_servers', {});
    assert.match(listed, /^- shop: tools: plain$/m);
    assert.match(await narrow.run('call_file_tool', save('export_orders')), /doesn't let Copilot use export_orders on shop/);
    assert.equal(narrow.f.calls().length, 0);
    assert.match(await w.run('call_file_tool', save('export_orders'), randomUUID()), /answers only the Copilot session it joined/);
    assert.equal(w.f.calls().length, 0);
});

test('an installed plugin can supply a file tool and disabling it during approval prevents the call', async () => {
    const w = await world({ plugin: true, entry: { tools: ['export_orders'] } });
    assert.match(await w.run('list_file_servers', {}), /^- shop: tools: export_orders$/m);
    assert.match(await w.run('call_file_tool', save('export_orders')), /orders\.csv/);
    assert.equal(w.f.calls().length, 1);
    w.s.during = () => { w.plugin.enabled = false; };
    assert.match(await w.run('call_file_tool', save('export_orders')), /changed while the question was open/);
    assert.equal(w.f.calls().length, 1);
    assert.doesNotMatch(await w.run('list_file_servers', {}), /shop: tools:/);
});

test('a question left open lapses, and a cancelled call cancels it', async () => {
    // The question's own timer doesn't keep the process up, so the test does while it waits.
    const keep = setInterval(() => {}, 1000);
    after(() => clearInterval(keep));
    const never: Session = { sessionId: 's', capabilities: { ui: { elicitation: true } }, ui: { elicitation: () => new Promise(() => {}) } };
    assert.deepEqual(await askCopilot(never, new AbortController().signal, 50)('Call it?', {}, 'start'), { unavailable: 'the question was not answered in time' });
    const ac = new AbortController();
    const asked = askCopilot(never, ac.signal, 60_000)('Call it?', {}, 'start');
    ac.abort();
    assert.deepEqual(await asked, { action: 'cancel' });
    clearInterval(keep);
});

test('a server whose configuration changes while the question is open is not called', async () => {
    const w = await world();
    w.s.during = () => (w.config({ shop: { type: 'http', url: `${w.f.url}?moved=1`, tools: ['*'] } }), w.s.reload());
    assert.match(await w.run('call_file_tool', save('export_orders')), /changed while the question was open/);
    assert.equal(w.f.calls().length, 0);
});

test('an entry that changed on disk is used only once Copilot has loaded it', async () => {
    const w = await world();
    w.config({ shop: { type: 'http', url: `${w.f.url}?moved=1`, tools: ['*'] } });
    assert.match(await w.run('list_file_servers', {}), /^- shop: left alone: its configuration changed after Copilot loaded it/m);
    assert.match(await w.run('call_file_tool', save('export_orders')), /shop can't be used here: its configuration changed after Copilot loaded it/);
    w.s.reload();
    await new Promise((r) => setTimeout(r, 50));
    assert.match(await w.run('list_file_servers', {}), /^- shop: tools: /m);
    assert.equal(w.f.calls().length, 0);
});

test('an answer that invites a resend is not sent again, and MCP_FILES_OFF joins with nothing', async () => {
    const w = await world({ server: { answersCalls: 421 } });
    assert.match(await w.run('call_file_tool', save('export_orders')), /may have run all the same/);
    assert.equal(w.f.calls().length, 1);
    const off = await world({ env: { MCP_FILES_OFF: '1' } });
    assert.deepEqual(off.tools(), []);
});

test('the bundle is what the sources build to, at the version they say', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('plugin', 'plugin.json')) as { version: string }).version, version);
    assert.ok(read('src', 'main.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
    execFileSync(process.execPath, [join(root, 'build.mjs'), '--check'], { cwd: root, stdio: 'pipe' });
});

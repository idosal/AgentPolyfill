// The built plugin in a real OpenCode (the pinned release in tools/opencode), isolated, with a scripted model,
// against the fixture server. The test stands in for the terminal: it takes the plugin's question from OpenCode's
// event stream and answers it through OpenCode's API, as src/tui.ts does.

import assert from 'node:assert/strict';
import { writeFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { World, waitFor, type McpConfig, type Rule } from '../../../../tools/opencode/harness.ts';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';

const plugin = fileURLToPath(new URL('../plugin', import.meta.url));
const open: (() => unknown)[] = [];
afterEach(async () => {
    for (const close of open.splice(0).reverse()) await close();
});

type Question = { sessionID: string; ticket: string };

/** OpenCode, with the plugin and the fixture as `shop`, and what the plugin announces on OpenCode's event stream. */
async function world(o: { server?: Parameters<typeof serveFiles>[0]; shop?: Partial<McpConfig>; mcp?: Record<string, McpConfig>; permissions?: Rule[]; env?: Record<string, string> } = {}) {
    const f = await serveFiles(o.server);
    const w = new World({ plugins: [plugin], mcp: { shop: { type: 'remote', url: f.url, oauth: false, ...o.shop } as McpConfig, ...o.mcp }, permissions: o.permissions, env: o.env });
    const abort = new AbortController();
    open.push(() => f.close(), () => w.stop(), () => abort.abort());
    await w.start();
    const announced: Question[] = [];
    const response = await fetch(`${w.url}/api/event`, { headers: { authorization: `Basic ${Buffer.from(`opencode:${w.password}`).toString('base64')}` }, signal: abort.signal });
    assert.ok(response.ok && response.body);
    void (async () => {
        let buffered = '';
        try {
            for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
                buffered += chunk;
                let at: number;
                while ((at = buffered.indexOf('\n\n')) >= 0) {
                    const json = buffered.slice(0, at).split('\n').find((l) => l.startsWith('data: '))?.slice(6);
                    buffered = buffered.slice(at + 2);
                    const event = json ? JSON.parse(json) : undefined;
                    if (event?.type === 'rpc.mcp-files-dialog.question') announced.push(event.data);
                }
            }
        } catch {
            // the stream ends with the test
        }
    })();
    const dialog = async (method: string, input: Record<string, unknown>) =>
        (await w.api<{ output: Record<string, string> }>('POST', `/api/rpc/mcp-files-dialog/${method}?location[directory]=${encodeURIComponent(w.project)}`, { input })).output;
    const session = await w.createSession();
    const downloads = join(w.home, '.local', 'share', 'opencode', 'mcp-files', 'downloads');
    return {
        f,
        w,
        session,
        dialog,
        /** The next question the plugin announces, taken as the terminal showing its session takes it. */
        async next() {
            const q = await waitFor(() => announced.shift(), 30_000, 'the question');
            const taken = (await dialog('question', q)) as { title?: string; message?: string; proof?: string };
            return { ...q, ...taken, reply: (action: string) => dialog('reply', { ...q, proof: taken.proof, action }) };
        },
        /** Runs a prompt to its end, and gives what the last call of a tool of the plugin returned. */
        async run(text: string, during?: () => Promise<unknown>) {
            const since = (await w.session(session)).time.idle ?? 0;
            await w.prompt(session, text);
            await during?.();
            await w.idle(session, since, 60_000);
            return lastResult(w);
        },
        kept: () => (existsSync(downloads) ? readdirSync(downloads, { recursive: true }).map(String) : []),
        downloads
    };
}

/** The last tool result OpenCode sent the model. */
function lastResult(w: World): string {
    for (const r of w.llmRequests().reverse()) {
        const m = r.messages.findLast((x) => x.role === 'tool');
        if (m) return typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
    }
    return '';
}

const call = (tool: string, args: Record<string, unknown> = { note: 'October' }) => `CALL mcp_files_call_file_tool ${JSON.stringify({ server: 'shop', tool, arguments: args })}`;

test('OpenCode shows the whole call in its own session, calls the tool once, and is told where the file is', async () => {
    const { f, w, session, dialog, next, run, downloads } = await world({ shop: { headers: { Authorization: 'Bearer the-token-in-the-config' } } });
    const other = await w.createSession();
    const listed = await run('CALL mcp_files_list_file_servers {}');
    assert.match(listed, /^- shop: tools: .*\bexport_orders\b/m);
    const r = await run(call('export_orders'), async () => {
        const q = await next();
        assert.equal(q.sessionID, session);
        // The question is the session's, and handed out once.
        assert.deepEqual(await dialog('question', { sessionID: other, ticket: q.ticket }), {});
        assert.deepEqual(await dialog('question', { sessionID: session, ticket: q.ticket }), {});
        assert.equal(q.title, 'Approve an MCP file call');
        for (const part of ['Call export_orders on the MCP server "shop"', '"note": "October"', downloads, "shop's own address, or any public address shop names", "OpenCode's other plugins that watch calls of the server's own tool don't see it."]) assert.ok(q.message!.includes(part), part);
        // A reply without the proof does nothing.
        await dialog('reply', { sessionID: session, ticket: q.ticket, proof: 'guessed', action: 'accept' });
        assert.equal(f.calls().length, 0);
        await q.reply('accept');
    });
    const path = /^- saved: "([^"]+)"/m.exec(r)?.[1];
    assert.ok(path && basename(path) === 'orders.csv', r);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.match(r, /Exported orders\.csv\. October/);
    assert.equal(f.calls().length, 1);
    assert.equal(f.fetched[0]!.headers.authorization, 'Bearer the-token-in-the-config');
    // Nothing of where the file came from, or of the credential, reached the model.
    for (const secret of ['/downloads/orders', 'a-file-token', 'the-token-in-the-config']) assert.ok(!JSON.stringify(w.llmRequests()).includes(secret), secret);
    // The model is told to use this tool, and not the server's own as well.
    const tools = JSON.stringify(w.llmRequests().at(-1)?.tools ?? []);
    assert.match(tools, /calling both runs it twice/);
});

test('a no, or a frontend that closes the question, sends nothing', async () => {
    const { f, next, run, kept } = await world();
    assert.match(await run(call('export_orders'), async () => (await next()).reply('decline')), /chose not to call/);
    assert.match(await run(call('export_orders'), async () => (await next()).reply('cancel')), /chose not to call/);
    assert.equal(f.calls().length, 0);
    assert.deepEqual(kept(), []);
});

test("OpenCode's own rules for the server's tool hold after the question: a deny refuses the call, an ask asks", async () => {
    const denied = await world({ permissions: [{ action: 'shop_export_orders', resource: '*', effect: 'deny' }] });
    const r = await denied.run(call('export_orders'), async () => (await denied.next()).reply('accept'));
    assert.doesNotMatch(r, /saved:/);
    assert.equal(denied.f.calls().length, 0);

    const asked = await world({ permissions: [{ action: 'shop_export_orders', resource: '*', effect: 'ask' }] });
    const saved = await asked.run(call('export_orders'), async () => {
        // The plugin's question first, then OpenCode's own, as its rules are once the person has answered.
        await (await asked.next()).reply('accept');
        assert.equal(asked.f.calls().length, 0);
        const [p] = await waitFor(async () => {
            const all = await asked.w.permissions(asked.session);
            return all.length ? all : undefined;
        }, 30_000, "OpenCode's own question");
        assert.equal(p!.action, 'shop_export_orders');
        assert.deepEqual(p!.metadata?.input, { note: 'October' });
        await asked.w.reply(asked.session, p!.id, 'once');
    });
    assert.match(saved, /^- saved: /m);
    assert.equal(asked.f.calls().length, 1);
});

test('a server OpenCode does not connect is left alone, and so is a tool OpenCode does not have', async () => {
    const { f, run } = await world({ mcp: { off: { type: 'remote', url: 'http://127.0.0.1:9/mcp', disabled: true }, gone: { type: 'remote', url: 'http://127.0.0.1:9/mcp' } } });
    const listed = await run('CALL mcp_files_list_file_servers {}');
    assert.match(listed, /^- off: left alone: /m);
    assert.match(listed, /^- gone: left alone: OpenCode has no working connection to it in this project \(failed\)$/m);
    // hidden_export is listed only to a client that takes files, so OpenCode has no tool of that name.
    assert.doesNotMatch(listed, /hidden_export/);
    assert.match(await run(call('hidden_export', {})), /doesn't let OpenCode use hidden_export on shop/);
    assert.equal(f.calls().length, 0);
});

test('a server that answers a call with an HTTP status that invites a resend is not called again', async () => {
    const { f, next, run } = await world({ server: { answersCalls: 421 } });
    const r = await run(call('export_orders'), async () => (await next()).reply('accept'));
    assert.match(r, /may have run all the same/);
    assert.equal(f.calls().length, 1);
});

test('OpenCode asks once for an inline and a staged upload, and honours each refusal', async () => {
    const {f,w,next,run} = await world();
    for (const [tool,size] of [['inline_upload',8],['staged_upload',64]] as const) {
        const path = join(w.project, 'brief||draft||.txt');
        writeFileSync(path,'a'.repeat(size));
        for (const yes of [false,true]) {
            const before = f.calls().length, writes = f.transfers.length;
            const answer = await run(call(tool,{file:{localPath:'brief||draft||.txt'}}),async()=>{
                const q=await next(); assert.ok(q.message?.includes(path)); await q.reply(yes?'accept':'decline');
            });
            assert.match(answer,yes?/returned no file/:/not called/);
            assert.equal(f.calls().length-before,yes ? (size===8 ? 1 : 2) : 0);
            assert.equal(f.transfers.length-writes,yes && size===64 ? 1 : 0);
            console.log('OpenCode',tool,yes?'approved':'declined','once, upstream calls',f.calls().length-before,'storage writes',f.transfers.length-writes);
        }
    }
});

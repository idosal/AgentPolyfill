// The built plugin (plugin/dist) run as Muse runs it: its MCP server over stdio for one session, and its hooks with
// the input Muse gives them, in a throwaway home with Muse's settings, against the fixture server. A stand-in
// `muse` command answers the enterprise-policy check (`muse config status`).

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { askTyped, cleanLegacy, CONFIRM_TTL_MS, confirmFromPrompt, consume, displayRequest, openQuestion, showQuestion, purge, sweep } from '../src/confirm.ts';

type Json = Record<string, unknown>;
const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'plugin', 'dist');
const manifest = JSON.parse(readFileSync(join(root, 'plugin', '.muse-plugin', 'plugin.json'), 'utf8'));
function command(bundle: string): string[] {
    const entry = [...manifest.capabilities.mcpServers, ...manifest.capabilities.hooks]
        .find(item => item.command.at(-1) === 'dist/' + bundle);
    return [...entry.command.slice(1, -1), join(dist, bundle)];
}
const fakeMuse = fileURLToPath(new URL('../../../events/muse/test/fake-muse.mjs', import.meta.url));
const open: (() => unknown)[] = [];
after(async () => {
    for (const close of open.reverse()) await close();
});

async function world(o: { server?: Parameters<typeof serveFiles>[0]; entry?: Json; selected?: string[] | null; enabled?: boolean; policy?: boolean; settings?: Json } = {}) {
    const f = await serveFiles(o.server);
    const home = mkdtempSync(join(tmpdir(), 'muse-files-'));
    const data = join(home, 'plugin-data');
    const bin = join(home, 'bin');
    for (const d of [join(home, '.config', 'muse'), data, bin]) mkdirSync(d, { recursive: true });
    writeFileSync(join(bin, 'muse'), `#!/bin/sh\nexec "${process.execPath}" "${fakeMuse}" "$@"\n`);
    chmodSync(join(bin, 'muse'), 0o755);
    const settings = (servers: Json, enabled = o.enabled ?? true) =>
        writeFileSync(join(home, '.config', 'muse', 'settings.json'), JSON.stringify({ mcpServers: servers, runtime_capabilities: { 'plugin:mcp-files:mcp_server:files': { enabled } } }));
    settings({ shop: { type: 'http', url: f.url, headers: { Authorization: 'Bearer the-token-in-the-config' }, ...o.entry } });
    // null: the person named no connections, so every one is used.
    if (o.selected !== null) writeFileSync(join(data, 'muse-servers.json'), JSON.stringify(o.selected ?? ['shop']));
    if (o.settings) writeFileSync(join(data, 'settings.json'), JSON.stringify(o.settings));
    const session = randomUUID();
    const env = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, MUSE_PLUGIN_DATA_DIR: data, MUSE_SESSION_ID: session, ...(o.policy ? { FAKE_MUSE_POLICY: 'present' } : {}) };
    const hook = (name: string, input: Json): Json => {
        const run = spawnSync(process.execPath, command(name), { env, input: JSON.stringify({ session_id: session, ...input }), encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        assert.equal(run.stderr, '');
        const out = run.stdout;
        return out ? (JSON.parse(out) as Json) : {};
    };
    const say = (prompt: string) => hook('user-prompt-submit.mjs', { hook_event_name: 'UserPromptSubmit', prompt });
    const shown = (response?: unknown) => hook('show-question.mjs', { hook_event_name: 'PostToolUse', tool_name: 'mcp__plugin_mcp_files_files__call_file_tool', tool_response: response });
    open.push(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }), () => f.close());
    const start = async () => {
        const host = await startServer(env);
        return {...host, async call(name: string, args: Json, display = true) {
            const result = await host.call(name, args);
            const question = display && name === 'call_file_tool' && result.text.includes('Files question ') ? shown(result.text) : undefined;
            return {...result, display: String(question?.systemMessage ?? '')};
        }};
    };
    const downloads = join(data, 'downloads');
    return { f, home, data, session, env, settings, hook, say, shown, start, ...await start(), downloads, kept: () => (existsSync(downloads) ? readdirSync(downloads, { recursive: true }).map(String) : []) };
}

async function startServer(env: NodeJS.ProcessEnv) {
    const child: ChildProcess = spawn(process.execPath, command('server.mjs'), { env, cwd: env.HOME, stdio: ['pipe', 'pipe', 'inherit'] });
    const gone = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolve =>
        child.once('exit', (code, signal) => resolve({ code, signal })));
    const waiting = new Map<number, (m: Json) => void>();
    let next = 1;
    createInterface({ input: child.stdout! }).on('line', (line) => {
        const m = JSON.parse(line) as Json;
        if (typeof m.id === 'number') waiting.get(m.id)?.(m);
    });
    const request = (method: string, params: Json = {}) => {
        const id = next++;
        const answer = new Promise<Json>((done) => waiting.set(id, done));
        child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
        return answer;
    };
    // Muse declares no elicitation (1.4.25).
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'tbh', version: '0.1.0' } });
    const call = async (name: string, args: Json) => {
        const r = (await request('tools/call', { name, arguments: args })).result as { content: { text?: string }[]; isError?: boolean };
        return { text: r.content.map((c) => c.text ?? '').join('\n'), isError: r.isError === true };
    };
    const stop = (signal?: NodeJS.Signals) => {
        if (child.exitCode === null && child.signalCode === null) {
            if (signal) child.kill(signal);
            else child.stdin!.end();
        }
        return gone;
    };
    open.push(stop);
    return { call, request, stop, pid: child.pid! };
}
const save = (args: Json = { note: 'October' }, tool = 'export_orders') => ({ server: 'shop', tool, arguments: args });
const phraseOf = (text: string) => /To approve, type exactly: (save \S+ \S+ \d+)\b/.exec(text)?.[1];

test('the first call asks for a typed phrase; the person typing it is the yes; the same call then runs once', async () => {
    const w = await world();
    const first = await w.call('call_file_tool', save());
    assert.equal(first.isError, false);
    assert.match(first.text, /Call export_orders on the MCP server "shop"/);
    assert.match(first.text, /"note": "October"/);
    assert.match(first.text, /The tool was not called yet\./);
    const phrase = phraseOf(first.display);
    assert.ok(phrase, first.text);
    assert.match(phrase, / \d{7}$/);
    assert.equal(w.f.calls().length, 0);
    // The hook shows the person the whole question and the phrase, whatever the model repeats.
    const shown = w.shown(first.text) as { systemMessage?: string };
    assert.match(String(shown.systemMessage), /Call export_orders on the MCP server "shop"[\s\S]*To approve, type exactly: save shop export_orders \d{7}\b/);
    // Asking again before the yes gives the same phrase, and calls nothing.
    assert.equal(phraseOf((await w.call('call_file_tool', save())).display), phrase);
    assert.deepEqual(w.hook('user-prompt-submit.mjs', { hook_event_name: 'PostToolUse', prompt: phrase }), {});
    // Anything but the phrase is not a yes.
    assert.deepEqual(w.say('yes please'), {});
    assert.deepEqual(w.say(`${phrase} now`), {});
    const yes = w.say(`  ${phrase.replace(/ /g, '  ')} `) as { hookSpecificOutput?: { additionalContext?: string }; systemMessage?: string };
    assert.match(String(yes.hookSpecificOutput?.additionalContext), /Call call_file_tool again with exactly the same arguments/);
    assert.match(String(yes.systemMessage), /you approved this call/);
    const r = await w.call('call_file_tool', save());
    const path = /^- saved: "([^"]+)"/m.exec(r.text)?.[1];
    assert.ok(path && basename(path) === 'orders.csv', r.text);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(w.f.calls().length, 1);
    for (const secret of ['/downloads/orders', 'a-file-token', 'the-token-in-the-config']) assert.ok(!r.text.includes(secret), secret);
    // The yes was used up: the next call asks again, with a new phrase.
    const again = await w.call('call_file_tool', save());
    assert.ok(phraseOf(again.display) && phraseOf(again.display) !== phrase);
    assert.equal(w.f.calls().length, 1);
});

test('a failed call cannot display another call’s pending question', async () => {
    const w = await world();
    const a = await w.call('call_file_tool', save());
    assert.ok(phraseOf(a.display));
    const b = await w.call('call_file_tool', { ...save(), server: 'missing' });
    assert.ok(b.isError);
    assert.deepEqual(w.shown(b.text), {});
    assert.deepEqual(w.shown(), {});
    assert.ok(String(w.shown(a.text).systemMessage).includes(phraseOf(a.display)!));
});

test('native uploads and downloads stand down replacement apps on the same transport', async () => {
    const w = await world();
    const list = (caps: Json) => w.request('tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': caps } });
    const native = { extensions: { 'io.modelcontextprotocol/files': { download: {}, upload: {} } } };
    assert.deepEqual((await list(native)).result, { tools: [] });
    assert.deepEqual((await list({})).result, { tools: [] });
    writeFileSync(join(w.data, 'settings.json'), '{"MCP_FILES_MAX_MB":"2"}');
    assert.deepEqual((await w.request('tools/list')).result, { tools: [] });
    assert.equal(w.f.calls().length, 0);
});

test('a cleared Files selection cannot expose user connections without the plugin data directory', async () => {
    const w = await world();
    const env: NodeJS.ProcessEnv = { ...w.env, XDG_DATA_HOME: w.home };
    delete env.MUSE_PLUGIN_DATA_DIR;
    const selector = join(root, '../../../tools/muse-grok/select-muse-sources.mjs');
    execFileSync(process.execPath, [selector, 'files', '--clear'], { env });
    const server = await startServer(env);
    assert.doesNotMatch((await server.call('list_file_servers', {})).text, /^- shop: tools/m);
});

test('Files discovery respects project replacement, disablement and invalid config', async () => {
    const w = await world({ selected: null });
    w.settings(Object.fromEntries(['shop', 'replaced', 'disabled'].map(name =>
        [name, { url: w.f.url, headers: { Authorization: 'Bearer user-config' } }])));
    const config = join(w.home, '.mcp.json');
    writeFileSync(config, JSON.stringify({ mcpServers: { replaced: { url: 'https://project.example' }, disabled: { enabled: false } } }));
    const listed = (await w.call('list_file_servers', {})).text;
    assert.match(listed, /^- shop: tools/m);
    assert.doesNotMatch(listed, /^- (replaced|disabled): tools/m);
    writeFileSync(config, '{');
    assert.doesNotMatch((await w.call('list_file_servers', {})).text, /^- shop: tools/m);
});

test('two concurrent packaged calls with one typed yes dispatch once', async () => {
    const w = await world();
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    const results = await Promise.all([w.call('call_file_tool', save()), w.call('call_file_tool', save())]);
    assert.equal(results.filter(r => /^- saved: /m.test(r.text)).length, 1);
    assert.equal(w.f.calls().length, 1);
});

test('a yes is for the exact call it answered, in its own session, and only while the question is fresh', async () => {
    const w = await world();
    const phrase = phraseOf((await w.call('call_file_tool', save())).display)!;
    w.say(phrase);
    // Other arguments are another question: it gets a phrase of its own, and the yes is gone with the first.
    const other = await w.call('call_file_tool', save({ note: 'November' }));
    assert.ok(phraseOf(other.display) && phraseOf(other.display) !== phrase);
    assert.match((await w.call('call_file_tool', save())).display, /To approve, type exactly/);
    assert.equal(w.f.calls().length, 0);
    // Another session's phrase does nothing here.
    assert.deepEqual(w.hook('user-prompt-submit.mjs', { hook_event_name: 'UserPromptSubmit', session_id: randomUUID(), prompt: phrase }), {});
    // A question older than 15 minutes is not answered.
    const current = phraseOf((await w.call('call_file_tool', save())).display)!;
    ageQuestion(w.data, w.session);
    assert.deepEqual(w.say(current), {});
    assert.equal(w.f.calls().length, 0);
});

test('a connection changed after the yes needs a new phrase; one deselected mid-session is not used', async () => {
    const w = await world();
    const phrase = phraseOf((await w.call('call_file_tool', save())).display)!;
    w.say(phrase);
    // The entry changes in Muse after the phrase was typed: the yes was for the connection as it was.
    w.settings({ shop: { type: 'http', url: w.f.url, headers: { Authorization: 'Bearer another-token-in-the-config' } } });
    const again = await w.call('call_file_tool', save());
    const next = phraseOf(again.display);
    assert.ok(next && next !== phrase, again.text);
    assert.equal(w.f.calls().length, 0);
    // Deselected for the plugin, it is neither listed nor called, even after a yes.
    w.say(next);
    writeFileSync(join(w.data, 'muse-servers.json'), '[]');
    assert.doesNotMatch((await w.call('list_file_servers', {})).text, /^- shop: tools/m);
    const after = await w.call('call_file_tool', save());
    assert.equal(w.f.calls().length, 0, after.text);
});

test('with no connection named for the plugin, every Muse connection is used', async () => {
    const w = await world({ selected: null });
    assert.match((await w.call('list_file_servers', {})).text, /^- shop: tools/m);
});

test('only servers selected for the plugin are used; none under an organisation policy; off hooks cannot approve or display a question', async () => {
    const unselected = await world({ selected: [] });
    assert.match((await unselected.call('list_file_servers', {})).text, /None of your MCP servers offers the Files extension/);
    const managed = await world({ policy: true });
    assert.match((await managed.call('list_file_servers', {})).text, /your organisation manages Muse/);
    const listed = await world();
    assert.match((await listed.call('list_file_servers', {})).text, /^- shop: tools: .*\bexport_orders\b/m);
    const off = await world({ enabled: false });
    assert.match((await off.call('call_file_tool', save())).text, /mcp-files was turned off/);
    assert.deepEqual(off.say('save shop export_orders 1234'), {});
    assert.deepEqual(off.shown(), {});
    assert.equal(off.f.calls().length, 0);
    const disabled = await world({ settings: { MCP_FILES_OFF: '1' } });
    assert.deepEqual(((await disabled.request('tools/list')).result as { tools: unknown[] }).tools, []);
});

test('a yes lapses 15 minutes after the question, is taken back by any other message, and ends when the plugin is turned off', async () => {
    const w = await world();
    // Typed in time, but the call comes more than 15 minutes after the question.
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    ageQuestion(w.data, w.session);
    assert.match((await w.call('call_file_tool', save())).display, /To approve, type exactly/);
    // Another message after the phrase takes the yes back.
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    assert.deepEqual(w.say('wait, not that one'), {});
    assert.match((await w.call('call_file_tool', save())).display, /To approve, type exactly/);
    // Turned off after the yes, nothing is called.
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    writeFileSync(join(w.data, 'settings.json'), JSON.stringify({ MCP_FILES_OFF: '1' }));
    assert.match((await w.call('call_file_tool', save())).text, /mcp-files was turned off/);
    assert.equal(w.f.calls().length, 0);
});

function ageQuestion(base: string, session: string) {
    const db = new DatabaseSync(join(base, 'files-confirmation.sqlite'));
    try { db.prepare('UPDATE questions SET issued = issued - ? WHERE session = ?').run(16 * 60_000, session); }
    finally { db.close(); }
}

test('a prompt while disabled revokes consent, even when the server never observed off', async () => {
    const w = await world();
    const config = join(w.data, 'settings.json');
    for (const toggle of [
        (on: boolean) => writeFileSync(config, JSON.stringify({ MCP_FILES_OFF: on ? '0' : '1' })),
        (on: boolean) => w.settings({ shop: { type: 'http', url: w.f.url } }, on),
    ]) {
        toggle(true);
        const first = phraseOf((await w.call('call_file_tool', save())).display)!;
        w.say(first);
        toggle(false);
        assert.deepEqual(w.say('cancel'), {});
        assert.deepEqual(w.say(first), {});
        toggle(true);
        assert.ok(phraseOf((await w.call('call_file_tool', save())).display));
        assert.equal(w.f.calls().length, 0);
    }
});

test('a headless approval between server processes dispatches the repeated call exactly once', async () => {
    const w = await world();
    const phrase = phraseOf((await w.call('call_file_tool', save())).display)!;
    assert.equal(w.f.calls().length, 0);
    assert.deepEqual(await w.stop(), { code: 0, signal: null });
    assert.match(String(w.say(phrase).systemMessage), /you approved this call/);
    const next = await w.start();
    assert.match((await next.call('call_file_tool', save())).text, /^- saved: /m);
    assert.ok(phraseOf((await next.call('call_file_tool', save())).display));
    assert.equal(w.f.calls().length, 1);
});

for (const shutdown of ['clean stop', 'SIGKILL'] as const) {
    test(`startup after ${shutdown} retires a yes given to the running server and keeps one given after its exit`, async () => {
        const w = await world();
        const original = phraseOf((await w.call('call_file_tool', save())).display)!;
        assert.match(String(w.say(original).systemMessage), /you approved this call/);
        const neighbor = randomUUID();
        const other = pending(askTyped(w.data, neighbor, 'shop', 'orders', 'Other question', ''));
        markShown(w.data, neighbor, 'Other question');
        // No prompt is delivered to the hook during this disabled interval.
        writeFileSync(join(w.data, 'settings.json'), '{"MCP_FILES_OFF":"1"}');
        if (shutdown === 'SIGKILL') {
            assert.deepEqual(await w.stop('SIGKILL'), { code: null, signal: 'SIGKILL' });
            assert.throws(() => process.kill(w.pid, 0), { code: 'ESRCH' });
        } else {
            assert.deepEqual(await w.stop(), { code: 0, signal: null });
        }
        const db = new DatabaseSync(join(w.data, 'files-confirmation.sqlite'), { readOnly: true });
        try {
            const pids = db.prepare('SELECT pid FROM server_instances').all().map(row => row.pid);
            assert.deepEqual(pids, shutdown === 'SIGKILL' ? [w.pid] : []);
        } finally { db.close(); }
        writeFileSync(join(w.data, 'settings.json'), '{}');
        assert.match(String(w.hook('user-prompt-submit.mjs', {
            hook_event_name: 'UserPromptSubmit', session_id: neighbor, prompt: other
        }).systemMessage), /you approved this call/);
        const next = await w.start();
        const fresh = phraseOf((await next.call('call_file_tool', save())).display);
        assert.ok(fresh && fresh !== original);
        assert.equal(w.f.calls().length, 0);
        assert.deepEqual(askTyped(w.data, neighbor, 'shop', 'orders', 'Other question', ''), { ready: Number(other.split(' ').at(-1)) });
    });
}

test('overlapping servers keep the surviving process registered when the newer server stops', async () => {
    const w = await world();
    const phrase = phraseOf((await w.call('call_file_tool', save())).display)!;
    const second = await w.start();
    await second.stop();
    assert.match(String(w.say(phrase).systemMessage), /you approved this call/);
    const third = await w.start();
    const fresh = phraseOf((await third.call('call_file_tool', save())).display);
    assert.ok(fresh && fresh !== phrase);
    assert.equal(w.f.calls().length, 0);
});

test('startup retires other sessions’ live-server approvals and observing off purges all questions on tools/list', async () => {
    const w = await world();
    const ask = async () => phraseOf((await w.call('call_file_tool', save())).display)!;
    const first = await ask();
    w.say(first);
    const restart = spawnSync(process.execPath, command('server.mjs'), { env: { ...w.env, MUSE_SESSION_ID: randomUUID() }, input: '', encoding: 'utf8' });
    assert.equal(restart.status, 0, restart.stderr);
    assert.notEqual(await ask(), first);
    assert.equal(w.f.calls().length, 0);
    w.say(await ask());
    writeFileSync(join(w.data, 'settings.json'), '{"MCP_FILES_OFF":"1"}');
    assert.deepEqual((await w.request('tools/list')).result, { tools: [] });
    writeFileSync(join(w.data, 'settings.json'), '{}');
    assert.ok(await ask());
    assert.equal(w.f.calls().length, 0);
});

test('a prompt that times out behind a writer invalidates the old phrase before returning', async () => {
    const w = await world();
    const first = phraseOf((await w.call('call_file_tool', save())).display)!;
    w.say(first);
    assert.ok(existsSync(join(w.data, 'files-confirmation.sqlite')), 'a writer must contend for the actual consent database');
    const db = new DatabaseSync(join(w.data, 'files-confirmation.sqlite'));
    try {
        db.exec('BEGIN IMMEDIATE');
        assert.deepEqual(w.say('cancel'), {});
    } finally { db.close(); }
    assert.deepEqual(w.say(first), {});
    const next = phraseOf((await w.call('call_file_tool', save())).display);
    assert.ok(next && next !== first);
    assert.equal(w.f.calls().length, 0);
    w.say(next);
    await w.call('call_file_tool', save());
    assert.equal(w.f.calls().length, 1);
});

test('a locked database and read-only permit directory still allow revocation', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
    const w = await world();
    const first = phraseOf((await w.call('call_file_tool', save())).display)!;
    w.say(first);
    const dir = join(w.data, 'files-permits');
    const db = new DatabaseSync(join(w.data, 'files-confirmation.sqlite'));
    try {
        db.exec('BEGIN IMMEDIATE');
        chmodSync(dir, 0o500);
        assert.deepEqual(w.say('cancel'), {});
        const [name] = readdirSync(dir);
        assert.equal(readFileSync(join(dir, name), 'utf8'), '');
    } finally { chmodSync(dir, 0o700); db.close(); }
    assert.deepEqual(w.say(first), {});
    assert.ok(phraseOf((await w.call('call_file_tool', save())).display));
    assert.equal(w.f.calls().length, 0);
});

test('each call binds the current download settings and uses them in the file client', async () => {
    const w = await world();
    const values: Record<string, string> = {};
    const configure = () => writeFileSync(join(w.data, 'settings.json'), JSON.stringify(values));
    let phrase = phraseOf((await w.call('call_file_tool', save())).display)!;
    for (const [key, value, shown] of [
        ['MCP_FILES_DIR', join(w.home, 'exports'), join(w.home, 'exports')],
        ['MCP_FILES_MAX_MB', '2', '2 MB'],
        ['MCP_FILES_ORIGINS', 'https://files.example.org', 'https://files.example.org'],
        ['MCP_FILES_CONNECT_TIMEOUT_MS', '2000', 'To approve'],
        ['MCP_FILES_SKIP', 'another-server', 'To approve'],
    ]) {
        w.say(phrase);
        values[key] = value;
        configure();
        const next = (await w.call('call_file_tool', save())).display;
        assert.ok(next.includes(shown), next);
        assert.ok(phraseOf(next) && phraseOf(next) !== phrase, key);
        assert.equal(w.f.calls().length, 0);
        phrase = phraseOf(next)!;
    }
    w.say(phrase);
    const saved = (await w.call('call_file_tool', save())).text;
    const file = /^- saved: "([^"]+)"/m.exec(saved)?.[1];
    assert.ok(file?.startsWith(values.MCP_FILES_DIR + '/'), saved);
    assert.equal(readFileSync(file!, 'utf8'), ORDERS);
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    values.MCP_FILES_SKIP = 'shop';
    configure();
    assert.doesNotMatch((await w.call('list_file_servers', {})).text, /^- shop: tools/m);
    await w.call('call_file_tool', save());
    assert.equal(w.f.calls().length, 1);
});

function scratch() {
    const base = mkdtempSync(join(tmpdir(), 'muse-confirmation-'));
    open.push(() => rmSync(base, { recursive: true, force: true }));
    return base;
}

function pending(result: ReturnType<typeof askTyped>) {
    assert.ok('pending' in result, JSON.stringify(result));
    return result.pending;
}

function markShown(base: string, session: string, text = 'Q', clock = Date.now) {
    const open = openQuestion(base, session, clock)!;
    assert.ok(showQuestion(base, session, displayRequest(text, open.reference), () => {}, clock));
}

function worker(op: string, base: string, session: string, value = '') {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'test', 'consent-worker.mjs'), op, base, session, value],
        { stdio: ['pipe', 'pipe', 'inherit'] });
    const done = new Promise(resolve => child.once('exit', resolve));
    open.push(() => { child.kill('SIGKILL'); return done; });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    return { child, done, next: async () => JSON.parse((await lines.next()).value!) };
}

for (const locked of [false, true]) {
    test(`purge tries every permit and retires old approvals with the database ${locked ? 'locked' : 'writable'}`, async () => {
        const base = scratch();
        const dir = join(base, 'files-permits');
        const sessions = new Map<string, { session: string; code: number }>();
        for (const session of ['a', 'b', 'c']) {
            const phrase = pending(askTyped(base, session, 'shop', 'orders', 'Q', 'entry'));
            markShown(base, session);
            assert.equal(confirmFromPrompt(base, session, phrase), 'shop / orders');
            sessions.set(createHash('sha256').update(session).digest('hex'), { session, code: Number(phrase.split(' ').at(-1)) });
        }
        const [first, ...later] = readdirSync(dir);
        const blocked = join(dir, first);
        const original = sessions.get(first)!;
        rmSync(blocked);
        mkdirSync(blocked); // Neither truncate nor unlink can withdraw this entry.
        const db = new DatabaseSync(join(base, 'files-confirmation.sqlite'));
        try {
            if (locked) {
                db.exec('BEGIN IMMEDIATE');
                assert.throws(() => purge(base), /locked/);
            } else {
                purge(base);
                assert.equal(db.prepare('SELECT count(*) AS n FROM questions').get()!.n, 0);
            }
            for (const name of later) assert.equal(existsSync(join(dir, name)), false);
        } finally { db.close(); }
        rmSync(blocked, { recursive: true });
        writeFileSync(blocked, String(original.code)); // Repair the obstruction with the old permit intact.
        const other = worker('consume', base, original.session, String(original.code));
        assert.equal(await other.next(), 'started');
        assert.equal(await other.next(), false);
        assert.equal(await other.done, 0);
        const fresh = pending(askTyped(base, original.session, 'shop', 'orders', 'Q', 'entry'));
        assert.notEqual(Number(fresh.split(' ').at(-1)), original.code);
        markShown(base, original.session);
        confirmFromPrompt(base, original.session, fresh);
        assert.equal(consume(base, original.session, Number(fresh.split(' ').at(-1)), () => 'current'), true);
    });
}

test('a failed profile-permit withdrawal stays revoked across processes after storage is repaired', async () => {
    const base = scratch();
    const session = 'blocked';
    const phrase = pending(askTyped(base, session, 'shop', 'orders', 'Q', 'entry'));
    markShown(base, session);
    confirmFromPrompt(base, session, phrase);
    const code = phrase.split(' ').at(-1)!;
    const files = [join(base, 'files-permits', createHash('sha256').update(session).digest('hex')), join(base, 'files-profile-permit')];
    const db = new DatabaseSync(join(base, 'files-confirmation.sqlite'));
    try {
        db.exec('BEGIN IMMEDIATE');
        for (const file of files) { renameSync(file, file + '.saved'); mkdirSync(file); }
        assert.throws(() => purge(base), /locked/);
        for (const file of files) { rmSync(file, { recursive: true }); renameSync(file + '.saved', file); }
    } finally { db.close(); }
    const other = worker('consume', base, session, code);
    assert.equal(await other.next(), 'started');
    assert.equal(await other.next(), false);
    assert.equal(await other.done, 0);
});

test('a change during the final enterprise policy lookup invalidates a prepared approval', async () => {
    const w = await world();
    const first = phraseOf((await w.call('call_file_tool', save())).display)!;
    w.say(first);
    // Make the second config-status invocation in this call change an unshown setting.
    const shim = join(w.home, 'bin', 'muse');
    const mutation = join(w.home, 'bin', 'change-on-second.mjs');
    writeFileSync(mutation, `
        import { existsSync, writeFileSync } from 'node:fs';
        import { join } from 'node:path';
        const dir = process.env.MUSE_PLUGIN_DATA_DIR;
        if (existsSync(join(dir, 'checked'))) writeFileSync(join(dir, 'settings.json'), '{"MCP_FILES_CONNECT_TIMEOUT_MS":"2001"}');
        else writeFileSync(join(dir, 'checked'), '');
        await import(${JSON.stringify(fakeMuse)});
    `);
    writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${mutation}" "$@"\n`);
    const answer = await w.call('call_file_tool', save());
    assert.ok(answer.isError, answer.text);
    assert.equal(w.f.calls().length, 0);
    const next = phraseOf((await w.call('call_file_tool', save())).display);
    assert.ok(next && next !== first);
});

test('a live SQLite writer keeps its lock regardless of age; process death releases it to exactly one consumer', async () => {
    const base = scratch();
    const session = randomUUID();
    const phrase = pending(askTyped(base, session, 'shop', 'orders', 'Q', 'entry'));
    markShown(base, session);
    confirmFromPrompt(base, session, phrase);
    const code = phrase.split(' ').at(-1);
    const file = join(base, 'files-confirmation.sqlite');
    assert.equal(statSync(base).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const holder = worker('hold', base, session);
    assert.equal(await holder.next(), 'holding');
    utimesSync(file, 1, 1);
    assert.ok('unavailable' in askTyped(base, session, 'shop', 'orders', 'Q', 'entry'));
    const readers = [worker('consume', base, session, code), worker('consume', base, session, code)];
    assert.deepEqual(await Promise.all(readers.map(r => r.next())), ['started', 'started']);
    holder.child.kill('SIGKILL');
    await holder.done;
    assert.deepEqual((await Promise.all(readers.map(r => r.next()))).sort(), [false, true]);
    assert.deepEqual(await Promise.all(readers.map(r => r.done)), [0, 0]);
});

test('a sweep queued behind a replacement keeps the fresh question and sweeps the expired neighbor', async () => {
    const base = scratch();
    const issueOld = (session: string, code: number) => askTyped(base, session, 'shop', 'orders', 'Old question', '', { now: () => 1, drawCode: () => code });
    issueOld('session', 1000001);
    issueOld('neighbor', 1000003);
    const replace = worker('replace', base, 'session');
    assert.equal(await replace.next(), 'holding');
    const cleanup = worker('sweep', base, 'session');
    assert.equal(await cleanup.next(), 'started');
    replace.child.stdin.end();
    const issued = await replace.next();
    assert.equal(await cleanup.next(), 'swept');
    assert.deepEqual(await Promise.all([replace.done, cleanup.done]), [0, 0]);
    assert.equal(openQuestion(base, 'session', () => CONFIRM_TTL_MS + 2)?.phrase, issued.pending);
    assert.equal(openQuestion(base, 'neighbor', () => 1), undefined);

    // Check the opposite ordering as well. Sweep must own the writer lock before sampling its cutoff.
    const heldSweep = worker('hold-sweep', base, 'session');
    assert.equal(await heldSweep.next(), 'holding');
    assert.ok('unavailable' in askTyped(base, 'session', 'shop', 'orders', 'Third question', ''));
    heldSweep.child.stdin.end();
    assert.equal(await heldSweep.next(), 'swept');
    assert.equal(await heldSweep.done, 0);
    assert.equal(openQuestion(base, 'session', () => CONFIRM_TTL_MS + 2)?.phrase, issued.pending);
});

test('issued digits survive collisions, replacement, consumption, sweep and startup across sessions', async () => {
    const w = await world();
    const base = w.data;
    const draws = [1000001, 1000001, 1000002, 1000001, 1000002, 1000003, 1000001, 1000004];
    const issue = (session: string, q: string) => pending(askTyped(base, session, 'shop', 'orders', q, '', { drawCode: () => draws.shift()! }));
    const first = issue('a', 'October');
    assert.match(first, / 1000001$/);
    const second = issue('b', 'November');
    assert.match(second, / 1000002$/);
    assert.equal(confirmFromPrompt(base, 'b', first), undefined);
    assert.match(issue('a', 'December'), / 1000003$/);
    markShown(base, 'b', 'November');
    confirmFromPrompt(base, 'b', second);
    assert.equal(consume(base, 'b', 1000002, () => 'current'), true);
    sweep(base, () => Date.now() + CONFIRM_TTL_MS + 1);
    await w.stop();
    await w.start();
    assert.match(issue('a', 'October'), / 1000004$/);
    assert.equal(confirmFromPrompt(base, 'a', first), undefined);
    assert.deepEqual(draws, []);
});

test('the consuming transaction checks expiry after final policy lookup, inclusive at the deadline', () => {
    const base = scratch();
    for (const late of [false, true]) {
        let now = 1;
        const clock = () => now;
        const phrase = pending(askTyped(base, 'session', 'shop', 'orders', 'Q', '', { now: clock }));
        markShown(base, 'session', 'Q', clock);
        confirmFromPrompt(base, 'session', phrase, true, clock);
        const code = Number(phrase.split(' ').at(-1));
        const dispatch = consume(base, 'session', code, () => {
            const concurrent = new DatabaseSync(join(base, 'files-confirmation.sqlite'));
            try { assert.throws(() => concurrent.exec('BEGIN IMMEDIATE'), /locked/); }
            finally { concurrent.close(); }
            now += CONFIRM_TTL_MS + Number(late);
            return 'current';
        }, clock);
        assert.equal(dispatch, !late);
        assert.equal(consume(base, 'session', code, () => 'current', clock), false);
    }
});

test('upgrade removes only legacy confirmation records, crashed question files, and pid locks', () => {
    const base = scratch();
    const dir = join(base, 'threads', randomUUID());
    mkdirSync(dir, { recursive: true });
    for (const name of ['files-confirmation.json', 'files-confirmation.json.123.1234abcd.tmp', 'files.lock', 'unrelated.tmp']) {
        writeFileSync(join(dir, name), 'old');
    }
    cleanLegacy(base);
    assert.deepEqual(readdirSync(dir), ['unrelated.tmp']);
});

test('upgrade retires model-visible phrases and preserves the history of issued codes', async () => {
    const w = await world();
    const base = scratch();
    const dir = join(base, 'files-permits');
    mkdirSync(dir);
    const file = join(base, 'files-confirmation.sqlite');
    const old = new DatabaseSync(file);
    try {
        old.exec(`CREATE TABLE issued_codes (code INTEGER PRIMARY KEY);
            CREATE TABLE questions (session TEXT PRIMARY KEY, binding TEXT NOT NULL, code INTEGER NOT NULL,
                phrase TEXT NOT NULL, question TEXT NOT NULL, issued INTEGER NOT NULL, approved INTEGER NOT NULL DEFAULT 0)`);
        for (const approved of [0, 1]) {
            const code = 1000000 + approved;
            const session = String(approved);
            old.prepare('INSERT INTO issued_codes VALUES (?)').run(code);
            old.prepare('INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?)').run(session, 'digest', code,
                'save shop orders ' + code, 'Q', Date.now(), approved);
            writeFileSync(join(dir, createHash('sha256').update(session).digest('hex')), String(code));
        }
    } finally { old.close(); }
    const server = await startServer({ ...w.env, MUSE_PLUGIN_DATA_DIR: base });
    assert.equal(openQuestion(base, '0'), undefined);
    assert.equal(consume(base, '1', 1000001, () => 'current'), false);
    const db = new DatabaseSync(file);
    try { assert.deepEqual(db.prepare('SELECT code FROM issued_codes ORDER BY code').all().map(row => row.code), [1000000, 1000001]); }
    finally { db.close(); }
    await server.stop();
});

test('a call answered with an HTTP status that invites a resend is not sent again', async () => {
    const w = await world({ server: { answersCalls: 421 } });
    w.say(phraseOf((await w.call('call_file_tool', save())).display)!);
    assert.match((await w.call('call_file_tool', save())).text, /may have run all the same/);
    assert.equal(w.f.calls().length, 1);
});

test('the bundles are what the sources build to, at the version they say', () => {
    const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');
    const { version, description } = JSON.parse(read('package.json')) as { version: string; description: string };
    assert.equal((JSON.parse(read('plugin', '.muse-plugin', 'plugin.json')) as { version: string }).version, version);
    assert.ok(read('src', 'server.ts').includes(`const VERSION = '${version}';`));
    assert.match(description, /experimental/);
    execFileSync(process.execPath, [join(root, 'build.mjs'), '--check'], { cwd: root, stdio: 'pipe' });
});

test('a plugin download needs its typed phrase and loses approval when its publisher is disabled', async t => {
    const { pluginProfile } = await import('../../../events/muse/test/plugin-fixture.ts');
    const p = pluginProfile('mcp-files');
    t.after(p.close);
    if (!p.available) return t.skip('Muse Code is unavailable');
    const fixture = await serveFiles();
    t.after(() => fixture.close());
    const name = 'plugin:garden:exports';
    p.install('garden', [{ id: 'exports', transport: 'http', url: fixture.url }]);
    p.install('mcp-files', [{ id: 'files', transport: 'http', url: 'https://unused.example/mcp' }]);
    p.command('plugins', 'approve', 'garden');
    p.command('plugins', 'approve', 'mcp-files');
    const h = await startServer(p.pluginEnv);
    try {
        const args = { ...save(), server: name };
        const ask = async () => {
            const r = await h.call('call_file_tool', args);
            const display = execFileSync(process.execPath, command('show-question.mjs'), {cwd:p.home, env:p.pluginEnv,
                input:JSON.stringify({session_id:p.pluginEnv.MUSE_SESSION_ID, hook_event_name:'PostToolUse',
                    tool_name:'mcp__plugin_mcp_files_files__call_file_tool', tool_response:r.text})});
            const phrase = phraseOf(JSON.parse(String(display)).systemMessage);
            assert.ok(phrase, r.text);
            assert.ok(phrase.startsWith('save ' + name + ' export_orders '));
            execFileSync(process.execPath, command('user-prompt-submit.mjs'), { cwd: p.home, env: p.pluginEnv,
                input: JSON.stringify({ session_id: p.pluginEnv.MUSE_SESSION_ID, hook_event_name: 'UserPromptSubmit', prompt: phrase }) });
        };
        await ask();
        assert.equal(fixture.calls().length, 0);
        const receipt = await h.call('call_file_tool', args);
        assert.match(receipt.text, /orders\.csv/);
        assert.equal(fixture.calls().length, 1);
        await ask();
        p.command('plugins', 'disable', 'garden');
        assert.doesNotMatch((await h.call('call_file_tool', args)).text, /- saved:/);
        assert.equal(fixture.calls().length, 1);
    } finally { await h.stop(); }
});

test('a phrase from an undisplayed question is refused and must be requested again', async () => {
    const w = await world();
    const first = await w.call('call_file_tool', save(), false);
    const phrase = openQuestion(w.data, w.session)!.phrase;
    assert.deepEqual(w.shown({unexpected:true}), {});
    assert.match(JSON.stringify(w.say(phrase)), /ask again/i);
    assert.equal(w.f.calls().length, 0);
    assert.notEqual(phraseOf((await w.call('call_file_tool', save())).display), phrase);
});

test('a decline clears the outstanding question and session permit', async () => {
    const w = await world();
    await w.call('call_file_tool', save());
    w.say('no');
    assert.equal(openQuestion(w.data, w.session), undefined);
    assert.deepEqual(readdirSync(join(w.data, 'files-permits')), []);
});

test('the model cannot repeat the approval phrase if the host drops the display output', async () => {
    const w = await world();
    const result = await w.call('call_file_tool', save(), false);
    const phrase = openQuestion(w.data, w.session)!.phrase;
    assert.ok(!result.text.includes(phrase));
    assert.match(result.text, /ask again/i);
});
test('closing the host cannot leave a stored copy of the question or its paths', async () => {
    const w = await world();
    const path = join(w.home, 'personal-path-fixture.txt');
    writeFileSync(path, 'fixture');
    await w.call('call_file_tool', save({file:{localPath:path}}, 'inline_upload'));
    await w.stop();
    assert.ok(!readFileSync(join(w.data, 'files-confirmation.sqlite')).includes(Buffer.from(path)));
});

test('a repeated question needs its latest display, and a failed display never records success', async () => {
    const w = await world();
    const first = await w.call('call_file_tool', save());
    const current = await w.call('call_file_tool', save(), false);
    const phrase = phraseOf(first.display)!;
    assert.deepEqual(w.shown(first.text), {});
    assert.throws(() => showQuestion(w.data, w.session, current.text, () => { throw Error('closed'); }), /closed/);
    assert.match(JSON.stringify(w.say(phrase)), /ask again/i);
    assert.equal(w.f.calls().length, 0);
});

test('only the phrase in the trusted display sends an inline or staged file', async () => {
    for (const [tool, inline] of [['inline_upload', true], ['staged_upload', false]] as const) {
        const w = await world({server:{settings:{upload:{}, maxInlineBytes:inline ? 256 : 0}}});
        const bytes = 'private upload fixture';
        const path = join(w.home, 'brief||draft||.txt');
        writeFileSync(path, bytes);
        const args = save({file:{localPath:path}}, tool);
        const first = await w.call('call_file_tool', args);
        assert.ok(first.display.includes(path), first.text);
        assert.match(first.display, /22 bytes/);
        const phrase = /To approve, type exactly: (send \S+ \S+ \d{7})/.exec(first.display)?.[1];
        assert.ok(phrase, first.display);
        assert.ok(!first.text.includes(phrase));
        assert.equal(w.f.calls().length, 0);
        assert.equal(w.f.transfers.length, 0);
        w.say(phrase);
        const result = await w.call('call_file_tool', args);
        assert.equal(result.isError, false, result.text);
        assert.equal(w.f.calls().length, inline ? 1 : 2);
        assert.equal(w.f.transfers.length, inline ? 0 : 1);
        assert.ok(!result.text.includes(bytes));
    }
});

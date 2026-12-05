// Run the plugin's registered tools with OpenCode's two approval callbacks under the test's control.
import assert from 'node:assert/strict';
import { EventEmitter, on } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { FilesConnection } from '../../core/src/connection.ts';
import { FILES_EXTENSION } from '../../core/src/targets.ts';
import plugin from '../src/plugin.ts';

const header = 'session-test-header';
type Tool = { name: string; execute(input: unknown, call: unknown): Promise<{ content: string }> };
type Ticket = { sessionID: string; ticket: string };
type Dialog = { question(q: Ticket): Promise<{ proof: string }>; reply(q: Ticket & { proof: string; action: string }): Promise<unknown> };

async function host(t: TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'opencode-files-session-'));
    const oldData = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = dir;
    t.after(() => {
        if (oldData === undefined) delete process.env.XDG_DATA_HOME;
        else process.env.XDG_DATA_HOME = oldData;
        rmSync(dir, { recursive: true, force: true });
    });
    const proto = FilesConnection.prototype;
    const connect = t.mock.method(proto, 'connect', async () => {});
    const close = t.mock.method(proto, 'close', async () => {});
    t.mock.getter(proto, 'connected', () => true);
    t.mock.getter(proto, 'offer', () => ({ offered: true }));
    t.mock.method(proto, 'listTools', async () => [{ name: 'read', inputSchema: { type: 'object', properties: { note: { type: 'string', default: header } } } }]);
    const calls = t.mock.method(proto, 'callTool', async () => ({
        content: [], _meta: { [FILES_EXTENSION]: { downloads: [{ headers: { 'x-test': header } }] } }
    }));
    const tools = new Map<string, Tool>();
    const events = new EventEmitter();
    const config = { status: 'connected', url: 'https://shop.test', id: 'shop_read' };
    const dispose = async () => {};
    const permission = t.mock.fn(async () => {});
    let apply: () => void;
    const stop = await plugin.setup({
        location: { directory: dir },
        event: {
            async *subscribe({ types, signal }: { types: string[]; signal: AbortSignal }) {
                for await (const [e] of on(events, 'event', { signal })) if (types.includes(e.type)) yield e;
            }
        },
        mcp: {
            transform(fn: (editor: unknown) => void) { apply = () => fn({ list: () => [['shop', { type: 'remote', url: config.url }]] }); },
            list() { apply(); return { data: [{ name: 'shop', status: config.status }] }; }
        },
        tool: {
            transform(fn: (editor: unknown) => void) { fn({ namespace() {}, add(tool: Tool) { tools.set(tool.name, tool); } }); return { dispose }; },
            list: () => [{ id: config.id, name: 'read', options: { namespace: 'shop' } }]
        },
        rpc: {
            register(_schema: unknown, dialog: Dialog) {
                return { dispose, events: { async emit(_name: string, q: Ticket) {
                    const { proof } = await dialog.question(q);
                    await dialog.reply({ ...q, proof, action: 'accept' });
                } } };
            }
        },
        permission: { assert: permission }
    } as never);
    t.after(async () => { await stop?.(); });
    const run = async (sessionID: string, name = 'call_file_tool') => (await tools.get(name)!.execute({ server: 'shop', tool: 'read' }, { sessionID, agent: 'build', messageID: 'msg_1', id: 'call', signal: new AbortController().signal })).content;
    return { run, connect, close, calls, config, permission, events };
}

test('two sessions with identical tables get separate upstream connections and target memory', async (t) => {
    const h = await host(t);
    await h.run('ses_A');
    assert.doesNotMatch(await h.run('ses_A', 'describe_file_tool'), /session-test-header/);
    assert.match(await h.run('ses_B', 'describe_file_tool'), /session-test-header/);
    assert.equal(h.connect.mock.callCount(), 2);
    h.config.url += '/changed';
    assert.doesNotMatch(await h.run('ses_A', 'describe_file_tool'), /session-test-header/);
});

test('deleting a session retires its connection and drops its remembered targets', async (t) => {
    const h = await host(t);
    await h.run('ses_A');
    await h.run('ses_B');
    h.events.emit('event', { type: 'session.deleted', data: { sessionID: 'ses_A' } });
    await setImmediate();
    assert.deepEqual(h.close.mock.calls.map((c) => c.this), [h.connect.mock.calls[0]!.this]);
    assert.doesNotMatch(await h.run('ses_B', 'describe_file_tool'), /session-test-header/);
    assert.match(await h.run('ses_A', 'describe_file_tool'), /session-test-header/);
});

test('idle clients retire after the last call and reconnect with the same session memory', async (t) => {
    const h = await host(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const minute = 60_000;
    await h.run('ses_A');
    await h.run('ses_B');
    t.mock.timers.tick(4 * minute);
    let started!: () => void;
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => { started = resolve; });
    const release = new Promise<void>((resolve) => { finish = resolve; });
    h.permission.mock.mockImplementation(async () => { started(); await release; });
    const pending = h.run('ses_A');
    await waiting;
    try {
        await h.run('ses_A', 'describe_file_tool');
        t.mock.timers.tick(5 * minute);
        await setImmediate();
        assert.deepEqual(h.close.mock.calls.map((c) => c.this), [h.connect.mock.calls[1]!.this]);
    } finally {
        finish();
        await pending;
    }
    t.mock.timers.tick(4 * minute);
    assert.equal(h.close.mock.callCount(), 1);
    t.mock.timers.tick(minute);
    await setImmediate();
    assert.equal(h.close.mock.calls[1]?.this, h.connect.mock.calls[0]!.this);
    assert.doesNotMatch(await h.run('ses_A', 'describe_file_tool'), /session-test-header/);
    assert.equal(h.connect.mock.callCount(), 3);
});

for (const change of [{ status: 'disabled' }, { url: 'https://replacement.test' }, { id: 'shop_replacement' }]) {
    test('changing ' + Object.keys(change)[0] + ' during the final permission dialog refuses the call', async (t) => {
        const h = await host(t);
        h.permission.mock.mockImplementation(async () => { Object.assign(h.config, change); });
        const answer = await h.run('ses_A');
        assert.equal(h.permission.mock.callCount(), 1);
        assert.equal(h.calls.mock.callCount(), 0);
        assert.match(answer, /not called/i);
    });
}

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Context, MCPEditor, McpServerConfig, ToolEditor, ToolInfo, SyntheticInput, PermissionAssert } from '../src/opencode.ts';
import { installCopy } from './install-copy.ts';

const fixture = fileURLToPath(new URL('../../claude-code/test/fixture-events-server.ts', import.meta.url));
export function host(t: TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'events-host-'));
    const upstream = join(dir, 'events.jsonl');
    writeFileSync(upstream, '');
    const env = { MCP_EVENTS_STATE: join(dir, 'state'), MCP_EVENTS_BATCH_MS: '10', MCP_EVENTS_WAKE_GAP_S: '0' };
    const old = { ...process.env };
    Object.assign(process.env, env);
    const tools = new Set<(e: ToolEditor) => void>();
    const mcp = new Set<(e: MCPEditor) => void>();
    const wakes: SyntheticInput[] = [];
    const asks: PermissionAssert[] = [];
    const inventory = new Set<string>();
    const reloads: string[] = [];
    const stop: (() => Promise<void>)[] = [];
    const register = <T>(set: Set<T>, cb: T) => {
        set.add(cb);
        return Promise.resolve({
            dispose: async () => {
                set.delete(cb);
            }
        });
    };
    const cfg = (owner: string): McpServerConfig => ({
        type: 'local',
        command: [process.execPath, '--no-warnings', fixture],
        environment: { FIXTURE_UPSTREAM: upstream, FIXTURE_TICKET_DELIVERY: 'poll', FIXTURE_POLL_MS: '100', DECLARER: owner }
    });
    function apply() {
        const map = new Map([
            ['personal', cfg('personal')],
            ['foreign', cfg('foreign')]
        ]);
        const editor: MCPEditor = {
            list: () => [...map],
            get: (key) => map.get(key),
            set: (k, v) => {
                map.set(k, v);
            },
            update: (k, fn) => fn(map.get(k)!),
            remove: (k) => {
                map.delete(k);
            }
        };
        for (const cb of mcp) cb(editor);
        return map;
    }
    const added = () => {
        const out = new Map<string, ToolInfo>();
        for (const cb of tools)
            cb({
                namespace() {},
                add(t) {
                    out.set(t.options!.namespace + '_' + t.name, t);
                }
            });
        return out;
    };
    const context = (owner: string) =>
        ({
            app: { version: '2.4.1' },
            location: { directory: dir, project: { id: 'project', directory: dir, canonical: dir } },
            options: {},
            plugin: { list: async () => ({ data: [owner, ...inventory].map((id) => ({ id, state: { status: 'active' } })) }) },
            tool: {
                list: async () => [...added().keys()].map((id) => ({ id })),
                transform: (cb: (e: ToolEditor) => void) => register(tools, cb),
                reload: async () => { reloads.push(owner); }
            },
            mcp: {
                list: async () => ({ data: [...apply().keys()].map((name) => ({ name, status: 'connected' })) }),
                transform: (cb: (e: MCPEditor) => void) => register(mcp, cb),
                reload: async () => {}
            },
            session: {
                get: async () => ({}),
                hook: async () => ({ dispose: async () => {} }),
                synthetic: async (input: SyntheticInput) => {
                    wakes.push(input);
                    return { id: 'id' };
                }
            },
            event: { subscribe: async function* () {} },
            storage: { get: async () => undefined, set: async () => {} },
            permission: {
                hook: async () => ({ dispose: async () => {} }),
                assert: async (input: PermissionAssert) => {
                    asks.push(input);
                }
            }
        }) as Context;
    async function load(owner: string, settings?: object, replacements?: Record<string, Uint8Array>) {
        const root = join(dir, owner);
        const source =
            'export default { id:' +
            JSON.stringify(owner) +
            ', async setup(ctx) { const r = await ctx.mcp.transform(e => e.set(' +
            JSON.stringify(owner) +
            ',' +
            JSON.stringify(cfg(owner)) +
            ')); return () => r.dispose() } }';
        const { server, terminal } = await installCopy(root, owner, 'deep/events', source, undefined, replacements);
        if (settings) writeFileSync(join(root, 'deep/events/bundle.json'), JSON.stringify(settings));
        const end = await server.setup(context(owner));
        stop.push(end);
        return { end, terminal };
    }
    async function call(action: string, input: object, sessionID = 'ses_one') {
        const tool = [...added()].find(([id]) => id.endsWith('_' + action))?.[1];
        assert.ok(tool);
        return (
            await tool.execute(input, { sessionID, agent: 'build', messageID: 'msg', id: 'call', signal: new AbortController().signal })
        ).content;
    }
    t.after(async () => {
        try {
            for (const end of stop.reverse()) await end();
        } finally {
            for (const k of [...Object.keys(env), 'MCP_EVENTS_OFF']) {
                if (old[k] === undefined) delete process.env[k];
                else process.env[k] = old[k];
            }
            rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        }
    });
    return { load, cfg, stop, added, context, call, asks, wakes, upstream, dir, inventory, reloads };
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export function directory(t: TestContext) {
    const root = mkdtempSync(join(tmpdir(), 'pi-events-bundled-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

export function owner(root: string, name: string, settings?: unknown) {
    const dir = join(root, name);
    const entry = join(dir, 'nested', 'arbitrary', 'bundled.js');
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, '');
    writeFileSync(join(dir, 'server.js'), '');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, pi: { extensions: ['./server.js', './nested/arbitrary/bundled.js'] } }));
    if (settings !== undefined) writeFileSync(join(dirname(entry), 'bundle.json'), JSON.stringify(settings));
    return entry;
}

type Handler = (...args: any[]) => any;
export function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

export function runtime(root: string, hasUI = true, answer: string | undefined = 'Turn on') {
    const bus = new EventEmitter();
    const hooks = new Map<string, Handler[]>();
    const commands = new Map<string, Handler>();
    const questions: { title: string; options: string[] }[] = [];
    const id = randomUUID();
    const ctx = { hasUI, mode: hasUI ? 'rpc' : 'print', cwd: root, isProjectTrusted: () => true, sessionManager: { getSessionId: () => id },
        ui: { select: async (title: string, options: string[], _opts?: { signal?: AbortSignal }): Promise<string | undefined> => { questions.push({ title, options }); return answer; }, notify(_message: string, _level: string) {} } };
    type Tool = { name: string; execute: Handler; exposure?: string };
    const registrations = new Map<string, Tool[]>();
    const seen = new Map<string, { name: string; config: object; extensionPath: string }[]>();
    function api(label: string) {
        const tools: Tool[] = [];
        registrations.set(label, tools);
        return {
            registerTool(tool: typeof tools[number]) {
                const i = tools.findIndex(t => t.name === tool.name);
                if (i < 0) tools.push(tool); else tools[i] = tool;
            },
            registerCommand(name: string, def: { handler: Handler }) { assert.ok(!commands.has(name)); commands.set(name, def.handler); },
            on(name: string, fn: Handler) {
                const hs = hooks.get(name) ?? [];
                hs.push(fn); hooks.set(name, hs);
                return () => { const i = hs.indexOf(fn); if (i >= 0) hs.splice(i, 1); };
            },
            events: { on: (key: string, fn: Handler) => { bus.on(key, fn); return () => bus.off(key, fn); }, emit: (key: string, data: unknown) => bus.emit(key, data) },
            getCommands: () => [{ name: 'mcp', sourceInfo: { path: 'builtin:mcp' } }], getAllTools: () => [],
            getMcpServers: () => seen.get(label) ?? [], sendMessage() {},
        } as unknown as ExtensionAPI;
    }
    const fire = async (name: string, event: object = { reason: 'startup' }) => { for (const fn of [...(hooks.get(name) ?? [])]) {
        const result = await fn(event, ctx);
        if (result?.action === 'handled') return result;
    } };
    return { api, registrations, commands, questions, ctx, seen, fire, async start() { await fire('session_start'); await new Promise(r => setTimeout(r, 15)); },
        async stop() { await fire('session_shutdown'); } };
}

export function setEnv(t: TestContext, key: string, value: string) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
}

export function setup(t: TestContext) {
    const root = directory(t);
    setEnv(t, 'PI_CODING_AGENT_DIR', root);
    setEnv(t, 'MCP_EVENTS_STATE', join(root, 'mcp-events'));
    return root;
}

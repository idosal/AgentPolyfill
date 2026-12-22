import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { bundleSettings } from '../../../events/pi/src/bundle-kit/choices.ts';
import { defineFamily, registerPiBundle, type OwnerScope } from '../../../events/pi/src/bundle-kit/index.ts';
import { packageOf } from '../../../events/pi/src/bundle-kit/package.ts';
import * as piConfig from '../../../events/pi/src/pi-config.ts';
import { TaskApp, TOOLS, type WakeResult } from '../../core/src/app.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { isHttp, mergeServerTables } from '../../core/src/upstream.ts';
import { Redactor, secrets } from '../../core/src/untrusted.ts';
import marker from '../bundle/version.json' with { type: 'json' };
import { claimStore } from './bundle-store.ts';
import { progress, present, resultHandlers } from './handoff.ts';
import { askPi } from './forms.ts';
import { asPiResult } from './bundle-result.ts';

const family = defineFamily({
    id: 'tasks', key: 'tasks', label: 'Tasks', full: 'mcp-tasks-pi',
    off: 'MCP_TASKS_OFF', marker: 'mcp-tasks-pi', askDefault: false,
    names: { copy: 'vendor/tasks', choices: 'mcp-tasks-pi-choices', state: 'mcp-tasks-pi/bundled' },
});

// The kit hands every leader the same context during a session. A newly opened
// session gets a fresh context and holds its wakes until the next user input.
const userInput = Symbol.for('agentpolyfill.tasks.pi.user-input.v1');
type WakeHost = typeof globalThis & { [userInput]?: WeakSet<ExtensionContext> };

function serve(pi: ExtensionAPI, owners: readonly OwnerScope[], ctx: ExtensionContext, prefix: string, folder: string, combine: boolean) {
    const session = ctx.sessionManager.getSessionId();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session)) throw Error('Tasks needs a Pi session ID.');
    const publisher = owners.find(owner => owner.copyFolder === folder)!;
    const base = combine ? join(dirname(publisher.stateFolder), 'combined') : publisher.stateFolder;
    const { table, sourceOf } = mergeServerTables(owners.map(o => ({ owner: o.name, table: o.table })));
    const byName = new Map(owners.map(o => [o.name, o]));
    const sources = Object.fromEntries(Object.keys(table.servers).map(label => {
        const source = sourceOf(label)!;
        return [label, JSON.stringify([byName.get(source.owner)!.id, source.name])];
    }));
    for (const cfg of Object.values(table.servers)) {
        if (isHttp(cfg)) {
            const url = new URL(cfg.url);
            secrets.add(...Object.values(cfg.headers ?? {}), url.username, url.password, ...url.searchParams.values());
        } else secrets.add(...Object.values(cfg.env ?? {}));
    }
    const stopped = new AbortController();
    const channel = prefix.slice(0, -1);
    const toolNames = Object.fromEntries(Object.keys(DEFAULT_TOOL_NAMES).map(name => [name, prefix + name]));
    const pending = new Map<string, (result: WakeResult) => void>();
    const route = (label: string) => {
        const source = sourceOf(label);
        if (source && table.servers[label]) return {name:source.name, owner:byName.get(source.owner)!.id, config:table.servers[label]!};
    };
    const app = new TaskApp({
        resultHandlers: resultHandlers(pi, ctx, route),
        onProgress: progress(pi, route),
        host: 'Pi', base, table, requireOwner: true,
        identity: { displayName: publisher.name + '-tasks', toolNames, storeBase: base },
        clientInfo: { name: channel, version: marker.version },
        holdsSecret: value => secrets.holds(value),
        serverAllowed(label, cfg) {
            if (stopped.signal.aborted || !piConfig.piRunsMcp(pi.getCommands())) return false;
            const source = sourceOf(label)!;
            const owner = byName.get(source.owner)!;
            const config = owner.declared.get(source.name)!;
            if (!pi.getMcpServers().some(row => row.name === source.name && isDeepStrictEqual(row.config, config) &&
                packageOf(row.extensionPath)?.root === owner.root)) return false;
            // Recheck shadowing and transport values after the approval dialog as well as before connecting.
            const entry = piConfig.readPiEntries({
                cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered: [{ name: source.name, config }],
            }).entries.get(source.name);
            return entry?.source === 'extension' && isDeepStrictEqual(cfg, piConfig.parseEntry(source.name, entry.config, {
                cwd: ctx.cwd, env: process.env, runCommand: () => undefined,
            }));
        },
        async wake(thread, content) {
            if (thread !== session || stopped.signal.aborted) return { ok: false, why: 'this Pi session is closed' };
            return new Promise(resolve => {
                const finish = (result: WakeResult) => { clearInterval(timer); pending.delete(content); resolve(result); };
                // Pi holds the message until its current run ends, however long that takes.
                const timer = setInterval(() => {
                    if (ctx.isIdle()) finish({ ok: false, why: 'Pi did not acknowledge the wake' });
                }, 30_000).unref();
                pending.set(content, finish);
                try { pi.sendMessage({ customType: channel, content, display: true }, { triggerTurn: true, deliverAs: 'followUp' }); }
                catch { finish({ ok: false, why: 'Pi refused the wake' }); }
            });
        },
    });
    let release: (() => void) | undefined;
    const visibleSessions = (globalThis as WakeHost)[userInput] ??= new WeakSet();
    function resume() {
        if (stopped.signal.aborted || release) return;
        release = claimStore(base, session, sources);
        if (release) {
            const visible = visibleSessions.has(ctx);
            try { app.noteTurn(session, { visible, userStarted: visible }); }
            catch (error) { release(); release = undefined; throw error; }
        }
    }
    resume();
    const timer = setInterval(() => {
        if (release) app.recheck();
        else {
            try { resume(); } catch { /* A tool call can report the store error and retry. */ }
        }
    }, 5000).unref();
    const offInput = pi.on('input', (event, context) => {
        if (event.source !== 'extension' && context.hasUI) {
            visibleSessions.add(ctx);
            if (release) app.noteTurn(session, { visible: true, userStarted: true });
        }
    });
    const offMessage = pi.on('message_end', ({ message }) => {
        if (message.role === 'custom' && message.customType === channel && typeof message.content === 'string') {
            pending.get(message.content)?.({ ok: true });
        }
    });
    const tools: ToolDefinition[] = app.tools().map(spec => {
        const local = spec.name.slice(prefix.length);
        return {
            name: local, label: spec.title ?? local, description: spec.description, parameters: spec.inputSchema as never,
            ...(local === 'list_task_servers' || local === 'get_task_result' || local === 'start_task' ? { reachesTools: () => 'all' as const } : {}),
            ...(local === 'start_task' || local === 'provide_task_input' || local === 'get_task_result' ? { executionMode: 'sequential' as const } : {}),
            async execute(_id, args, signal, _update, context) {
                if (context.sessionManager.getSessionId() !== session || !piConfig.piRunsMcp(pi.getCommands())) {
                    return asPiResult({ text: 'Tasks is unavailable in this Pi session.', isError: true });
                }
                resume();
                if (!release) return asPiResult({ text: 'Another window is handling tasks for this session.', isError: true });
                const lifetime = signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal;
                const targets = new Redactor();
                const answer = await app.call(spec.name, (args ?? {}) as Record<string, unknown>, {
                    onResult: present(pi, context, lifetime, route, targets),
                    ask: askPi(context, lifetime), signal: lifetime, meta: {}, revision: '2026-07-28',
                    toolAllowed(label, tool) {
                        const server = sourceOf(label)!.name;
                        const normalize = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');
                        const name = 'mcp__' + normalize(server) + '__' + normalize(tool);
                        return pi.getAllTools().some(t => t.name === name && t.sourceInfo.path === 'builtin:mcp' &&
                            t.namespace?.aliases?.includes(server) && t.exposure !== 'hidden') && context.tools.some(t => t.name === name);
                    },
                }, session);
                if (!lifetime.aborted) answer.delivered?.();
                return asPiResult(answer, targets);
            },
        };
    });
    return { tools, async stop() {
        stopped.abort();
        clearInterval(timer);
        offInput();
        offMessage();
        for (const finish of pending.values()) finish({ ok: false, why: 'this Pi session is closed' });
        try { await app.stop(); } finally { release?.(); }
    } };
}

export function registerTasks(pi: ExtensionAPI, entry: string) {
    const folder = dirname(realpathSync(entry));
    const { combine } = bundleSettings(family, folder);
    registerPiBundle<ExtensionContext, ToolDefinition>(pi, entry, {
        family, piConfig, toolNames: TOOLS.map(tool => tool.name),
        explain: () => 'Pi will ask before starting a task on a server from this plugin.',
        serve: (owners, ctx, prefix) => serve(pi, owners, ctx, prefix, folder, combine),
    });
}

export default function bundled(pi: ExtensionAPI) {
    registerTasks(pi, fileURLToPath(import.meta.url));
}

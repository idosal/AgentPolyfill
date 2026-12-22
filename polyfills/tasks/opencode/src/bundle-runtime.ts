import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Context, RuntimeScope, ToolCallContext } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ownerKey, ownerLabel } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { TaskApp, TOOLS } from '../../core/src/app.ts';
import { TaskStore } from '../../core/src/store.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { claimStore } from '../../pi/src/bundle-store.ts';
import { catalog, type Member } from './bundle-catalog.ts';
import pkg from '../package.json' with { type: 'json' };

const SESSION = /^ses_[A-Za-z0-9]{10,80}$/;
type Snapshot = Awaited<ReturnType<typeof catalog>>;

export async function startTasks(ctx: Context, leader: RuntimeScope, combine: boolean, members: Map<string, Member>) {
    const location = ownerKey(JSON.stringify([ctx.location.directory, ctx.location.workspaceID ?? '', ctx.location.project.id]));
    const base = join(combine ? join(dirname(dirname(leader.base)), 'combined') : leader.base, location);
    const toolNames = Object.fromEntries(TOOLS.map(t => [t.name, leader.namespace + '_' + t.name]));
    const identity = { displayName: 'Tasks in ' + ownerLabel(leader.owner), storeBase: base, toolNames };
    const claims = new Map<string, () => void>();
    const waiting = new Set<string>();
    let stopped = false;
    let app: TaskApp | undefined;
    let current: Snapshot | undefined;
    let busy: Promise<void> | undefined;
    let lifetime = new AbortController();
    const visible = new Set<string>();
    const active = () => !stopped && leader.active();
    async function close() {
        lifetime.abort();
        const previous = app;
        app = undefined;
        current = undefined;
        try { await previous?.stop(); } finally {
            for (const release of claims.values()) release();
            claims.clear();
            waiting.clear();
        }
    }

    function openSession(session: string) {
        if (!app || !current || !SESSION.test(session)) return false;
        if (!claims.has(session)) {
            const release = claimStore(base, session, current.sources);
            if (!release) { waiting.add(session); return false; }
            waiting.delete(session);
            claims.set(session, release);
        }
        app.noteTurn(session, { visible: visible.has(session), userStarted: visible.has(session) });
        return true;
    }

    // The Tasks core discovers once per app. Replace it when the elected inventory changes,
    // and reconcile the saved handles with their declaring owners before a new poller opens them.
    async function update() {
        if (!active()) { await close(); return; }
        let next: Snapshot;
        try { next = await catalog(members); }
        catch (error) { await close(); throw error; }
        if (!active()) { await close(); return; }
        if (app && isDeepStrictEqual(next.table, current?.table) && isDeepStrictEqual(next.sources, current?.sources)) {
            current = next;
            for (const session of waiting) openSession(session);
            app.recheck();
            return;
        }
        await close();
        if (!active()) return;
        current = next;
        lifetime = new AbortController();
        app = new TaskApp({
            host: 'OpenCode', base, table: next.table, identity, requireOwner: true, sessionId: SESSION,
            clientInfo: { name: leader.namespace, version: pkg.version },
            holdsSecret: value => secrets.holds(value),
            serverAllowed: (name, config) => active() && !!current?.allowed(name) && isDeepStrictEqual(current.table.servers[name], config),
            async wake(sessionID, text) {
                if (!active() || !current || !Object.keys(current.sources).every(current.allowed)) return { ok: false, why: 'the participating plugins changed' };
                try {
                    await ctx.session.synthetic({ sessionID, text, description: 'MCP Tasks', metadata: { source: leader.namespace }, delivery: 'queue', resume: true });
                    return { ok: true, resumed: true };
                } catch { return { ok: false, why: 'OpenCode did not admit the task notification' }; }
            }
        });
        const threads = join(base, 'threads');
        if (existsSync(threads)) {
            for (const session of readdirSync(threads)) {
                if (SESSION.test(session) && TaskStore.exists(base, session)) openSession(session);
            }
        }
    }

    const refresh = () => busy ??= update().finally(() => { busy = undefined; });
    const hook = await ctx.session.hook('prompt', async ({ sessionID }) => {
        if (SESSION.test(sessionID) && TaskStore.exists(base, sessionID) && active()) {
            visible.add(sessionID);
            await refresh();
            openSession(sessionID);
        }
    });
    const timer = setInterval(() => {
        if (app || existsSync(join(base, 'threads'))) void refresh().catch(() => {});
    }, 5000).unref();

    return {
        async execute(name: string, input: unknown, call: ToolCallContext) {
            const { sessionID } = call;
            if (!SESSION.test(sessionID)) return 'Tasks needs the OpenCode session for this call.';
            await refresh();
            const runtime = app;
            if (!runtime || !active()) return 'This copy is inactive.';
            visible.add(sessionID);
            if (!openSession(sessionID)) return 'Another window is handling tasks for this session.';
            const signal = AbortSignal.any([call.signal, lifetime.signal]);
            const args = (input ?? {}) as Record<string, unknown>;
            const answer = await runtime.call(toolNames[name]!, args, {
                signal, meta: {}, revision: '2026-07-28',
                async ask(message, schema, kind, original) {
                    // A server can also ask for input before start_task has a task to look up.
                    const server = name === 'start_task' ? args.server : runtime.session(sessionID).store.get(String(args.task))?.server;
                    const source = current?.sourceOf(String(server));
                    const member = source && members.get(source.owner);
                    if (!member?.scope.active() || signal.aborted) return { action: 'cancel' };
                    const ask = member.ui.ask(sessionID, signal);
                    const reply = await ask('Declaring plugin: ' + ownerLabel(member.scope.id) + '\n\n' + message, schema, kind, original);
                    await refresh();
                    return reply;
                }
            }, sessionID);
            if (signal.aborted || !active() || !current || !Object.keys(current.sources).every(current.allowed)) return 'This copy is inactive.';
            answer.delivered?.();
            const content = (answer.content ?? []).map(block => {
                if (block.type === 'text') return String(block.text ?? '');
                if (block.type === 'resource_link' || (block.type === 'resource' && typeof (block.resource as { text?: unknown })?.text === 'string')) return JSON.stringify(block);
                return 'A result block could not be represented by this OpenCode adapter.';
            });
            return secrets.scrub([answer.text, ...content].join('\n'));
        },
        async stop() {
            stopped = true;
            clearInterval(timer);
            lifetime.abort();
            try { await busy; } finally {
                try { await close(); } finally { await hook.dispose(); }
            }
        }
    };
}

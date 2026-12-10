#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { isHttp } from '../../core/src/upstream.ts';
import { App, declaresTasks } from './app.ts';
import { kit, membersTable } from './bundle-inventory.ts';
import { serveBundle, type Service } from './bundle-server.ts';
import { codexHome } from './codex-config.ts';
import { threadOf } from './meta.ts';
import { fallbackGroup, prepareGroup, storeBase } from './bundle-store.ts';
import { VERSION } from './version.ts';
import { codexNotFound, findCodex, queueMessage } from './waker.ts';

const entry = realpathSync(fileURLToPath(import.meta.url));
const home = codexHome();
const env = process.env;
const args = process.argv.slice(2);
const inactive = (text = 'This Tasks copy is inactive.'): Service => ({
    name: 'bundled-tasks', instructions: text, tools: [], call: async () => ({ text, isError: true }), async close() {}
});

function install(client: unknown): Service {
    if (client !== 'codex-mcp-client' || !(args.includes('--bundled') || kit.requiresBundle(entry) || kit.requiresBundle(process.argv[1]!))) return inactive();
    const plan = kit.bundlePlan(entry, home, env);
    if (!plan?.members.length) return inactive();
    const { owner } = plan;
    const members = plan.follower ? [owner] : plan.members;
    const ids = members.map(m => m.id);
    const name = owner.name + '-tasks';
    const namespace = 'mcp__' + name.replaceAll('-', '_') + '.';
    const toolNames = Object.fromEntries(Object.keys(DEFAULT_TOOL_NAMES).map(local => [local, namespace + local]));
    const combine = kit.bundleSettings(entry).combine;
    const identity = { displayName: name, toolNames };
    const bin = findCodex(env);
    const options = {
        base: home, identity, clientInfo: { name, version: VERSION }, requireOwner: true,
        connectTimeoutMs: Number(env.MCP_TASKS_CONNECT_TIMEOUT_MS ?? 10_000),
        minPollMs: Number(env.MCP_TASKS_MIN_POLL_MS ?? 1000),
        wakeGapMs: Number(env.MCP_TASKS_WAKE_GAP_S ?? 60) * 1000,
        wakesPerHour: Number(env.MCP_TASKS_WAKES_PER_HOUR ?? 30), holdsSecret: (v: unknown) => secrets.holds(v),
        wake: async (thread: string, text: string) => bin ? queueMessage(bin, thread, text, env) : { ok: false as const, why: codexNotFound() }
    };
    const catalog = new App({ ...options, table: { servers: {}, skipped: {} } });
    const specs = catalog.tools().map(tool => ({ ...tool, name: tool.name.slice(namespace.length) }));
    const gate = plan.pending && kit.pendingChoice(kit.choiceFile(home, owner.id), owner.name, entry,
        "Codex can then follow tasks on this plugin's servers and ask before starting each one.");
    const notices = new Map(members.flatMap(m => m.defaultEntry ? [[m.id, kit.onNotice(m.name, m.defaultEntry)] as const] : []));
    const claims = new kit.ServiceClaims(home, owner.id);
    const sessions = new Map<string, { held: Set<string>; app: Promise<App> }>();
    let closed = false;
    const wait = Boolean(plan.follower || plan.wait);
    async function open(thread: string, held: Set<string>) {
        const allowed = members.filter(m => held.has(m.id));
        await plan!.loadRows?.();
        const { table, sourceOf } = membersTable(home, env, plan!, allowed);
        const memberIds = new Map(allowed.map(m => [m.name, m.id]));
        const sources = Object.fromEntries(Object.keys(table.servers).map(label => {
            const source = sourceOf(label)!;
            return [label, { owner: memberIds.get(source.owner)!, name: source.name }];
        }));
        let base: string;
        if (combine) {
            const primary = await claims.acquire(thread, ['store/combined'], false);
            const group = primary.size ? 'combined' : fallbackGroup([...held]);
            base = await prepareGroup(home, thread, group, [...held], sources);
        } else base = storeBase(home, owner.id, thread);
        for (const cfg of Object.values(table.servers)) {
            secrets.add(...Object.values(isHttp(cfg) ? cfg.headers ?? {} : cfg.env ?? {}));
        }
        return new App({ ...options, identity: { ...identity, storeBase: base }, table });
    }

    return {
        name, instructions: catalog.instructions() + ' Call ' + toolNames.list_tasks + ' when resuming this session to resume polling.',
        tools: plan.follower ? [] : specs,
        async call(local, args, ctx, ask) {
            if (closed || !Object.hasOwn(toolNames, local)) return { text: 'Unknown Tasks tool.', isError: true };
            const thread = threadOf(ctx.meta);
            if (!thread) return { text: 'Tasks needs the Codex thread ID on this call.', isError: true };
            const held = sessions.get(thread)?.held ?? await claims.acquire(thread, ids, wait);
            if (!held.size) return claims.elsewhere(thread, owner.id);
            const messages: string[] = [];
            if (gate) {
                const reason = await gate(ctx.meta, ask, msg => messages.push(msg));
                if (reason) return { text: reason, isError: true };
            }
            if (closed || ctx.signal?.aborted) return { text: 'The Tasks call was cancelled.', isError: true };
            let session = sessions.get(thread);
            if (!session) {
                session = { held, app: open(thread, held).catch(error => { sessions.delete(thread); throw error; }) };
                sessions.set(thread, session);
            }
            const runtime = await session.app;
            if (closed || ctx.signal?.aborted) return { text: 'The Tasks call was cancelled.', isError: true };
            for (const id of session.held) {
                const msg = notices.get(id);
                if (msg) { messages.push(msg); notices.delete(id); }
            }
            const result = await runtime.call(toolNames[local]!, args, ctx, thread);
            return messages.length ? { ...result, content: [...(result.content ?? []), { type: 'text', text: messages.join('\n') }] } : result;
        },
        async close() {
            closed = true;
            await Promise.allSettled([...sessions.values()].map(async session => (await session.app).stop()));
        }
    };
}

try {
    if (args[0] === '--choice' || args[0] === '--reset-choice') await kit.accountElection(entry, home, env);
    const message = kit.handleChoiceCommand(entry, home, env, args);
    if (message !== undefined) console.log(message);
    else {
        await kit.sweepClaims(home);
        await serveBundle(install, declaresTasks, kit.bundleStreams(entry, home, env, VERSION));
    }
} catch (error) {
    console.error(error instanceof Error ? error.message : 'Tasks could not start.');
    process.exitCode = 1;
}

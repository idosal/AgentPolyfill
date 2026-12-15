#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TOOLS as fileTools, declaresDownloads, declaresNativeFiles, instructionsFor } from '../../../files/core/src/catalog.ts';
import { kit as filesKit } from '../../../files/codex/src/bundle-inventory.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { fingerprintOf } from '../../core/src/connection.ts';
import { isHttp, toolAllowed } from '../../core/src/upstream.ts';
import { App, declaresTasks } from './app.ts';
import { kit, membersTable } from './bundle-inventory.ts';
import { serveBundle, type PairedFiles, type Service } from './bundle-server.ts';
import { codexHome } from './codex-config.ts';
import { threadOf } from './meta.ts';
import { fallbackGroup, hasPendingTasks, prepareGroup, storeBase } from './bundle-store.ts';
import { VERSION } from './version.ts';
import { codexNotFound, findCodex, queueMessage } from './waker.ts';

const entry = realpathSync(fileURLToPath(import.meta.url));
const home = codexHome();
const env = process.env;
const args = process.argv.slice(2);
const inactive = (text = 'This Tasks copy is inactive.'): Service => ({
    name: 'bundled-tasks', instructions: text, tools: [], call: async () => ({ text, isError: true }), async close() {}
});

function install(client: unknown, startup?: Parameters<typeof kit.accountElection>[3]): Service {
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
    const notified = new Set<string>();
    const claims = new kit.ServiceClaims(home, owner.id);
    const sessions = new Map<string, { held: Set<string>; app: Promise<App> }>();
    let closed = false;
    const wait = Boolean(plan.follower || plan.wait);
    async function open(thread: string, held: Set<string>) {
        const allowed = members.filter(m => held.has(m.id));
        const { rows, named, verify } = await plan!.sessionRows!(thread, startup);
        const { table, sourceOf } = membersTable(home, env, { ...plan!, rows }, allowed, named);
        const memberIds = new Map(allowed.map(m => [m.name, m.id]));
        const sources = Object.fromEntries(Object.keys(table.servers).map(label => {
            const source = sourceOf(label)!;
            const cfg = table.servers[label]!;
            // Re-evaluate parked records on policy/endpoint changes without
            // recording commands, credentials or host configuration in the index.
            const policy = createHash('sha256').update(JSON.stringify([
                fingerprintOf(cfg), cfg.enabledTools, cfg.disabledTools
            ])).digest('hex');
            return [label, { owner: memberIds.get(source.owner)!, name: source.name, policy }];
        }));
        let base: string;
        if (combine) {
            // A paired publisher is always its own group. Keep its handles
            // routable when switching between paired and separate launchers.
            const primary = paired ? undefined : await claims.acquire(thread, ['store/combined'], false);
            const group = primary?.size ? 'combined' : fallbackGroup([...held]);
            base = await prepareGroup(home, thread, group, [...held], sources, (label, task) => {
                const cfg = table.servers[label];
                return !!cfg && task.fingerprint === fingerprintOf(cfg) && toolAllowed(cfg, task.tool);
            });
        } else base = storeBase(home, owner.id, thread);
        for (const cfg of Object.values(table.servers)) {
            secrets.add(...Object.values(isHttp(cfg) ? cfg.headers ?? {} : cfg.env ?? {}));
        }
        const verifyServer = verify && ((label: string) => verify(sources[label]!.name));
        return new App({ ...options, identity: { ...identity, storeBase: base }, table, verifyServer });
    }

    function sessionFor(thread: string, held: Set<string>) {
        let session = sessions.get(thread);
        if (!session) {
            session = { held, app: open(thread, held).catch(error => { sessions.delete(thread); throw error; }) };
            sessions.set(thread, session);
        }
        return session;
    }

    return {
        async sessionStart(meta) {
            const thread = threadOf(meta);
            if (closed || !thread || gate || sessions.has(thread) || !hasPendingTasks(home, thread, ids, combine)) return;
            const held = await claims.acquire(thread, ids, wait);
            if (!held.size || closed) return;
            const app = await sessionFor(thread, held).app;
            // A hook carries no evidence that its client displays automatic turns.
            if (!closed) app.session(thread);
        },
        name, instructions: plan.follower ? '' : catalog.instructions() + ' Call ' + toolNames.list_tasks + ' when resuming this session to resume polling.',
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
            const session = sessionFor(thread, held);
            const runtime = await session.app;
            if (closed || ctx.signal?.aborted) return { text: 'The Tasks call was cancelled.', isError: true };
            const notice = kit.noticesFor(members.filter(m => session.held.has(m.id)), notified);
            if (notice) messages.push(notice);
            const result = await runtime.call(toolNames[local]!, args, ctx, thread);
            return messages.length ? { ...result, content: [...(result.content ?? []), { type: 'text', text: messages.join('\n') }] } : result;
        },
        async close() {
            closed = true;
            await Promise.allSettled([...sessions.values()].map(async session => (await session.app).stop()));
        }
    };
}

const paired = env.AGENTPOLYFILL_PAIR === 'tasks-files';

// Load only the sibling installed by this publisher. The digest catches a stale
// or replaced Files copy. The two families still verify their own installations.
async function servePair() {
    const file = join(dirname(entry), '..', 'files', 'helper.js');
    function verifyFile() {
        if (args[0] !== '--bundled' || realpathSync(file) !== file ||
            createHash('sha256').update(readFileSync(file)).digest('hex') !== env.AGENTPOLYFILL_FILES_SHA256) {
            throw Error('The paired Files helper changed. Refresh the publisher plugin.');
        }
    }
    verifyFile();
    const startup = { env, replies: new Map() };
    await Promise.all([filesKit.accountElection(file, home, env, startup), kit.accountElection(entry, home, env, startup)]);
    let nativeFiles = false, downloads = false, closed = false;
    let runtime: PairedFiles | undefined, opening: Promise<PairedFiles> | undefined;
    // Election and tool metadata are cheap. Load the separate SDK, upload and
    // download code once, only for a Files call, and check the publisher again.
    async function openFiles() {
        verifyFile();
        const { pairedFiles } = await import(pathToFileURL(file).href) as {
            pairedFiles(context: typeof startup): Promise<PairedFiles>
        };
        const service = await pairedFiles(startup);
        if (closed || nativeFiles) {
            await service.close();
            throw Error('Files is inactive.');
        }
        service.onInitialize('codex-mcp-client');
        if (downloads) service.onDeclared({ extensions: { 'io.modelcontextprotocol/files': { download: {} } } }, 'initialize');
        return runtime = service;
    }
    let nativeTasks = false;
    let tasks: Service | undefined;
    function start(client: unknown): Service {
        const plan = client === 'codex-mcp-client' && !nativeFiles ? filesKit.bundlePlan(file, home, env) : undefined;
        const offered = () => !closed && !nativeFiles && plan?.members.length && !plan.follower ? fileTools : [];
        const task = tasks = install(nativeTasks ? undefined : client, startup);
        const catalog = () => [...(nativeTasks ? [] : task.tools), ...offered()];
        if (new Set(catalog().map(t => t.name)).size !== catalog().length) throw Error('Conflicting paired tools');
        return {
            name: task.tools.length ? task.name : (plan?.owner.name ?? 'bundled') + '-tasks',
            instructions: [task.tools.length && task.instructions,
                offered().length && instructionsFor('Codex', { displayName: 'the Files copy in ' + plan!.owner.name })].filter(Boolean).join('\n'),
            get tools() { return catalog(); },
            async sessionStart(meta) { if (!nativeTasks) await task.sessionStart?.(meta); },
            async call(name, args, ctx, ask) {
                if (offered().some(tool => tool.name === name)) {
                    const files = await (opening ??= openFiles());
                    if (closed || nativeFiles || ctx.signal?.aborted || !files.tools().some(tool => tool.name === name)) {
                        return { text: 'Files is inactive for this call.', isError: true };
                    }
                    return files.call(name, args, { ...ctx, ask: (message, ...rest) =>
                        ctx.ask(files.literalBlock(message), ...rest) }, ask);
                }
                if (!nativeTasks && task.tools.some(tool => tool.name === name)) return task.call(name, args, ctx, ask);
                return { text: 'This tool is unavailable.', isError: true };
            },
            async close() {
                closed = true;
                await Promise.allSettled([task.close(), opening?.then(files => files.close())]);
            }
        };
    }
    await serveBundle(start, (caps, where) => {
        downloads ||= declaresDownloads(caps);
        nativeFiles ||= declaresNativeFiles(caps);
        runtime?.onDeclared(caps, where);
        if (!nativeTasks && declaresTasks(caps)) {
            nativeTasks = true;
            void tasks?.close().catch(() => {});
        }
        return false; // Each family withdraws independently.
    }, undefined, text => runtime?.scrub(text) ?? text);
}

try {
    if (args[0] === '--choice' || args[0] === '--reset-choice') await kit.accountElection(entry, home, env);
    const message = kit.handleChoiceCommand(entry, home, env, args);
    if (message !== undefined) console.log(message);
    else {
        await kit.sweepClaims(home);
        if (paired) await servePair();
        else await serveBundle(install, declaresTasks, kit.bundleStreams(entry, home, env, VERSION));
    }
} catch (error) {
    console.error(error instanceof Error ? error.message : 'Tasks could not start.');
    process.exitCode = 1;
}

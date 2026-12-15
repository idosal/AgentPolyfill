#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BundleMember, BundlePlan } from '../../../events/codex/src/bundle-kit/index.ts';
import { threadOf } from '../../../events/codex/src/meta.ts';
import type { PairedFiles } from '../../../tasks/codex/src/bundle-server.ts';
import { codexHome } from '../../../tasks/codex/src/codex-config.ts';
import { helperEnvironment } from '../../../tasks/core/src/headers-helper.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ToolAnswer } from '../../../tasks/core/src/host.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, TOOLS, declaresDownloads, declaresNativeFiles, instructionsFor, mergeServerTables, type CallContext, type TargetMemory } from '../../core/src/app.ts';
import { literalBlock } from '../../core/src/markup.ts';
import { DEFAULT_TOOL_NAMES as names } from '../../core/src/identity.ts';
import { keepSecret, settings } from '../../core/src/settings.ts';
import { kit, memberEnvironment, memberInventory, memberTable } from './bundle-inventory.ts';
import { serveBundle, type BundleServer } from './bundle-transport.ts';
import { VERSION } from './version.ts';

const entry = realpathSync(fileURLToPath(import.meta.url));
const env = process.env;
const home = codexHome(env);
const refused = (text: string) => ({ text, isError: true });

function group(plan: BundlePlan, members: BundleMember[], memory: TargetMemory, inventory: Awaited<ReturnType<typeof memberInventory>>) {
    const inputs = members.map(member => {
        const scoped = memberEnvironment(env, plan.owner, member);
        return { member, scoped, owner: member.name, table: memberTable(env, scoped, member, inventory) };
    });
    const { table, sourceOf } = mergeServerTables(inputs);
    // Keep the merged names in the approval form while storing each transfer under its declaring plugin.
    const apps = new Map<string, FilesApp>();
    for (const { member, scoped } of inputs) {
        const owned = (entries: object) => Object.fromEntries(Object.entries(entries).filter(([name]) => sourceOf(name)?.owner === member.name));
        const own: ServerTable = { servers: owned(table.servers), skipped: owned(table.skipped) };
        const identity = { displayName: 'the Files copy in ' + member.name, logBaseName: member.name + '-files',
            stateBase: dirname(kit.choiceFile(home, member.id)) };
        const given = settings({ ...scoped, MCP_FILES_DIR: undefined }, identity);
        keepSecret(own, given.downloads);
        apps.set(member.name, new FilesApp({ ...given, table: own, host: 'Codex', memory,
            childEnv: helperEnvironment(scoped), clientInfo: { name: identity.logBaseName, version: VERSION },
            verifyServer: inventory.verify && (label => inventory.verify!(sourceOf(label)!.name)),
            ownCheck: server => `Codex's own approval for ${server}'s tools doesn't apply to it: this question takes its place.`,
            scrub: text => secrets.scrub(text) }));
    }
    const call = async (name: string, args: Record<string, unknown>, ctx: CallContext): Promise<ToolAnswer> => {
        if (name === names.list && args.server === undefined) {
            const results = await Promise.all([...apps].map(async ([owner, app]) => {
                const answer = await app.call(name, args, ctx);
                return owner + '\n' + answer.text;
            }));
            return { text: results.join('\n\n') };
        }
        const source = typeof args.server === 'string' && sourceOf(args.server);
        if (!source) return refused('No participating plugin declares that server. Use ' + names.list + ' to see its name.');
        return apps.get(source.owner)!.call(name, args, ctx);
    };
    return { apps, call };
}

async function main() {
    const args = process.argv.slice(2);
    if (args[0] === '--choice' || args[0] === '--reset-choice') await kit.accountElection(entry, home, env);
    const message = kit.handleChoiceCommand(entry, home, env, args);
    if (message !== undefined) { process.stdout.write(message + '\n'); return; }
    const bundled = args[0] === '--bundled' || kit.requiresBundle(entry) || kit.requiresBundle(process.argv[1]!);
    await kit.sweepClaims(home).catch(() => {});
    const service = filesService(bundled);
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.once(signal, () => {
        process.stdin.destroy();
        void service.close().finally(() => process.exit(0));
    });
    await serveBundle({ ...service, get name() { return service.name; }, ...kit.bundleStreams(entry, home, env, VERSION) });
    await service.close();
}

type Service = Omit<BundleServer, 'input' | 'output'> & { close(): Promise<void> };

export async function pairedFiles(startup: Parameters<typeof kit.accountElection>[3]): Promise<PairedFiles> {
    await Promise.all([kit.accountElection(entry, home, env, startup), kit.sweepClaims(home).catch(() => {})]);
    const service = filesService(true, startup);
    return { ...service, get name() { return service.name; }, literalBlock };
}

function filesService(bundled: boolean, startup?: Parameters<typeof kit.accountElection>[3]): Service {
    let nativeDownloads = false;
    let initialized = false, native = false, closed = false;
    let plan: BundlePlan | undefined;
    const loading = new Map<string, ReturnType<typeof memberInventory>>();
    let claims: InstanceType<typeof kit.ServiceClaims> | undefined;
    let gate: ReturnType<typeof kit.pendingChoice> | undefined;
    const groups = new Map<string, ReturnType<typeof group>>();
    const memories = new Map<string, TargetMemory>();
    const notified = new Set<string>();
    const active = () => !!plan?.members.length && !!claims && !native && !closed;
    const stop = async () => {
        closed = true;
        await Promise.all([...groups.values()].flatMap(g => [...g.apps.values()].map(app => app.stop())));
    };
    return {
        close: stop,
        get name() { return plan ? plan.owner.name + '-files' : 'bundled-files'; },
        title: 'Files', version: VERSION,
        log: line => process.stderr.write(secrets.scrub(line) + '\n'), scrub: t => secrets.scrub(t),
        onInitialize(client) {
            if (initialized) return;
            initialized = true;
            if (!bundled || client !== 'codex-mcp-client' || native) return;
            plan = kit.bundlePlan(entry, home, env);
            if (!plan?.members.length) return;
            try { claims = new kit.ServiceClaims(home, plan.owner.id); }
            catch { return; }
            if (plan.pending) gate = kit.pendingChoice(kit.choiceFile(home, plan.owner.id), plan.owner.name, entry,
                'Codex can then ask you to call a tool on this plugin’s servers and save the files it returns.');
        },
        onDeclared(caps, where) {
            nativeDownloads ||= declaresDownloads(caps);
            if (!declaresNativeFiles(caps)) return;
            native = true;
            for (const g of groups.values()) for (const app of g.apps.values()) app.declared(caps, where);
        },
        instructions: () => active() && !plan!.follower ? instructionsFor('Codex', { displayName: 'the Files copy in ' + plan!.owner.name }) : '',
        tools: () => active() && !plan!.follower ? TOOLS : [],
        async call(name, args, ctx, askChoice) {
            if (!active() || !plan || !claims || !TOOLS.some(tool => tool.name === name)) return refused('Files is inactive for this call.');
            const thread = threadOf(ctx.meta);
            if (!thread) return refused('Files needs the Codex thread ID on this call.');
            const members = plan.follower ? [plan.owner] : plan.members;
            const held = await claims.acquire(thread, members.map(m => m.id), !!(plan.follower || plan.wait));
            if (!active() || ctx.signal?.aborted) return refused('The Files call was cancelled.');
            if (!held.size) return claims.elsewhere(thread, plan.owner.id);
            const notices: string[] = [];
            if (gate) {
                const why = await gate(ctx.meta, askChoice, text => notices.push(text));
                if (why) return refused(why);
            }
            if (!active() || ctx.signal?.aborted) return refused('The Files call was cancelled.');
            const permitted = members.filter(m => held.has(m.id));
            const key = JSON.stringify([thread, ...permitted.map(m => m.id)]);
            let serving = groups.get(key);
            if (!serving) {
                let pending = loading.get(key);
                if (!pending) {
                    pending = memberInventory(plan, thread, startup).finally(() => loading.delete(key));
                    loading.set(key, pending);
                }
                const inventory = await pending;
                if (!active() || ctx.signal?.aborted) return refused('The Files call was cancelled.');
                const memory = memories.get(thread) ?? { targets: [] };
                memories.set(thread, memory);
                serving = groups.get(key) ?? group(plan, permitted, memory, inventory);
                groups.set(key, serving);
            }
            const notice = kit.noticesFor(permitted, notified);
            if (notice) notices.push(notice);
            const result = await serving.call(name, args, {...ctx, nativeDownloads});
            return notices.length ? { ...result, content: [...(result.content ?? []), { type: 'text', text: notices.join('\n') }] } : result;
        }
    };
}
if (process.argv[1] && realpathSync(process.argv[1]) === entry) main().catch(error => { process.stderr.write(secrets.scrub(String(error.message)) + '\n'); process.exitCode = 1; });

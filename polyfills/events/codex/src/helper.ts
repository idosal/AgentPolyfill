#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { bundleResults } from './bundle-results.ts';
import { choiceFile, onNotice } from './bundle-choice.ts';
import { eventsBundle } from './events-family.ts';
import { codexHome, readCodexServers } from './codex-config.ts';
import { serve, type ServerOptions } from './mcp-server.ts';
import { threadOf } from './meta.ts';
import { bundlePlan, requiresBundle } from './plugin-inventory.ts';
import { ServiceClaims, sweepClaims } from './service-claims.ts';
import { VERSION } from './version.ts';
import { loginTool } from './publisher-form.ts';
import { wordsFor } from './words.ts';

if (!isMainThread) {
    const { runOwner } = await import('./combined.ts');
    await runOwner();
} else {
    try { await main(); }
    catch (error) {
        console.error((error as Error).message);
        process.exitCode = 1;
    }
}

async function main() {
    const entry = realpathSync(fileURLToPath(import.meta.url));
    const home = codexHome();
    const args = process.argv.slice(2);
    const [mode] = args;
    if (mode?.startsWith('--choice') || mode === '--reset-choice') await eventsBundle.accountElection(entry, home, process.env);
    const message = eventsBundle.handleChoiceCommand(entry, home, process.env, args);
    if (message !== undefined) {
        console.log(message);
        return;
    }
    const bundledEntry = requiresBundle(entry);
    if (mode === undefined && bundledEntry) {
        const usage = eventsBundle.usage(entry, bundledEntry);
        if (process.stdin.isTTY) throw Error(usage);
        // Older launchers send MCP over stdin without a flag. An empty invocation has neither.
        process.stdin.once('end', () => {
            if (!process.stdin.readableDidRead) {
                console.error(usage);
                process.exitCode = 1;
            }
        });
    }
    const idle: ServerOptions = {
        name: 'mcp-events', title: 'Events', version: VERSION, instructions: '',
        tools: () => [], call: async () => ({ text: 'Events is inactive.', isError: true }), onClose() {}
    };
    const streams = (bundledEntry || mode === '--bundled') ? eventsBundle.bundleStreams(entry, home, process.env, VERSION) : undefined;
    const connection = serve({ ...idle, initialize: client => client === 'codex-mcp-client' ? forCodex() : idle }, streams?.input, streams?.output);
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.once(signal, () => {
        connection.close();
        process.stdin.destroy();
    });

    async function forCodex(): Promise<ServerOptions> {
        await sweepClaims(home).catch(() => {});
        const launcher = process.argv[1]!;
        const bundled = mode === '--bundled' || bundledEntry || (launcher !== entry && requiresBundle(launcher));
        if (!bundled) {
            const { runtime } = await import('./runtime.ts');
            return runtime();
        }
        return bundleOptions(entry, home);
    }
}

async function bundleOptions(entry: string, home: string): Promise<ServerOptions> {
    const plan = bundlePlan(entry, home, process.env);
    const owner = plan?.owner;
    const file = owner && choiceFile(home, owner.id);
    const inactive = (instructions = ''): ServerOptions => {
        // A declared SessionStart hook still calls its server when Events is off.
        const hooked = existsSync(join(process.cwd(), 'hooks', 'hooks.json'));
        return {
            name: owner?.name ? owner.name + '-events' : 'bundled-events', title: 'Events', version: VERSION, instructions,
            tools: () => [], call: async () => ({ text: 'Events is inactive.', isError: true }),
            ...(hooked && { sessionStart: async () => false }),
            endAfterList: !hooked, onClose: () => process.exit(0)
        };
    };
    if (!plan?.members.length || !owner || !file) return inactive();

    let claims: ServiceClaims;
    try { claims = new ServiceClaims(home, owner.id); }
    catch { return inactive('Events needs private writable claim storage in the Codex home.'); }
    const follower = !!plan.follower;
    const wait = follower || !!plan.wait;
    const members = follower ? [owner.id] : plan.members.map(p => p.id);
    const sessionStart: ServerOptions['sessionStart'] = async meta => {
        const thread = threadOf(meta);
        if (!thread) throw Error('Events needs the Codex thread ID from the hook.');
        return (await claims.acquire(thread, members, wait)).size > 0;
    };
    if (!follower && plan.members.length > 1) {
        const { combined } = await import('./combined.ts');
        return { ...combined(owner, plan.members, plan.loadRows!, claims), sessionStart };
    }

    const { name, instructions, tools: eventTools } = wordsFor(owner.name);
    const tools = Object.values(owner.servers).some(cfg => cfg && typeof cfg === 'object' && 'url' in cfg) ? [...eventTools, loginTool] : eventTools;
    const checkPermission = plan.pending && eventsBundle.pendingChoice(file, owner.name, entry,
        `${owner.name}'s servers can then notify Codex (for example when a job finishes), and Codex starts a turn in this session when they do.`);
    let active: ServerOptions | undefined;
    let closed = false;
    return {
        name, title: name, sessionStart, instructions: follower ? 'Fallback for ' + owner.name + '. Use ' +
            plan.members[0]!.name + '-events first. ' + instructions : instructions, version: VERSION, tools: () => tools,
        onClose() {
            closed = true;
            if (active) active.onClose();
            else process.exit(0);
        },
        async call(tool, args, meta, ask, setNotice) {
            if (!tools.some(t => t.name === tool)) return { text: 'Unknown Events tool.', isError: true };
            const thread = threadOf(meta);
            if (!thread) return { text: 'Events needs the Codex thread ID on this call.', isError: true };
            const held = await claims.acquire(thread, members, wait);
            if (!held.size) return claims.elsewhere(thread, owner.id);
            if (checkPermission && !active) {
                const reason = await checkPermission(meta, ask, setNotice);
                if (reason) return { text: reason, isError: true };
            }
            if (!active) {
                const { runtime } = await import('./runtime.ts');
                const rows = await plan.loadRows?.();
                if (closed) return { text: 'Events is closed.', isError: true };
                if (!active) {
                    if (owner.defaultEntry) setNotice?.(onNotice(owner.name, entry));
                    const table = rows && readCodexServers(process.env, undefined, { pluginScope: owner, inventoryRows: rows });
                    active = runtime(owner, undefined, table);
                }
            }
            return bundleResults(tool, [{ plugin: owner.name, ...await active.call(tool, args, meta, ask) }]);
        }
    };
}

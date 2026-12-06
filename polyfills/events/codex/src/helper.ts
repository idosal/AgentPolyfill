#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { bundleResults } from './bundle-results.ts';
import { choice, choiceCommand, choiceFile, onNotice, requestChoice, resetChoice, setChoice } from './bundle-choice.ts';
import { codexHome, readCodexServers } from './codex-config.ts';
import { serve, type ServerOptions } from './mcp-server.ts';
import { threadOf } from './meta.ts';
import { bundlePlan, requiresBundle } from './plugin-inventory.ts';
import { ServiceClaims, sweepClaims } from './service-claims.ts';
import { VERSION } from './version.ts';
import { wordsFor } from './words.ts';

if (!isMainThread) {
    const { runOwner } = await import('./combined.ts');
    await runOwner();
} else {
    try { main(); }
    catch (error) {
        console.error((error as Error).message);
        process.exitCode = 1;
    }
}

function main() {
    const entry = realpathSync(fileURLToPath(import.meta.url));
    const home = codexHome();
    const args = process.argv.slice(2);
    const [mode, value] = args;
    const bundledEntry = requiresBundle(entry);
    const setting = args.length === 1 && mode === '--reset-choice' ? 'reset' :
        args.length === 2 && mode === '--choice' && (value === 'on' || value === 'off' || value === 'reset') ? value : undefined;
    const usage = bundledEntry
        ? `Invalid Events arguments. Run ${choiceCommand(entry, 'off')}, or replace off with on or reset.`
        : 'Invalid arguments for the full Events helper. Run codex plugin list --json to find your plugin.';
    if (setting && bundledEntry) {
        const command = choiceCommand(entry, setting);
        if (process.env.MCP_EVENTS_OFF === '1') throw Error(`Events is disabled by MCP_EVENTS_OFF=1. Unset it, then run ${command}.`);
        const owner = bundlePlan(entry, home, process.env)?.owner;
        if (!owner) throw Error('Codex could not verify this copy. Check CODEX_HOME, then run codex plugin list --json to find the enabled plugin and check that the full Events plugin is off.');
        const file = choiceFile(home, owner.id);
        try {
            if (setting === 'reset') resetChoice(file);
            else setChoice(file, setting);
        } catch { throw Error(`Could not change the Events answer. Check folder permissions, then run ${command}.`); }
        if (setting === 'reset') console.log(`Cleared the Events answer for ${owner.name}. New Codex sessions use the plugin default.`);
        else {
            const other = setting === 'on' ? 'off' : 'on';
            console.log(`Events is ${setting} for ${owner.name} in new Codex sessions. To turn it ${other}, run ${choiceCommand(entry, other)}.`);
        }
        return;
    }
    if (args.length && !(args.length === 1 && mode === '--bundled')) throw Error(usage);
    if (mode === undefined && bundledEntry) {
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
    const connection = serve({ ...idle, initialize: client => client === 'codex-mcp-client' ? forCodex() : idle });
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
        return { ...combined(owner, plan.members, plan.rows!, claims), sessionStart };
    }

    const { name, instructions, tools } = wordsFor(owner.name);
    const turnOn = choiceCommand(entry, 'on');
    let permission: Promise<string> | undefined;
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
            if (plan.pending && !active) {
                const trigger = (meta['x-codex-turn-metadata'] as { turn_trigger?: unknown })?.turn_trigger;
                let answer: string = choice(file);
                if (answer === 'pending' && ask && (trigger === 'user' || trigger === 'composer')) {
                    let askedHere = false;
                    permission ??= requestChoice(file, () => {
                        askedHere = true;
                        return ask(`Turn on Events for ${owner.name}? ${owner.name}'s servers can then notify Codex (for example when a job finishes), and Codex starts a turn in this session when they do. To change your answer later, run ${turnOn} or ${choiceCommand(entry, 'off')}.`);
                    }).catch(() => 'pending');
                    answer = await permission;
                    if (answer === 'busy') permission = undefined;
                    if (askedHere && answer === 'on') setNotice?.(onNotice(owner.name, entry));
                }
                if (answer !== 'on') {
                    // This reply reaches the model, so it says whose decision turning it on is.
                    return { text: `Events is off for ${owner.name}. Turning it on is the person's choice. They can run ${turnOn}.`, isError: true };
                }
            }
            if (!active) {
                const { runtime } = await import('./runtime.ts');
                if (closed) return { text: 'Events is closed.', isError: true };
                if (!active) {
                    if (owner.defaultEntry) setNotice?.(onNotice(owner.name, entry));
                    const table = plan.rows && readCodexServers(process.env, undefined, { pluginScope: owner, inventoryRows: plan.rows });
                    active = runtime(owner, undefined, table);
                }
            }
            return bundleResults(tool, [{ plugin: owner.name, ...await active.call(tool, args, meta) }]);
        }
    };
}

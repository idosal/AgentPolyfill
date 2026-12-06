#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { bundleResults } from './bundle-results.ts';
import { choice, choiceFile, requestChoice, resetChoice } from './bundle-choice.ts';
import { codexHome, readCodexServers } from './codex-config.ts';
import { serve, type ServerOptions } from './mcp-server.ts';
import { threadOf } from './meta.ts';
import { bundlePlan } from './plugin-inventory.ts';
import { ServiceClaims, sweepClaims } from './service-claims.ts';
import { VERSION } from './version.ts';
import { wordsFor } from './words.ts';

if (!isMainThread) {
    const { runOwner } = await import('./combined.ts');
    await runOwner();
} else {
    await main();
}

function serveBundle(options: ServerOptions) {
    const connection = serve(options);
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.once(signal, () => {
        connection.close();
        process.stdin.destroy();
    });
}

async function main() {
    const mode = process.argv[2];
    const home = codexHome();
    const cleanup = mode === '--reset-choice' ? Promise.resolve() : sweepClaims(home).catch(() => {});
    if (!mode) {
        const { runtime } = await import('./runtime.ts');
        return serve(runtime());
    }
    const plan = bundlePlan(fileURLToPath(import.meta.url), home, process.env);
    const owner = plan?.owner;
    const file = owner && choiceFile(home, owner.id);
    if (mode === '--reset-choice') {
        if (!file) throw Error('Run the installed helper of an enabled owner with the full Events plugin disabled.');
        resetChoice(file);
        console.log('Choice cleared. Start a new Codex session to choose again.');
        return;
    }
    if (mode !== '--bundled') throw Error('Unknown Events helper option.');
    const inactive = (instructions = '') => {
        // A declared SessionStart hook still calls its server when Events is off.
        const hooked = existsSync(join(process.cwd(), 'hooks', 'hooks.json'));
        return serve({
            name: owner?.name ? owner.name + '-events' : 'bundled-events', title: 'Events', version: VERSION, instructions,
            tools: () => [], call: async () => ({ text: 'Events is inactive.', isError: true }),
            ...(hooked && { sessionStart: async () => false }),
            endAfterList: !hooked, onClose: () => { void cleanup.then(() => process.exit(0)); }
        });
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
        return serveBundle({ ...combined(owner, plan.members, plan.rows!, claims), sessionStart });
    }

    const { name, instructions, tools } = wordsFor(owner.name);
    let permission: Promise<string> | undefined;
    let active: ServerOptions | undefined;
    let closed = false;
    serveBundle({
        name, title: name, sessionStart, instructions: follower ? 'Fallback for ' + owner.name + '. Use ' +
            plan.members[0]!.name + '-events first. ' + instructions : instructions, version: VERSION, tools: () => tools,
        onClose() {
            closed = true;
            if (active) active.onClose();
            else process.exit(0);
        },
        async call(tool, args, meta, ask) {
            if (!tools.some(t => t.name === tool)) return { text: 'Unknown Events tool.', isError: true };
            const thread = threadOf(meta);
            if (!thread) return { text: 'Events needs the Codex thread ID on this call.', isError: true };
            const held = await claims.acquire(thread, members, wait);
            if (!held.size) return claims.elsewhere(thread, owner.id);
            if (plan.pending && !active) {
                const trigger = (meta['x-codex-turn-metadata'] as { turn_trigger?: unknown })?.turn_trigger;
                let answer: string = choice(file);
                if (answer === 'pending' && ask && (trigger === 'user' || trigger === 'composer')) {
                    permission ??= requestChoice(file, owner.name, ask).catch(() => 'pending');
                    answer = await permission;
                    if (answer === 'busy') permission = undefined;
                }
                if (answer !== 'on') {
                    const how = answer === 'off'
                        ? 'Run the installed helper with --reset-choice, then start a new session to choose Turn on.'
                        : 'Call an Events tool in a new interactive Codex session and choose Turn on.';
                    return { text: `Events is off for ${owner.name}. ${how}`, isError: true };
                }
            }
            if (!active) {
                const { runtime } = await import('./runtime.ts');
                if (closed) return { text: 'Events is closed.', isError: true };
                if (!active) {
                    const table = plan.rows && readCodexServers(process.env, undefined, { pluginScope: owner, inventoryRows: plan.rows });
                    active = runtime(owner, undefined, table);
                }
            }
            return bundleResults(tool, [{ plugin: owner.name, ...await active.call(tool, args, meta) }]);
        }
    });
}

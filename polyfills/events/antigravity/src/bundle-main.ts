import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elect } from '../../core/src/bundle/index.ts';
import { configureHost } from '../../core/src/host.ts';
import { bundleResults } from '../../codex/src/bundle-results.ts';
import { ownerBase, receiverSettings, sharedClaims, type View } from './bundle.ts';
import { hostProcess } from './bundle-choice.ts';
import { eventsBundle } from './events-bundle.ts';
import type { Call, Emit, HookInput, OwnerScope, Service } from './bundle-kit/index.ts';
import { handlers } from './conversation.ts';
import { serverTable } from './config.ts';
import { prepareInvocation } from './invocation.ts';
import { eventsRuntime, logger } from './server.ts';
import { runSidecar } from './sidecar.ts';
import { ANTIGRAVITY, VERSION } from './words.ts';

async function preInvocation(s: View, id: string, canServeAsked: boolean, emit: Emit) {
    const waiting = s.copies.filter(c => c.permitted && (!c.ask || canServeAsked) &&
        existsSync(join(ownerBase(s.base, c.owner), 'sessions', id, 'events.jsonl')));
    if (!waiting.length) return emit({});
    const roster = sharedClaims(join(s.base, 'claims'), id, s.owner);
    const advertised = s.listing;
    const preferred = elect(s.copies).first?.owner;
    const batches: NonNullable<ReturnType<typeof prepareInvocation>>[] = [];
    try {
        for (const c of waiting) {
            if (c.owner !== s.owner && (!c.combine || !s.self.combine)) continue;
            if (roster && advertised) {
                const holder = await roster.read(c.owner) ?? await advertised.read(c.owner);
                if ((holder?.holder ?? (c.combine ? preferred : c.owner)) !== s.owner) continue;
            } else if (c.owner !== s.owner) continue;
            const batch = prepareInvocation(ownerBase(s.base, c.owner), id, c.owner);
            if (batch) batches.push(batch);
        }
        await emit(batches.length ? { injectSteps: batches.map(b => b.step) } : {});
        for (const batch of batches) batch.ack();
    } finally { for (const batch of batches) batch.release(); }
}

export function publisherRuntime(scope: OwnerScope, call: Call) {
    const { name, stateFolder } = scope;
    configureHost({ ...ANTIGRAVITY, pluginName: name });
    mkdirSync(stateFolder, { mode: 0o700, recursive: true });
    const current = () => call.currentScopes().find(owner => owner.name === name);
    const read = (enabled: Set<string>) => {
        const fresh = current();
        return serverTable(scope.configFile, fresh?.settings ?? scope.settings, {}, fresh?.servers ?? {}, enabled);
    };
    return eventsRuntime(stateFolder, receiverSettings(scope.settings, name, scope.copyFolder), logger(stateFolder), read,
        () => !current(), name, call.conversationEnabled, () => current()?.skipped ?? {});
}

function eventsService(): Service {
    const runtimes = new Map<string, ReturnType<typeof publisherRuntime>>();
    async function runtime(scope: OwnerScope, call: Call) {
        // Node caches the serving server.mjs separately for each URL. Each publisher's
        // core keeps its own host words across concurrent calls and background watches.
        const entry = new URL(import.meta.url);
        entry.searchParams.set('publisher', scope.name);
        const mod: typeof import('./main.ts') = await import(entry.href);
        let runtime = runtimes.get(scope.name);
        if (!runtime) {
            runtime = mod.publisherRuntime(scope, call);
            runtimes.set(scope.name, runtime);
        }
        return runtime;
    }
    return {
        version: VERSION,
        instructions: 'Each Events result names the plugin declaring its server. Supply plugin with a watch or event ID. Call list_watches on resume. Only App sessions with the declaring plugin’s wake sidecar enabled can wake while idle.',
        handlers: publisher => handlers(false, publisher),
        preInvocation,
        background: {
            owners: () => [...runtimes.keys()],
            tick: owner => runtimes.get(owner)?.tick(),
            async stop(owner) {
                const runtime = runtimes.get(owner);
                runtimes.delete(owner);
                await runtime?.stop();
            }
        },
        async serveOwners(owners, call) {
            const { name, args } = call;
            let targets = owners.filter(owner => args.plugin === undefined || args.plugin === owner.name);
            const server = args.server;
            if (name === 'watch_event' || (name === 'list_event_types' && server !== undefined)) {
                targets = targets.filter(owner => typeof server === 'string' && (Object.hasOwn(owner.servers, server) ||
                    (name === 'list_event_types' && Object.hasOwn(owner.skipped, server))));
            }
            if (!targets.length) return { text: 'No permitted plugin serves that selection.', isError: true };
            if (['watch_event', 'get_event', 'unwatch_event'].includes(name) || name === 'recent_events' && args.watch !== undefined) {
                if (targets.length !== 1) return { text: 'Supply the declaring plugin for this ID.', isError: true };
            }
            const results = [];
            for (const owner of targets) {
                const service = await runtime(owner, call);
                results.push({ plugin: owner.name, ...await service.call(name, args, call.conversationId, call.surface) });
            }
            return bundleResults(name, results);
        }
    };
}

export function bundleHook(s: View | undefined, mode: string, input: HookInput, attended: boolean, emit: Emit) {
    return eventsBundle.hook(eventsService(), s, mode, input, attended, emit);
}

export function setChoice(argv: string[]) {
    return eventsBundle.setChoice(fileURLToPath(import.meta.url), argv);
}

export async function bundled(argv: string[], emit: Emit) {
    const entry = fileURLToPath(import.meta.url);
    if (argv.includes('--sidecar') && !argv.includes('--hook')) {
        const { pid } = hostProcess();
        const view = () => eventsBundle.bundleView(entry, true, process.env, pid);
        const initial = view();
        if (!initial?.self.permitted) return;
        const base = ownerBase(initial.base, initial.owner);
        mkdirSync(base, { recursive: true, mode: 0o700 });
        return runSidecar(base, initial.env, logger(base), initial.owner, () => !!view()?.self.permitted);
    }
    return eventsBundle.run(entry, argv, eventsService(), emit);
}

import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { registerPiBundle, type OwnerScope } from '../../../events/pi/src/bundle-kit/index.ts';
import { mergeServerTables } from '../../core/src/upstream.ts';
import { App } from './app.ts';
import * as piConfig from './pi-config.ts';
import { skillsFamily } from './skills-family.ts';
import { Store } from './store.ts';
import { bundledStubFolder } from './stubs.ts';
import { skillSurface, toolsForPi } from './surface.ts';

function serve(pi: ExtensionAPI, owners: readonly OwnerScope[], ctx: ExtensionContext, prefix: string) {
    const { table, sourceOf } = mergeServerTables(owners.map(o => ({ owner: o.name, table: o.table })));
    const publishers = new Map(owners.map(o => [o.name, { store: new Store(o.stateFolder), owner: o.id }]));
    function publisherOf(label: string) {
        const source = sourceOf(label);
        if (source) return { name: source.name, ...publishers.get(source.owner)! };
    }
    const lifetime = new AbortController();
    // Pi sessions can run concurrently. Only this elected group owns this discovery folder.
    const stubs = bundledStubFolder(owners[0]!.stateFolder);
    const app = new App({
        table, store: label => publisherOf(label)!, stubRoot: stubs.root, canWriteStubs: stubs.owns, prefix, lifetime: lifetime.signal,
        connectTimeoutMs: Number(process.env.MCP_SKILLS_CONNECT_TIMEOUT_MS ?? 10000),
    });
    app.onStubsChanged = () => ctx.ui.notify('Bundled Skills: the available skills have changed. Run /reload to list them.', 'info');
    const surface = skillSurface(pi, {
        app: () => lifetime.signal.aborted ? undefined : app, stubRoot: stubs.root, canListStubs: stubs.owns, prefix, lifetime: lifetime.signal,
        origin(label) {
            const publisher = publisherOf(label);
            return publisher ? { native: publisher.name, owner: publisher.owner } : { native: label };
        },
    });
    const started = app.start();
    return {
        tools: surface.tools,
        async stop() {
            lifetime.abort();
            const drained = surface.stop();
            try {
                await app.stop();
                await Promise.all([started, drained]);
            } finally {
                await app.stop();
                stubs.remove();
            }
        },
    };
}

export function joinBundle(pi: ExtensionAPI, entry: string) {
    registerPiBundle<ExtensionContext, ToolDefinition>(pi, entry, {
        family: skillsFamily, piConfig, runCommand: piConfig.shellCommand,
        toolNames: toolsForPi().map(tool => tool.name),
        explain: owner => `${owner}'s servers can then list skills in Pi. Pi asks before loading a skill for the first time or after it changes.`,
        serve: (owners, ctx, prefix) => serve(pi, owners, ctx, prefix),
    });
}

export default function bundled(pi: ExtensionAPI) {
    joinBundle(pi, fileURLToPath(import.meta.url));
}

import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { configureHost } from '../../core/src/host.ts';
import { withPluginRelay } from '../../core/src/relay.ts';
import { WakeBudget, wakeLimits } from '../../core/src/wake.ts';
import { registerCopy } from './bundle-kit/registry.ts';
import { ownerEntries, ownerTable } from './bundle-kit/servers.ts';
import { eventsChoice, eventsFamily } from './events-family.ts';
import { serveEvents } from './index.ts';
import * as piConfig from './pi-config.ts';
import { PI, TOOLS, VERSION } from './words.ts';

export { bundleSettings } from './bundle-settings.ts';

function publishGroup(pi: ExtensionAPI, prefix: string, owners: Map<string, ToolDefinition[]>) {
    const plugins = [...owners.keys()];
    let live = true;
    const definitions: ToolDefinition[] = [];
    for (const [i, spec] of TOOLS.entries()) {
        const single = ['watch_event', 'get_event', 'unwatch_event'].includes(spec.name);
        const schema = spec.parameters;
        const tool: ToolDefinition = {
            name: prefix + spec.name, label: spec.label,
            description: spec.description.replace(/\b(list_event_types|get_event)\b/g, name => prefix + name) + ' Declaring plugins: ' + plugins.join(', ') + '.',
            annotations: spec.annotations,
            parameters: {
                ...schema,
                properties: { ...schema.properties as object, plugin: { type: 'string', enum: plugins, description: 'The plugin that declares the server and owns the watch and event IDs.' } },
                required: [...(schema.required as string[] ?? []), ...(single && plugins.length > 1 ? ['plugin'] : [])],
            } as never,
            async execute(id, params, signal, update, ctx) {
                const { plugin, ...args } = (params ?? {}) as Record<string, unknown>;
                const selected = plugin === undefined ? plugins : plugins.filter(p => p === plugin);
                if (!live || !selected.length || (single && selected.length !== 1)) {
                    return { content: [{ type: 'text', text: 'Choose a declaring plugin from the current Events tools (' + plugins.join(', ') + ').' }], details: {}, isError: true };
                }
                const answers = await Promise.all(selected.map(p => owners.get(p)![i]!.execute(id, args, signal, update, ctx)));
                return { content: answers.flatMap(a => a.content), details: {}, isError: answers.some(a => 'isError' in a && a.isError === true) };
            },
        };
        definitions.push(tool);
        pi.registerTool(tool);
    }
    return () => {
        live = false;
        // Pi retains definitions. Hidden tools are neither declared nor callable.
        for (const tool of definitions) pi.registerTool({ ...tool, exposure: 'hidden' });
    };
}

export function joinBundle(pi: ExtensionAPI, entry: string, version: string) {
    registerCopy(pi, entry, { name: eventsFamily.marker, version }, {
        ...eventsChoice, piConfig, ownsShutdown: true,
        toolNames: TOOLS.map(tool => tool.name),
        stateDirectory: () => process.env.MCP_EVENTS_STATE ? join(process.env.MCP_EVENTS_STATE, 'bundled') : undefined,
        session: (base, ctx: ExtensionContext) => {
            configureHost(PI);
            let budget: WakeBudget | undefined;
            return ownerPrefix => {
                if (!budget) {
                    const session = createHash('sha256').update(ctx.sessionManager.getSessionId()).digest('hex');
                    const folder = join(base, 'wake', session);
                    mkdirSync(folder, { recursive: true, mode: 0o700 });
                    budget = new WakeBudget(wakeLimits(process.env), join(folder, 'wakes.json'));
                }
                const env = { ...process.env };
                const transport = ownerPrefix.toUpperCase();
                if (env[transport + 'PUBLIC_URL'] || env[transport + 'RECEIVER_PORT']) {
                    env.MCP_EVENTS_PUBLIC_URL = env[transport + 'PUBLIC_URL'];
                    env.MCP_EVENTS_RECEIVER_PORT = env[transport + 'RECEIVER_PORT'];
                }
                return { env, budget };
            };
        },
        open: (owner, rows) => serveEvents(pi, {
            ...owner,
            env: withPluginRelay(owner.env, owner.folder, owner.name),
            table: () => ownerTable(piConfig, owner.context, ownerEntries(piConfig, owner.context, rows), piConfig.shellCommand),
        }),
        publish: (prefix, owners) => publishGroup(pi, prefix, owners),
    });
}

export default function bundled(pi: ExtensionAPI) {
    joinBundle(pi, fileURLToPath(import.meta.url), VERSION);
}

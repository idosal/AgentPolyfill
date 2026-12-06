import { bundleResults } from '../../codex/src/bundle-results.ts';
import type { JoinedSession, JoinSession, ToolResult } from './main.ts';
import { TOOLS, toolPrefix } from './words.ts';

type Tools = NonNullable<Parameters<JoinSession>[0]['tools']>;
export type OwnerTools = Map<string, Tools>;
type Json = Record<string, unknown>;

const failure = (message: string): ToolResult => ({ textResultForLlm: message, resultType: 'failure' });

export function bundledTools(leader: string, owners: string[], dispatch: (name: string, args: Json) => Promise<ToolResult>): Tools {
    return TOOLS.map(tool => {
        const scopedID = owners.length > 1 && (tool.name === 'get_event' || tool.name === 'unwatch_event');
        const prefix = toolPrefix(leader);
        const properties = tool.parameters.properties as Json;
        const required = tool.parameters.required as string[] | undefined;
        return {
            name: prefix + tool.name,
            description: 'Events for ' + owners.join(', ') + '. ' + tool.description,
            parameters: {
                ...tool.parameters,
                properties: { ...properties, plugin: { type: 'string', enum: owners, description: 'Declaring plugin. Use the plugin named with an event or watch ID.' } },
                ...(scopedID && { required: [...required ?? [], 'plugin'] })
            },
            handler: args => dispatch(tool.name, args)
        };
    });
}

export async function callOwners(services: OwnerTools, session: JoinedSession, tool: string, args: Json): Promise<ToolResult> {
    const { plugin, ...input } = args;
    if (plugin !== undefined && (typeof plugin !== 'string' || !services.has(plugin))) return failure('Unknown Events plugin.');
    let owners = typeof plugin === 'string' ? [plugin] : [...services.keys()];
    if (tool === 'watch_event') {
        const configured = await session.rpc?.mcp?.listConfigured?.().catch(() => undefined);
        const matches = configured?.servers.filter(s => s.name === input.server);
        const declared = matches?.length === 1 && matches[0]?.enabled && matches[0].source === 'plugin' ? matches[0].sourcePlugin : undefined;
        if (!declared || !owners.includes(declared)) return failure('No unique enabled plugin declares that server.');
        owners = [declared];
    }
    if (owners.length !== 1 && (tool === 'get_event' || tool === 'unwatch_event' || (tool === 'recent_events' && input.watch !== undefined))) {
        return failure('Supply the declaring plugin with this event or watch ID.');
    }
    if (!owners.length) return failure('Events access ended.');
    const results = await Promise.all(owners.map(async owner => {
        const definition = services.get(owner)?.find(t => t.name === tool);
        const result = definition ? await definition.handler(input) : failure('Events access ended.');
        return typeof result === 'string' ? { plugin: owner, text: result }
            : { plugin: owner, text: result.textResultForLlm, ...(result.resultType === 'failure' && { isError: true as const }) };
    }));
    try {
        const result = bundleResults(tool, results);
        return result.isError ? failure(result.text) : result.text;
    } catch {
        return failure('Could not read the Events result for ' + owners.join(', ') + '.');
    }
}

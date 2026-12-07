import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createOpenCodeBundle, type OwnerScope, type ToolCallContext } from './bundle-kit/index.ts';
import { ownerLabel } from './bundle-settings.ts';
import { eventsFamily, eventsOptions } from './events-family.ts';
import { createRuntime } from './runtime.ts';
import { NAMESPACE_DESCRIPTION, TOOLS } from './words.ts';

export { election, type Candidate } from './bundle-kit/election.ts';

function environment(owner: string) {
    const env = { ...process.env };
    const prefix = owner.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_EVENTS_';
    for (const setting of ['PUBLIC_URL', 'RECEIVER_PORT']) {
        if (env[prefix + setting] !== undefined) env['MCP_EVENTS_' + setting] = env[prefix + setting];
    }
    return env;
}

const kit = createOpenCodeBundle(eventsFamily, {
    ...eventsOptions, moduleUrl: import.meta.url, environment,
    resume: base => existsSync(join(base, 'threads'))
});
export const fullStarted = kit.fullStarted;

async function answer(scopes: readonly OwnerScope[], name: string, input: unknown, call: ToolCallContext) {
    const args = { ...(input as Record<string, unknown>) };
    const selection = args.plugin;
    delete args.plugin;
    let targets = scopes;
    if (selection !== undefined) targets = targets.filter((m) => m.owner === selection);
    if (!targets.length) return 'Unknown declaring plugin.';
    if (targets.length > 1 && typeof args.server === 'string') {
        const server = args.server;
        const tables = await Promise.allSettled(targets.map((m) => m.servers.table()));
        // A collision explains a refusal but cannot make its copy a second route to another owner's server.
        const refused: string[] = [];
        targets = targets.filter((m, i) => {
            const table = tables[i]!;
            if (table.status !== 'fulfilled') return false;
            if (table.value.unclaimed?.includes(server)) {
                refused.push(`[${ownerLabel(m.owner)}] ${table.value.skipped[server]}`);
                return false;
            }
            return Object.hasOwn(table.value.servers, server) || Object.hasOwn(table.value.skipped, server);
        });
        if (!targets.length && refused.length) return refused.join('\n');
    }
    if (!targets.length) return 'No participating plugin declares this server.';
    if (targets.length > 1 && !['list_event_types', 'list_watches', 'recent_events'].includes(name))
        return 'Pass plugin with this call to select the declaring plugin.';
    const responses = [];
    for (const m of targets) {
        if (!m.active()) return 'This copy is inactive.';
        const runtime = await m.service();
        if (!m.active()) return 'This copy is inactive.';
        responses.push(`[${ownerLabel(m.owner)}] ${await runtime.execute(name, args, call)}`);
    }
    return responses.join('\n\n');
}

export const withEvents = kit.withServer({
    description: NAMESPACE_DESCRIPTION,
    tools: TOOLS.map(t => ({
        ...t,
        description: t.description + ' Pass plugin to select the declaring package.',
        input: {
            ...t.input,
            properties: { ...(t.input.properties as object), plugin: { type: 'string', description: 'Declaring plugin package name.' } }
        }
    })),
    start: createRuntime,
    serve: answer
});

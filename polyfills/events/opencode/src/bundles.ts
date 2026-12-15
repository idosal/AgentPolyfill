import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createOpenCodeBundle, type OwnerScope, type ToolCallContext } from './bundle-kit/index.ts';
import { ownerLabel } from './bundle-settings.ts';
import { eventsFamily, eventsOptions } from './events-family.ts';
import { createRuntime } from './runtime.ts';
import { NAMESPACE_DESCRIPTION, TOOLS } from './words.ts';

export { election, type Candidate } from './bundle-kit/election.ts';

const kit = createOpenCodeBundle(eventsFamily, {
    ...eventsOptions, moduleUrl: import.meta.url,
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
    // Mutations have one target. Fan out only the read-only listings above,
    // keeping replies in publisher order and discarding a revoked scope.
    const responses: string[] = [];
    let cursor = 0;
    async function read() {
        while (cursor < targets.length) {
            const index = cursor++;
            const m = targets[index]!;
            if (!m.active()) return;
            const runtime = await m.service();
            if (!m.active()) return;
            responses[index] = '[' + ownerLabel(m.owner) + '] ' + await runtime.execute(name, args, call);
        }
    }
    await Promise.all(Array.from({ length: Math.min(4, targets.length) }, read));
    if (targets.some((m, index) => !m.active() || responses[index] === undefined)) return 'This copy is inactive.';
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

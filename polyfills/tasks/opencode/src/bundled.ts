import type { Plugin as OpenCodePlugin } from '@opencode/plugin';
import type { Plugin } from '../../../events/opencode/src/bundle-kit/index.ts';
import { bundleSettings, copyFolder } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { TOOLS } from '../../core/src/app.ts';
import type { Member } from './bundle-catalog.ts';
import { dialogs } from './bundle-dialog.ts';
import { startTasks } from './bundle-runtime.ts';
import { family, kitFor, optionsFor } from './tasks-family.ts';

const kit = kitFor(import.meta.url);
const folder = copyFolder(optionsFor(import.meta.url));
const tools = TOOLS.map(({ name, description, inputSchema }) => {
    if (name === 'list_task_servers') return {
        name, description: 'List the participating plugins’ MCP servers, the task tools they offer, and any servers skipped.',
        input: inputSchema
    };
    if (name === 'start_task') return {
        name, description: 'Ask the user to start a tool on a participating MCP server. Return its result or a task handle for this session.',
        input: { ...inputSchema, properties: { ...(inputSchema.properties as object),
            server: { type: 'string', description: 'The server name as listed by this copy, including its owner when shown.' }
        } }
    };
    return { name, description, input: inputSchema };
});

export function withTasks(previous: Plugin, owner: string): Plugin {
    return {
        ...previous,
        async setup(context) {
            const { combine } = bundleSettings(family, folder);
            const members = new Map<string, Member>();
            const wrapped = kit.withServer({
                description: 'Start and follow tasks on participating plugins’ MCP servers. Each start asks for approval.',
                tools,
                async start(ctx, _env, scope) {
                    const ui = await dialogs(ctx as unknown as OpenCodePlugin.Context, scope.id);
                    members.set(scope.id, { scope, ctx, ui });
                    try {
                        const runtime = scope.id === owner ? await startTasks(ctx, scope, combine, members) : undefined;
                        return {
                            execute: async (name, input, call) => runtime ? runtime.execute(name, input, call) : 'This copy is inactive.',
                            async stop() {
                                members.delete(scope.id);
                                try { await runtime?.stop(); } finally { await ui.stop(); }
                            }
                        };
                    } catch (error) { members.delete(scope.id); await ui.stop(); throw error; }
                },
                async serve(scopes, name, input, call) {
                    const leader = scopes.find(s => s.id === owner);
                    if (!leader) return 'This copy is inactive.';
                    await Promise.all(scopes.map(s => s.service()));
                    if (!scopes.every(s => s.active())) return 'This copy is inactive.';
                    return (await leader.service()).execute(name, input, call);
                }
            })(previous, owner);
            return wrapped.setup(context);
        }
    };
}

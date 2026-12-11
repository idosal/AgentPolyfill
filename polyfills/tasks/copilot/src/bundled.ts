/// <reference path="../../../events/copilot/src/sdk.d.ts" />
import { joinSession } from '@github/copilot-sdk/extension';
import { createCopilotBundle } from '../../../events/copilot/src/bundle-kit/index.ts';
import { bundledTools, serveTasks, type TasksSession } from './bundle-service.ts';
import { tasks } from './tasks-family.ts';

const bundle = createCopilotBundle({
    family: tasks, moduleUrl: import.meta.url,
    joinSession: async config => await joinSession(config) as TasksSession,
    questionDetail: owner => `Copilot can then follow tasks on ${owner}'s servers. You approve each task before it starts.`,
    tools: bundledTools, serve: serveTasks
});

// Experimental mode enables native Tasks. The two extension processes only join as observers by default.
export async function run() {
    if (process.env.MCP_TASKS_FALLBACK === '1') return bundle.run();
    return joinSession({});
}
export async function inspect() {
    if (process.env.MCP_TASKS_FALLBACK === '1') return bundle.inspect();
    const session = await joinSession({}) as TasksSession;
    const finished = new Promise<void>(resolve => session.on('session.shutdown', () => resolve()));
    return { finished, mounted: false };
}

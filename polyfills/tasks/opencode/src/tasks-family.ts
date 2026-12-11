import { createOpenCodeBundle, defineFamily } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ownerKey } from '../../../events/opencode/src/bundle-kit/settings.ts';

export const family = defineFamily({
    id: 'tasks', key: 'tasks', label: 'Tasks', full: 'mcp-tasks-opencode',
    off: 'MCP_TASKS_OFF', marker: 'mcp-tasks-opencode', askDefault: false,
    names: { copy: 'vendor/tasks', state: 'mcp-tasks/bundled', choices: 'choices', owners: 'owners' }
});

export const optionsFor = (moduleUrl: string) => ({
    moduleUrl,
    explain: (owner: string) => `OpenCode can run tasks on ${owner}'s servers. Each task start asks first.`,
    resume: () => true
});
export const kitFor = (moduleUrl: string) => createOpenCodeBundle(family, optionsFor(moduleUrl));
export const ownerDialog = <D extends { id: string }>(owner: string, definition: D) => ({
    ...definition, id: 'tasks-' + ownerKey(owner).slice(0, 20) + '-dialog'
});

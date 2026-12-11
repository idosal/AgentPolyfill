import { defineFamily } from '../../../events/copilot/src/bundle-kit/index.ts';

export const tasks = defineFamily({
    id: 'tasks', key: 'tasks', label: 'Tasks', full: 'mcp-tasks',
    off: 'MCP_TASKS_OFF', marker: 'mcp-tasks-copilot', askDefault: false,
    names: {
        copy: 'lib/tasks', state: 'bundled-tasks', claims: 'tasks-claims', locks: 'tasks-locks',
        start: 'tasks-start', choices: 'tasks-choices', notices: 'tasks-notices', mounts: 'tasks-mounts'
    }
});

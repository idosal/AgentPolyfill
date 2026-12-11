import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineFamily, museHost, runMuseBundle } from '../../../events/muse/src/bundle-host.ts';
import { inventory } from '../../../events/muse/src/bundle-kit/inventory.ts';
import { version } from '../plugin/.muse-plugin/plugin.json';
import { recordPrompt } from './text-inbox.ts';
import { taskService, toolNames } from './bundle-service.ts';

const family = defineFamily({
    id: 'tasks', key: 'tasks', label: 'Tasks', full: 'mcp-task-monitor', off: 'MCP_TASKS_OFF',
    marker: 'mcp-tasks-muse', askDefault: false,
    names: { copy: 'lib/tasks', data: 'mcp-task-monitor', claims: 'tasks-claims' }
});
const marker = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));
if (marker.name !== family.marker || marker.version !== version) throw Error('Invalid Muse Tasks version marker.');

// Muse identifies a copy by the launcher basename and the version in its approved command.
const launcher = { ...family, marker: 'tasks-bundle.mjs' };
const options = {
    version, executable: fileURLToPath(import.meta.url),
    description: (owner: string) => `Muse can list and start jobs on ${owner}'s approved task servers.`
};
function view() {
    try { return inventory({ family: launcher, options }, museHost, process.env, options.executable); }
    catch { return undefined; }
}
await runMuseBundle(launcher, {
    ...options, tools: toolNames,
    async hook(event, input, session, members) {
        if (event !== 'UserPromptSubmit') return;
        for (const member of members) {
            const result = recordPrompt(input, session, join(member.base, 'text-replies'));
            if (result) return result;
        }
    },
    serve(scopes, session) {
        const current = view();
        if (!current?.self.permitted) throw Error('Tasks is unavailable in this session.');
        const { self } = current;
        const storeBase = self.combine ? join(dirname(current.directory), 'bundled-tasks') : join(self.base, 'handles');
        return taskService(scopes, session, storeBase, version, () => {
            const now = view();
            if (!now?.self.permitted || now.self.combine !== self.combine) return new Map();
            return new Map(now.members.filter(m => m.permitted && (m === now.self || (now.self.combine && m.combine)))
                .map(m => [m.owner, m.table]));
        });
    }
});

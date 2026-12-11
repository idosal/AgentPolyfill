import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineFamily, museHost, runMuseBundle } from '../../../events/muse/src/bundle-host.ts';
import { inventory } from '../../../events/muse/src/bundle-kit/inventory.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { fileHook } from './bundle-hooks.ts';
import { fileService } from './bundle-service.ts';
import { version } from '../package.json';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    marker: 'mcp-files-muse', askDefault: false,
    names: { copy: 'lib/files', data: 'mcp-files', claims: 'files-claims' }
});
const marker = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));
if (marker.name !== family.marker || marker.version !== version) throw Error('Files version.json does not match its launcher.');

// Muse records the executable basename and version argument in each approved definition.
const copy = {
    family: { ...family, marker: 'files-bundle.mjs' },
    options: {
        version, skipSetting: 'MCP_FILES_SKIP',
        description: (owner: string) => `Muse Code can list file tools from ${owner}'s servers. Each transfer needs your typed approval.`,
        hooks: { question: { event: 'PostToolUse', tool: DEFAULT_TOOL_NAMES.call } }
    }
};
const executable = fileURLToPath(import.meta.url);
await runMuseBundle(copy.family, {
    ...copy.options, executable, tools: Object.values(DEFAULT_TOOL_NAMES), hook: fileHook,
    serve: (scopes, session) => fileService(scopes, session, version, () => {
        try {
            const view = inventory(copy, museHost, process.env, executable);
            return view?.members.filter(m => m.permitted && (m === view.self || (m.combine && view.self.combine))) ?? [];
        } catch {
            // An unreadable profile also withdraws outstanding transfer approvals.
            return [];
        }
    })
});

import { createOpenCodeBundle, defineFamily } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ownerKey } from '../../../events/opencode/src/bundle-kit/settings.ts';

export const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files-opencode',
    off: 'MCP_FILES_OFF', marker: 'mcp-files-opencode', askDefault: false,
    names: { copy: 'vendor/files', state: 'mcp-files/bundled', choices: 'choices', owners: 'owners' }
});

export const optionsFor = (moduleUrl: string) => ({
    moduleUrl, explain: (owner: string) => `OpenCode can then offer file tools for ${owner}'s servers. Each file transfer asks first.`
});

export const kitFor = (moduleUrl: string) => createOpenCodeBundle(family, optionsFor(moduleUrl));
export const copyId = (owner: string) => 'files-' + ownerKey(owner).slice(0, 20);
export const ownerDialog = <D extends { id: string }>(owner: string, definition: D) => ({
    ...definition, id: copyId(owner) + '-dialog'
});

import { defineFamily } from '../../../events/copilot/src/bundle-kit/index.ts';

export const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files',
    off: 'MCP_FILES_OFF', marker: 'mcp-files-copilot', askDefault: false,
    names: {
        copy: 'lib/files', state: 'bundled-files', claims: 'files-claims', locks: 'files-locks',
        start: 'files-start', choices: 'files-choices', notices: 'files-notices', mounts: 'files-mounts'
    }
});

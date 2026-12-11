import { mkdirSync } from 'node:fs';
import { createCopilotBundle, defineFamily, type BundleOptions, type BundleSession } from '../../src/bundle-kit/index.ts';

export const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF', offAliases: ['MCP_FILES_DISABLED'],
    marker: 'files', askDefault: true,
    names: {
        copy: 'lib/files', state: 'mcp-files/bundled', claims: 'files-claims', locks: 'files-locks',
        start: 'files-start', choices: 'files-choices', notices: 'files-notices', mounts: 'files-mounts'
    }
});

export function filesBundle(moduleUrl: string, joinSession: BundleOptions<BundleSession>['joinSession']) {
    return createCopilotBundle({
        family: files, moduleUrl, joinSession,
        tools: (leader, _owners, dispatch) => [{
            name: leader + '_files_list', description: 'List declared file servers.', parameters: { type: 'object' },
            handler: args => dispatch('list', args)
        }],
        async serve({ owners }) {
            for (const owner of owners) mkdirSync(owner.stateFolder, { recursive: true, mode: 0o700 });
            return async () => JSON.stringify(await Promise.all(owners.map(async owner => ({
                name: owner.owner, id: owner.key, root: owner.root, stateFolder: owner.stateFolder,
                servers: Object.keys(await owner.declaredServers())
            }))));
        }
    });
}

import { fileURLToPath } from 'node:url';
import { createBundleKit, defineFamily, type OwnerScope, type Service } from '../../src/bundle-kit/index.ts';
import { bundleHost } from '../../src/bundle-host.ts';

export const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files',
    off: 'MCP_FILES_OFF', offAliases: ['MCP_FILES_DISABLED'], askDefault: true,
    marker: 'mcp-files-antigravity', names: {
        bundles: 'mcp-files/bundles', settings: 'mcp-files/settings.json', copy: 'lib/files', version: 'release.json'
    }
});
export const flag = '--agentpolyfill-files-bundle';
export const files = createBundleKit({
    family, flag, serverKey: 'fi',
    tools: [{ name: 'list_servers', description: 'List the plugin servers.', inputSchema: { type: 'object' } }]
}, bundleHost);
function ticketDigest(name: string, args: Record<string, unknown>, scopes: OwnerScope[]) {
    // A listing approval covers the owner, the names listed and each declared transport target.
    const targets = scopes.map(scope => [scope.id, Object.entries(scope.servers).map(([key, entry]) => {
        const server = entry as { command?: string; args?: string[]; url?: string; serverUrl?: string };
        return [key, server.command, server.args, server.serverUrl ?? server.url];
    })]);
    return bundleHost.callDigest(name, { args, targets });
}
export const service: Service = {
    version: '1.0.0', instructions: 'List the servers provided by each plugin.',
    ticketDigest,
    handlers: (_publisher, scopes) => ({
        list_servers: (args, input) => ({ pass: 'List plugin servers.', digest: ticketDigest('list_servers', args, scopes),
            meta: { surface: bundleHost.surfaceOf(input.transcriptPath) } })
    }),
    async serveOwners(owners) {
        return { text: JSON.stringify(owners.map(({ name, id, pluginRoot, stateFolder, servers }) =>
            ({ name, id, pluginRoot, stateFolder, servers: Object.keys(servers) }))) };
    }
};
const entry = fileURLToPath(import.meta.url), argv = process.argv.slice(2);
if (argv.includes(flag) || files.isChoice(entry, argv)) await files.run(entry, argv, service);

import { fileURLToPath } from 'node:url';
import { serve as serveFiles } from '../../../files/codex/src/mcp-server.ts';
import { defineFamily, runMuseBundle, type Registration } from '../src/bundle-host.ts';

export const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    offAliases: ['MCP_FILES_DISABLED'], askDefault: true, marker: 'files-api-bundle.mjs',
    names: { copy: 'lib/files', data: 'mcp-files/bundled', claims: 'files/claims' }
});

export function startFiles(url: string, version: string, native: boolean) {
    return runMuseBundle(files, {
        executable: fileURLToPath(url), version, tools: ['list_files'],
        serve(scopes) {
            const spec = { description: 'List the owner scopes.', inputSchema: { type: 'object' } };
            if (native) return {
                listen({ name, title, version, tools, onClose }: Registration) {
                    let declared: unknown;
                    void serveFiles({
                        name, title, version, instructions: () => '',
                        tools: () => tools.map(name => ({ ...spec, name })),
                        onDeclared: caps => { declared = caps; },
                        call: async () => ({ text: 'Files', content: [{ type: 'text', text: JSON.stringify(declared) }] }),
                        scrub: text => text, log() {}, input: process.stdin, output: process.stdout
                    }).then(onClose);
                },
                close() {}
            };
            return {
                instructions: '',
                tools: () => [{ ...spec, name: 'list_files' }, { ...spec, name: 'unlisted' }],
                call: async () => ({ text: JSON.stringify(scopes) }),
                close() {}
            };
        }
    });
}

// A second family's shipped entry uses only the public kit.
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOpenCodeBundle, defineFamily } from '../src/bundle-kit/index.ts';

const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', marker: 'mcp-files-opencode',
    off: 'MCP_FILES_OFF', offAliases: ['MCP_FILES_DISABLED'], askDefault: true,
    names: { copy: 'vendor/files', state: 'mcp-files/bundled', choices: 'preferences/choices', owners: 'state/owners' }
});
const kit = createOpenCodeBundle(files, {
    moduleUrl: import.meta.url,
    explain: owner => `OpenCode can then list files from ${owner}'s servers.`
});
export const withFiles = kit.withServer({
    description: 'Files from the declaring plugins.',
    tools: [{ name: 'list_files', description: 'List the declared servers.', input: { type: 'object' } }],
    async start(ctx, _env, scope) {
        mkdirSync(scope.base, { mode: 0o700, recursive: true });
        const claim = join(scope.base, 'serving');
        writeFileSync(claim, scope.owner, { flag: 'wx' });
        // A registration made by the copy is outside every owner's declarations.
        const internal = await ctx.mcp.transform(e => e.set('private-' + scope.owner, { type: 'local', command: ['never-run'] }));
        return {
            execute: async () => JSON.stringify(Object.keys((await scope.servers.table()).servers)),
            stop: async () => { await internal.dispose(); unlinkSync(claim); }
        };
    },
    async serve(scopes, tool, input, call) {
        return JSON.stringify(await Promise.all(scopes.map(async scope => {
            const runtime = await scope.service();
            const { name, id, root, folder, base } = scope;
            return { name, id, root, folder, base, servers: JSON.parse(await runtime.execute(tool, input, call)) };
        })));
    }
});
export const withFilesTerminal = kit.withTerminal;
export const fullStarted = kit.fullStarted;

// Development-only stdio example. Fixed local fixture, no user configuration,
// no shared connection, no ambient server credentials or service installation.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveBundle } from '../../../polyfills/tasks/codex/src/bundle-server.ts';
import { publisherLauncher } from './launcher.mjs';

const loaders = {
    tasks: () => import('../../../polyfills/tasks/core/src/app.ts'),
    files: () => import('../../../polyfills/files/core/src/app.ts')
};
const ids = Object.keys(loaders);
const catalog = process.argv[2];
if (catalog === '--catalog') {
    const specs = {};
    for (const id of ids) specs[id] = (await loaders[id]()).TOOLS;
    console.log(JSON.stringify(specs));
} else {
    const specs = JSON.parse(readFileSync(catalog, 'utf8'));
    const root = mkdtempSync(join(tmpdir(), 'publisher-example-'));
    const session = randomUUID();
    const standDown = new Set();
    const families = ids.map(id => ({
        tools:specs[id],
        enabled: () => !standDown.has(id),
        async open() {
            const mod = await loaders[id]();
            if (JSON.stringify(mod.TOOLS) !== JSON.stringify(specs[id])) throw Error('Rebuild the catalog');
            console.error('Loaded ' + id);
            const jobs = {command:process.execPath, args:[fileURLToPath(new URL('../test/report-server.mjs', import.meta.url))]};
            const options = {table:{servers:{jobs}, skipped:{}}, host:'Codex', clientInfo:{name:'report-' + id, version:'1'}};
            const app = id === 'tasks'
                ? new mod.TaskApp({...options, base:join(root, id), wake:async () => ({ok:false, why:'No background delivery in this example'})})
                : new mod.FilesApp({...options, downloads:join(root, id), ownCheck:() => 'Confirm before the call.', allowed:new Set()});
            return {
                call:(name, args, ctx) => app.call(name, args, ctx, session),
                close:() => app.stop()
            };
        }
    }));
    try {
        await serveBundle(client => publisherLauncher('report', client === 'codex-mcp-client' ? families : []), caps => {
            for (const id of ids) if (caps?.extensions?.['io.modelcontextprotocol/' + id]) standDown.add(id);
            return standDown.size === ids.length;
        });
    } finally { rmSync(root, {force:true, recursive:true}); }
}

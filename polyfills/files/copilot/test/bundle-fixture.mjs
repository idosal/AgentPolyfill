import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const read = file => JSON.parse(readFileSync(file, 'utf8'));
export const write = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

export function plugin(dir, name, families = ['files']) {
    const rootPath = join(dir, name);
    mkdirSync(rootPath);
    write(join(rootPath, 'plugin.json'), { name, version: '1.0.0', description: 'Local file exports' });
    copyFileSync(join(repo, 'polyfills/files/codex/test/fixture-files-server.mjs'), join(rootPath, 'server.mjs'));
    write(join(rootPath, '.mcp.json'), { mcpServers: {
        [name + '-shop']: { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/server.mjs'], tools: ['export_orders'] }
    } });
    for (const family of families) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', repo, '--plugin', rootPath, '--host', 'copilot', family]);
    }
    return { name, version: '1.0.0', marketplace: 'local', enabled: true, rootPath };
}

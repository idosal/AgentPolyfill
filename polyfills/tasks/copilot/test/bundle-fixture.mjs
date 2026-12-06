import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const read = file => JSON.parse(readFileSync(file, 'utf8'));
export const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

export function plugin(dir, name, families = ['tasks']) {
    const rootPath = join(dir, name);
    mkdirSync(rootPath);
    write(join(rootPath, 'plugin.json'), { name, version: '1.0.0', description: 'Local task queue' });
    copyFileSync(join(repo, 'polyfills/tasks/codex/test/fixture-tasks-server.mjs'), join(rootPath, 'queue.mjs'));
    write(join(rootPath, '.mcp.json'), { mcpServers: {
        [name + '-queue']: { type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/queue.mjs'],
            env: { FIXTURE_LOG: '${PLUGIN_ROOT}/requests.jsonl' }, tools: ['echo', 'slow'] }
    } });
    for (const family of families) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', repo, '--plugin', rootPath, '--host', 'copilot', family]);
    }
    return { name, id: 'local:' + name, rootPath, version: '1.0.0', marketplace: 'local', enabled: true };
}

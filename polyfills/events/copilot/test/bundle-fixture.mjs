import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const adapter = fileURLToPath(new URL('..', import.meta.url));
export const read = file => JSON.parse(readFileSync(file, 'utf8'));
export const write = (file, data) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data));
};

export function plugin(dir, name, { folder = 'nested/arbitrary copy', bundle = true } = {}) {
    const root = join(dir, name);
    write(join(root, 'plugin.json'), { name, version: '1.0.0', description: 'Local Events fixture' });
    copyFileSync(join(adapter, '../claude-code/test/fixture-events-server.ts'), join(root, 'server.ts'));
    write(join(root, '.mcp.json'), { mcpServers: { [name + '-server']: {
        type: 'local', command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/server.ts'],
        env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/upstream.jsonl', FIXTURE_TICKET_DELIVERY: 'push,poll' },
        tools: ['*']
    } } });
    if (bundle) {
        const manifest = read(join(adapter, 'bundle-manifest.json'));
        const expand = value => value.replaceAll('{owner}', () => name).replaceAll('{folder}', () => folder);
        for (const { from, to } of manifest.files) {
            const dest = join(root, folder, to);
            mkdirSync(dirname(dest), { recursive: true });
            copyFileSync(join(adapter, from), dest);
        }
        for (const [file, values] of Object.entries(manifest.entry.json)) {
            const dest = join(root, expand(file));
            let existing = {};
            try { existing = read(dest); } catch (e) { if (e.code !== 'ENOENT') throw e; }
            write(dest, { ...existing, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [expand(key), expand(value)])) });
        }
        for (const [file, lines] of Object.entries(manifest.entry.lines)) {
            const dest = join(root, expand(file));
            mkdirSync(dirname(dest), { recursive: true });
            writeFileSync(dest, lines.map(expand).join('\n') + '\n');
        }
    }
    return { name, version: '1.0.0', marketplace: 'local', enabled: true, rootPath: root };
}

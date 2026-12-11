// Install the shipped entries the same way a plugin author does.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const digest = (id: string) => createHash('sha256').update(id).digest('hex');
export const namespace = (id: string) => 'files_' + digest(id).slice(0, 20);
export const names = ['list_servers', 'describe_tool', 'call_tool'];

export function install(dir: string, owner: string, source: string, families = ['files']) {
    const root = join(dir, owner);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: owner, version: '1.0.0', main: './own.mjs' }));
    writeFileSync(join(root, 'own.mjs'), source);
    for (const family of families) {
        execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
            '--from', repo, '--plugin', root, '--host', 'opencode', family]);
    }
    return root;
}

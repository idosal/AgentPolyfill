import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const hash = (key: string) => createHash('sha256').update(key).digest('hex');
export const namespace = (owner: string) => 'tasks_' + hash(owner).slice(0, 20);
export const dialogId = (owner: string) => 'tasks-' + hash(owner).slice(0, 20) + '-dialog';
export const toolNames = ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task'];
export const jobs = (log: string) => ({
    type: 'local' as const, command: [process.execPath, join(repo, 'polyfills/tasks/codex/test/fixture-tasks-server.mjs')],
    environment: { FIXTURE_LOG: log, FIXTURE_TASK_MS: '25' }
});
export function install(dir: string, owner: string, source: string, families: string[]) {
    const root = join(dir, owner);
    mkdirSync(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: owner, version: '1.0.0', main: './own.mjs' }));
    writeFileSync(join(root, 'own.mjs'), source);
    for (const family of families) execFileSync(process.execPath, [
        join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', root, '--host', 'opencode', family
    ]);
    return root;
}

// The plugin and its notices use the same entry and pinned esbuild.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

execFileSync(process.execPath, [
    '../../../tools/bundle-notices.mjs', '.', '--esbuild-from', '../codex',
    '--plugin', 'plugin', '--entry', 'src/main.ts', '--bundle', 'dist/server.mjs',
    ...process.argv.slice(2)
], { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit' });

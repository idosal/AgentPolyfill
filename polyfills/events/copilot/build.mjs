// Build the standalone Copilot extension and the two portable modules.
// Pass an output directory to place all three modules there.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const options = {
    absWorkingDir: root,
    outExtension: { '.js': '.mjs' },
    platform: 'node',
    format: 'esm',
    // Copilot 1.0.115 runs extensions on its own Node 24; Node 22 is what the tests run on.
    target: 'node22',
    bundle: true,
    minify: true,
    sourcemap: false,
    external: ['@github/copilot-sdk', '@github/copilot-sdk/*', '@microsoft/copilot-sdk', '@microsoft/copilot-sdk/*'],
    // Bundled CommonJS dependencies (cross-spawn) still require Node builtins.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
};
await build({ ...options, entryPoints: { extension: 'src/extension.ts' },
    outdir: process.argv[2] || resolve(root, 'plugin/extensions/mcp-events') });
await build({ ...options, entryPoints: { bundle: 'src/bundled.ts', choice: 'src/choice-cli.ts' },
    outdir: process.argv[2] || resolve(root, 'dist') });

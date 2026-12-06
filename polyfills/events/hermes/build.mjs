// Bundles the helper, with the shared Events client (../core), into plugin/dist/helper.mjs,
// and writes plugin/dist/words.json (the tools and the system-prompt paragraph, which the
// Python half registers before the helper runs). The installed plugin folder then runs on
// its own, with no node_modules and nothing outside it. plugin/dist/ is committed;
// test/plugin-test.ts fails when it is stale.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const check = process.argv.includes('--check');
const outputDir = process.argv.slice(2).find(arg => arg !== '--check');
const plugin = join(root, 'plugin');
const out = outputDir ? resolve(outputDir) : join(plugin, 'dist');
const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/helper.ts'],
    outfile: join(out, 'helper.mjs'),
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    bundle: true,
    minify: true,
    sourcemap: false,
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'info'
});
const words = await import(pathToFileURL(join(root, 'src', 'words.ts')).href);
const { WAKE_HEADER } = await import(pathToFileURL(join(root, 'src', 'session.ts')).href);
function emit(file, bytes) {
    if (!check) writeFileSync(file, bytes);
    else if (!existsSync(file) || !readFileSync(file).equals(Buffer.from(bytes))) {
        throw new Error(`${file} is stale: run npm run build`);
    }
}
if (!check) mkdirSync(out, { recursive: true });
emit(join(out, 'helper.mjs'), result.outputFiles[0].contents);
emit(join(out, 'words.json'), JSON.stringify({ version: words.HERMES.client.version, tools: words.TOOLS, instructions: words.INSTRUCTIONS, wakeHeader: WAKE_HEADER }, null, 2) + '\n');
// A separate output directory builds only the helper and words for comparison.
if (!outputDir) {
    for (const name of ['_helper.py', '_servers.py', '_bundle_kit.py', '_bundle_choice.py']) {
        emit(join(plugin, name), readFileSync(join(root, '../../../tools/hermes/shared', name)));
    }
    const manifestPath = join(root, 'bundle-manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const loader = JSON.parse(execFileSync('python3', ['-B', '-c',
        'from plugin._bundled import EVENTS\nimport json\nprint(json.dumps(EVENTS.python_register()))'
    ], { cwd: root, encoding: 'utf8' }));
    const entry = manifest.entry['runtime/__init__.py'];
    if (JSON.stringify(entry.pythonRegister) !== JSON.stringify(loader)) {
        entry.pythonRegister = loader;
        emit(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    }
}

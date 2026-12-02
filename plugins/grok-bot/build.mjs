// Builds the AgentPolyfill Grok Bot plugin from the repository's Grok forms of each polyfill.
// Run from the repository root: node plugins/grok-bot/build.mjs [--check]
//
//   dist/skills.mjs   Skills over MCP reader (polyfills/skills/muse), bundled
//   dist/tasks.mjs    MCP Tasks connector (polyfills/tasks/muse), bundled
//   dist/discovery.mjs   Server Cards and ARD discovery connector (polyfills/server-cards/grok-bot), bundled
//   dist/events.mjs   the Mac helper for MCP Events on servers that need a login (polyfills/events/grok-bot/mac), bundled;
//                     its Keychain module, @napi-rs/keyring, is the package's one dependency
//   THIRD_PARTY_LICENSES.txt, LICENSE   the notices for what the bundles carry
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const plugin = resolve(root, 'plugins/grok-bot');
const check = process.argv.includes('--check');
const { build } = createRequire(resolve(root, 'polyfills/skills/codex/package.json'))('esbuild');

function emit(out, text) {
    if (check) {
        if (readFileSync(out, 'utf8') !== text) throw Error('Rebuild ' + out);
    } else {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, text);
    }
}

for (const [name, dir, entry] of [
    ['skills', 'polyfills/skills/muse', 'src/reference.ts'],
    ['tasks', 'polyfills/tasks/muse', 'src/tasks.ts'],
    ['discovery', 'polyfills/server-cards/grok-bot', 'src/server.ts'],
    ['events', 'polyfills/events/grok-bot', 'mac/cli.ts'],
]) {
    const built = await build({ absWorkingDir: resolve(root, dir), entryPoints: [entry], platform: 'node', target: 'node22',
        format: 'esm', bundle: true, minify: true, external: ['@napi-rs/*'], write: false, preserveSymlinks: true, legalComments: 'none',
        banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' } });
    emit(resolve(plugin, 'dist', name + '.mjs'), built.outputFiles[0].text);
}

// The bundles carry the same third-party code as the Muse Skills and Tasks servers, so they ship
// those servers' notices; the Mac helper carries what the Events bridge does. The discovery connector
// bundles only this repository's code.
const notices = [['Skills over MCP (dist/skills.mjs)', 'polyfills/skills/muse/plugin/THIRD_PARTY_LICENSES.txt'], ['MCP Tasks (dist/tasks.mjs)', 'polyfills/tasks/muse/plugin/THIRD_PARTY_LICENSES.txt'],
    ['MCP Events on this Mac (dist/events.mjs)', 'polyfills/events/grok-bot/THIRD_PARTY_LICENSES.txt']]
    .map(([title, file]) => `${'='.repeat(72)}\n${title}\n${'='.repeat(72)}\n\n${readFileSync(resolve(root, file), 'utf8')}`).join('\n');
emit(resolve(plugin, 'THIRD_PARTY_LICENSES.txt'), notices);
emit(resolve(plugin, 'LICENSE'), readFileSync(resolve(root, 'LICENSE'), 'utf8'));

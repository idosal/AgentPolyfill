// Builds plugin/dist/server.mjs for ard-discovery, the same way as
// mcp-server-cards' Codex form (../../server-cards/codex/build.mjs), whose
// build code this uses.
//
//   node build.mjs             build the full plugin and the copy under bundle/
//   node build.mjs --check     check both outputs against the sources
//   node build.mjs --out DIR   build server.mjs into DIR instead (test/bundle.test.ts)
//   node build.mjs --tests     build the tests into test/.build, run by `npm test`; the
//                              tests run against the committed plugin/dist/server.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import { bundle, main } from '../../server-cards/codex/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const version = JSON.parse(readFileSync(join(here, 'plugin/.codex-plugin/plugin.json'), 'utf8')).version

await main({
  esbuild,
  root: here,
  entry: 'src/main.ts',
  name: 'ard-discovery',
  version,
  ruleTests: [
    // ARD's registry client rules, from the Claude Code form.
    '../claude-code/mod/tests/registry.test.ts',
    // This plugin carries the Server Cards core too, so its rules run here as well.
    ...['card', 'configure', 'discover', 'format', 'offer'].map(n => `../../server-cards/claude-code/mod/tests/${n}.test.ts`),
  ],
})

if (!process.argv.includes('--tests') && !process.argv.includes('--out')) {
  const name = 'mcp-ard-codex'
  const helper = await bundle({ esbuild, root: here, entry: 'src/bundled.ts', name, version })
  const marker = JSON.stringify({ name, version, type: 'module' }, null, 2) + '\n'
  for (const [file, expected] of [['helper.js', helper], ['package.json', marker]]) {
    const target = join(here, 'bundle', file)
    if (process.argv.includes('--check')) {
      if (readFileSync(target, 'utf8') !== expected) throw Error(`bundle/${file} is stale. Run: npm run build`)
      console.log(`bundle/${file} is up to date`)
    } else {
      writeFileSync(target, expected)
    }
  }
}

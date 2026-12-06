// Builds plugin/dist/server.mjs for ard-discovery's Copilot form, the same way as mcp-server-cards'
// Codex form (../../server-cards/codex/build.mjs), whose build code this uses.
//
//   node build.mjs             build the full plugin and the copy under bundle/
//   node build.mjs --check     check the full plugin and both bundled entry points against their sources
//   node build.mjs --out DIR   build server.mjs into DIR instead
//   node build.mjs --tests     build the tests into test/.build, run by `npm test`; the
//                              tests run against the committed plugin/dist/server.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import { bundle, main } from '../../server-cards/codex/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))

await main({
  esbuild,
  root: here,
  entry: 'src/main.ts',
  name: 'ard-discovery',
  host: 'GitHub Copilot CLI',
  version: JSON.parse(readFileSync(join(here, 'plugin/plugin.json'), 'utf8')).version,
  ruleTests: [
    // ARD's registry client rules, from the Claude Code form.
    '../claude-code/mod/tests/registry.test.ts',
    // This plugin carries the Server Cards core too, so its rules run here as well.
    ...['card', 'configure', 'discover', 'format', 'offer'].map(n => `../../server-cards/claude-code/mod/tests/${n}.test.ts`),
  ],
})

if (!process.argv.includes('--tests') && !process.argv.includes('--out')) {
  const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))
  const name = 'mcp-ard-copilot'
  const buildCopy = entry => bundle({ esbuild, root: here, name, version, host: 'GitHub Copilot CLI', entry })
  const outputs = [
    ['server.mjs', await buildCopy('src/bundled.ts')],
    ['choice.mjs', await buildCopy('src/choice.ts')],
    ['release.json', JSON.stringify({ extension: name, host: 'copilot', version }, null, 2) + '\n'],
  ]
  for (const [file, content] of outputs) {
    const target = join(here, 'bundle', file)
    if (process.argv.includes('--check')) {
      if (readFileSync(target, 'utf8') !== content) throw Error('bundle/' + file + ' is stale. Run npm run build.')
      console.log('bundle/' + file + ' is up to date')
    } else writeFileSync(target, content)
  }
}

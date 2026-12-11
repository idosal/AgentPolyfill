// Builds plugin/dist/server.mjs for mcp-server-cards' Copilot form, with the build code of its
// Codex form (../codex/build.mjs), which the ARD plugins use too.
//
//   node build.mjs             build the full plugin and the copy in bundle/
//   node build.mjs --check     check the full plugin and the copy against their sources
//   node build.mjs --out DIR   build server.mjs into DIR instead (test/bundle.test.ts)
//   node build.mjs --tests     build the tests into test/.build, run by `npm test`; the
//                              tests run against the committed plugin/dist/server.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import { bundle, main } from '../codex/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))

await main({
  esbuild,
  root: here,
  entry: 'src/main.ts',
  name: 'mcp-server-cards',
  host: 'GitHub Copilot CLI',
  version: JSON.parse(readFileSync(join(here, 'plugin/plugin.json'), 'utf8')).version,
  // The Claude Code form's rule tests, run here against this bundle.
  ruleTests: ['card', 'configure', 'discover', 'format', 'offer'].map(n => `../claude-code/mod/tests/${n}.test.ts`),
})

if (!process.argv.includes('--tests') && !process.argv.includes('--out')) {
  const version = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version
  const name = 'mcp-cards-copilot'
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

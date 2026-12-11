// --copy builds only the files shipped in the owner's plugin. --check compares
// both launchers with their sources. --out and --tests use the full form's build.

import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { museMain } from '../../server-cards/muse/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)

if (!args.includes('--copy')) await museMain({
  root: here,
  codexRoot: resolve(here, '../codex'),
  entry: 'src/main.ts',
  name: 'ard-discovery',
  version: JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version,
})

if (!args.includes('--tests') && !args.includes('--out')) {
  const { build } = createRequire(resolve(here, '../../skills/codex/package.json'))('esbuild')
  const { outputFiles } = await build({
    absWorkingDir: here, entryPoints: ['src/bundled.ts'], bundle: true, write: false,
    platform: 'node', format: 'esm', target: 'node22', minify: true, tsconfig: 'tsconfig.json',
  })
  const file = join(here, 'bundle/ard-bundle.mjs')
  if (args.includes('--check')) {
    if (!readFileSync(file).equals(outputFiles[0].contents)) throw Error('Run node build.mjs --copy to rebuild ' + file)
    console.log('bundle/ard-bundle.mjs is up to date')
  } else {
    writeFileSync(file, outputFiles[0].contents)
  }
}

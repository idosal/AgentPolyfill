import * as esbuild from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCards } from '../../../tools/hermes/build-cards.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
await buildCards(esbuild, root, false)

if (!process.argv.includes('--tests')) {
  const bundle = join(root, 'bundle')
  const check = process.argv.includes('--check')
  if (!check) mkdirSync(bundle, { recursive: true })

  function asset(name, bytes) {
    const path = join(bundle, name)
    if (!check) writeFileSync(path, bytes)
    else if (!readFileSync(path).equals(Buffer.from(bytes))) throw new Error(`${path} is stale; run npm run build`)
  }

  const built = await esbuild.build({
    absWorkingDir: root, entryPoints: ['src/bundled.ts'], bundle: true, platform: 'node',
    format: 'esm', target: 'node20', write: false, legalComments: 'none', logLevel: 'error',
  })
  asset('describe.mjs', built.outputFiles[0].contents)
  asset('__init__.py', readFileSync(join(root, 'src/bundled.py')))
  for (const name of ['_bundle_choice.py', '_bundle_kit.py', '_servers.py', '_portable.py']) {
    const source = name === '_portable.py' ? '../../events/hermes/plugin' : '../../../tools/hermes/shared'
    asset(name, readFileSync(resolve(root, source, name)))
  }
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  asset('version.json', JSON.stringify({ name: 'mcp-cards-hermes', version }, null, 2) + '\n')
  console.log(check ? 'Server Cards copy matches its sources' : 'Built the Server Cards copy')
}

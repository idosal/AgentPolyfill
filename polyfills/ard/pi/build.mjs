import * as esbuild from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { main } from '../../server-cards/pi/build.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
await main({ esbuild, root, ruleTests: [
  '../claude-code/mod/tests/registry.test.ts',
  '../../server-cards/pi/test/adapter.test.ts',
  '../../server-cards/pi/test/network.test.ts',
  ...['card', 'configure', 'discover', 'format', 'offer'].map(n => `../../server-cards/claude-code/mod/tests/${n}.test.ts`),
] })

if (!process.argv.includes('--tests')) {
  const outAt = process.argv.indexOf('--out')
  const folder = outAt < 0 ? join(root, 'bundle') : resolve(process.argv[outAt + 1])
  const { version } = JSON.parse(readFileSync(join(root, 'extension/package.json'), 'utf8'))
  await esbuild.build({
    absWorkingDir: resolve(root, '../../..'), entryPoints: [join(root, 'src/bundled.ts')],
    outfile: join(folder, 'bundled.js'), bundle: true, format: 'esm', platform: 'node', target: 'node22',
    external: ['@earendil-works/*'], legalComments: 'none', tsconfig: join(root, 'tsconfig.json'),
  })
  writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-ard-pi', version }) + '\n')
}

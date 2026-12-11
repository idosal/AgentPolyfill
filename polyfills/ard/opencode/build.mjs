// The installed full plugin and the two modules carried by an owning plugin build independently.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const check = process.argv.includes('--check')
const kit = resolve(root, '../../events/opencode/src/bundle-kit')

// The kit shares its settings reader between the server election and the terminal question.
// Bind both to ARD's fixed-ask reader only when building the copy.
const fixedAsk = entry => ({
  name: 'ard-fixed-ask',
  setup(build) {
    let bound = false
    build.onResolve({ filter: /^\.\/settings\.ts$/ }, args => {
      if (args.importer === resolve(kit, entry)) {
        bound = true
        return { path: resolve(root, 'src/bundle-settings.ts') }
      }
    })
    build.onEnd(() => {
      if (!bound) return { errors: [{ text: 'ARD requires its fixed-ask settings reader in each copy entry.' }] }
    })
  },
})

const entries = [
  ['plugin/server.js', 'src/plugin.ts'],
  ['bundle/bundled.mjs', 'src/bundles.ts', 'server.ts'],
  ['bundle/terminal.mjs', 'src/terminal.ts', 'terminal.ts'],
]
for (const [file, entry, consumer] of entries) {
  const out = resolve(root, file)
  const result = await build({
    absWorkingDir: root, entryPoints: [entry], outfile: out, write: !check,
    platform: 'node', format: 'esm', target: 'node20', bundle: true,
    minify: true, sourcemap: false, legalComments: 'none',
    banner: { js: 'import { createRequire as __agentpolyfillRequire } from "node:module"; const require = __agentpolyfillRequire(import.meta.url);' },
    plugins: consumer ? [fixedAsk(consumer)] : [],
    logLevel: check ? 'silent' : 'info',
  })
  if (check) {
    if (result.outputFiles[0].text !== readFileSync(out, 'utf8')) throw Error(file + ' is stale: run npm run build')
    console.log(file + ' is up to date')
  }
}

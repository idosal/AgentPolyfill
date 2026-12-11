import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const events = resolve(root, '../../events/claude-code')
const { build } = createRequire(join(events, 'package.json'))('esbuild')
const check = process.argv.includes('--check')
const flags = check ? ['--check'] : []
execFileSync(process.execPath, [join(events, 'build.mjs'), '--kit', join(root, 'src/hooks/kit'), ...flags], { stdio: 'inherit' })

function output(file, bytes) {
  const path = join(root, file)
  if (existsSync(path) && readFileSync(path).equals(Buffer.from(bytes))) return
  if (check) throw Error(file + ' is missing or out of date. Run node build.mjs.')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

const { outputFiles } = await build({
  absWorkingDir: root, entryPoints: ['src/claims.ts', 'src/scoped.ts'], outdir: 'bundle/dist',
  platform: 'node', target: 'node20', format: 'esm',
  // The coordinator and the installed hook share the same fixed-ask parser.
  plugins: [{ name: 'ard-settings', setup(builder) {
    builder.onResolve({ filter: /^\.\.\/hook-policy\.ts$/ }, ({ importer }) => {
      if (importer === join(events, 'src/kit/claims.ts')) return { path: join(root, 'src/policy.ts') }
    })
  } }],
  tsconfigRaw: {}, bundle: true, write: false,
})
for (const file of outputFiles) output(relative(root, file.path), file.contents)
const policy = await build({ absWorkingDir: root, entryPoints: ['src/policy.ts'], platform: 'neutral',
  target: 'es2022', format: 'esm', bundle: true, write: false })
output('bundle/hooks/kit/policy.js', policy.outputFiles[0].contents)
const { version } = JSON.parse(readFileSync(join(root, 'mod/.claude-plugin/plugin.json')))
output('bundle/dist/package.json', JSON.stringify({ type: 'module', name: 'mcp-ard-claude-code', version }, null, 2) + '\n')
output('LICENSE', readFileSync(resolve(root, '../../../LICENSE')))
execFileSync(process.execPath, [resolve(root, '../../../tools/bundle-notices.mjs'), root, '--esbuild-from', events,
  '--plugin', 'bundle', '--entry', 'src/claims.ts', '--entry', 'src/scoped.ts', '--bundle', 'dist/', ...flags], { stdio: 'inherit' })

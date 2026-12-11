// Materialize the hook tree Claude loads and stamp only this adapter's manifest.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const events = resolve(root, '../../events/claude-code')
const check = process.argv.includes('--check')
const flags = check ? ['--check'] : []
const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
const read = path => readFileSync(join(root, path))
function output(path, bytes) {
  const dest = join(root, path)
  if (existsSync(dest) && readFileSync(dest).equals(Buffer.from(bytes))) return
  if (check) throw Error(path + ' is stale. Run node build.mjs.')
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, bytes)
}

node(join(events, 'build.mjs'), '--kit', join(root, 'bundle/hooks/kit'), ...flags)
const hooks = new Set()
for (const dir of ['mod/hooks', 'src/hooks']) {
  for (const file of readdirSync(join(root, dir)).filter(f => /\.tsx?$/.test(f))) hooks.add(file)
}
for (const file of [...hooks].sort()) {
  const source = existsSync(join(root, 'src/hooks', file)) ? 'src/hooks' : 'mod/hooks'
  output('bundle/hooks/' + file, read(source + '/' + file))
}
output('bundle/types/index.d.ts', read('mod/types/index.d.ts'))
const { build } = createRequire(join(events, 'package.json'))('esbuild')
const compiled = await build({ absWorkingDir: root, entryPoints: ['src/claims.ts'], target: 'node20',
  platform: 'node', format: 'esm', bundle: true, write: false, minify: true })
output('bundle/dist/claims.js', compiled.outputFiles[0].contents)
const { version } = JSON.parse(read('mod/.claude-plugin/plugin.json'))
output('bundle/hooks/release.ts', 'export const version = ' + JSON.stringify(version) + '\n')
hooks.add('release.ts')
const json = value => JSON.stringify(value, null, 2) + '\n'
output('bundle/dist/package.json', json({ type: 'module', name: 'mcp-apps-claude-code', version }))
output('LICENSE', readFileSync(resolve(root, '../../../LICENSE')))
node('../../../tools/bundle-notices.mjs', root, '--esbuild-from', events, '--plugin', 'bundle',
  '--entry', 'src/claims.ts', '--bundle', 'dist/claims.js', ...flags)

const files = []
function include(from, to) {
  files.push({ from, to, sha256: createHash('sha256').update(read(from)).digest('hex') })
}
const kit = ['bundle.ts', 'discovery.ts', 'host.ts', 'layout.ts', 'policy.js', 'policy.d.ts']
for (const file of [...[...hooks].sort().map(f => 'hooks/' + f), ...kit.map(f => 'hooks/kit/' + f),
  'types/index.d.ts', 'dist/claims.js', 'dist/package.json', 'README.md', 'THIRD_PARTY_LICENSES.txt']) {
  include('bundle/' + file, file)
}
include('LICENSE', 'LICENSE')
include('THIRD_PARTY_LICENSES.txt', 'helper/THIRD_PARTY_LICENSES.txt')
// Preserve a release's published digests when rebuilding the same version.
const old = existsSync(join(root, 'bundle-manifest.json')) ? JSON.parse(read('bundle-manifest.json')).files : []
for (const key of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64']) {
  const suffix = key === 'win32-x64' ? '.exe' : ''
  const url = `https://github.com/idosal/AgentPolyfill/releases/download/mcp-apps-cli-v${version}/mcp-apps-cli-helper-${key}${suffix}`
  const published = old.find(file => file.url === url && /^[a-f0-9]{64}$/.test(file.sha256) && Number.isSafeInteger(file.size) && file.size > 0)
  files.push({ url, to: `helper/bin/${key}/mcp-apps-cli-helper${suffix}`, sha256: published?.sha256 ?? null, size: published?.size ?? 1, mode: '755' })
}
output('bundle-manifest.json', json({ extension: 'apps', host: 'claude-code', version, folder: 'vendor/apps', files,
  entry: { claudeHook: { file: '{folder}/hooks/apps-bundled.tsx', export: 'register', as: 'apps', hooks: 'registerHooks', plugins: 'sessionPlugins' } },
  settings: { ask: false } }))

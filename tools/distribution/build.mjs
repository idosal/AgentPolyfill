// Run at the source checkout root with Node 22, npm, Bun, Python and Muse.
import {execFileSync} from 'node:child_process'
import {chmodSync, copyFileSync, existsSync, globSync, lstatSync, mkdirSync, rmSync} from 'node:fs'
import {dirname} from 'node:path'
import {outputs, verifyPaths} from './outputs.mjs'

const run = (command, args, cwd = '.') => execFileSync(command, args, {cwd, stdio: 'inherit'})
const node = (file, cwd, ...args) => run(process.execPath, [file, ...args], cwd)
const paths = outputs()
const tracked = execFileSync('git', ['ls-files', '--', ...paths], {encoding:'utf8'})
if (tracked) throw Error('Build from the source branch. This checkout already ships ' + tracked.split('\n')[0])
// Never remove or regenerate a file through a linked parent directory.
const parents = new Set()
for (const file of paths) {
  for (let dir = dirname(file); dir !== '.'; dir = dirname(dir)) parents.add(dir)
}
for (const dir of parents) {
  const parent = lstatSync(dir, {throwIfNoEntry:false})
  if (parent && !parent.isDirectory()) throw Error('Unsafe distribution directory ' + dir)
}
const adapters = globSync('polyfills/*/*/build.mjs').map(p => dirname(p)).sort()
const helper = 'polyfills/apps/claude-code/mod/helper'
if (process.argv.includes('--install')) {
  const packages = [...adapters, ...globSync('polyfills/*/core/package-lock.json').map(p => dirname(p)),
    helper, 'polyfills/apps/imessage', 'polyfills/skills/grok-bot/owner-login', 'polyfills/events/muse']
  for (const dir of new Set(packages)) {
    if (!existsSync(dir + '/package-lock.json')) continue
    if (lstatSync(dir + '/node_modules', {throwIfNoEntry:false})?.isSymbolicLink())
      throw Error('Refusing to replace linked dependencies in ' + dir)
    run('npm', ['ci', '--ignore-scripts', '--no-fund', '--no-audit'], dir)
  }
}

// Clean only known outputs. A successful build must produce every one again.
for (const path of paths) {
  mkdirSync(dirname(path), {recursive:true})
  rmSync(path, {force:true})
}
for (const spec of globSync('polyfills/*/*/bundle-spec.json')) {
  const dest = dirname(spec) + '/bundle-manifest.json'
  if (!paths.includes(dest)) throw Error('Register ' + dest + ' in .gitignore')
  copyFileSync(spec, dest)
}

// The Claude hook kit and the browser host are inputs to other adapters.
const hooks = 'polyfills/events/claude-code'
node('build.mjs', hooks)
run('npm', ['run', 'build'], helper)
for (const adapter of adapters) {
  if (adapter === hooks || adapter === 'polyfills/events/grok-bot') continue
  console.log('Building ' + adapter)
  node('build.mjs', adapter)
}
node('build-host.mjs', 'polyfills/apps/imessage')
node('tools/cursor/build.mjs')
node('tools/muse-grok/build.mjs')
await import('./notices.mjs')
node('plugins/grok-bot/build.mjs')

for (const path of paths) {
  if (/\/(?:events|skills|files|tasks)\/(?:codex|claude-code)\/(?:plugin\/dist|mod\/dist|bundle)\/helper\.js$/.test(path)
    || /\/(?:events|skills)\/hermes\/plugin\/dist\/helper\.mjs$/.test(path)
    || path === 'polyfills/events/t3/plugin/dist/server.js') chmodSync(path, 0o755)
}
node('tools/bundle-manifest.mjs')
node('tools/muse-grok/marketplace.mjs')
verifyPaths(paths)
console.log('Built ' + paths.length + ' distribution files.')

import {execFileSync} from 'node:child_process'
import {readFileSync, globSync, statSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {outputs, verifyPaths} from './outputs.mjs'

const json = file => JSON.parse(readFileSync(file, 'utf8'))
const paths = outputs()
verifyPaths(paths)
execFileSync(process.execPath, ['tools/bundle-manifest.mjs', '--check'], {stdio:'inherit'})
for (const path of json('package.json').pi.extensions) {
  if (!statSync(path).isFile()) throw Error('Missing Pi extension ' + path)
}
for (const file of globSync('polyfills/*/opencode/plugin/package.json')) {
  const entry = json(file).main
  if (!entry || !statSync(join(dirname(file), entry)).isFile()) throw Error('Missing OpenCode entry in ' + file)
}
// A valid smaller release can still break a user's saved install command.
// Compare public entry points with what existing installations actually use.
function installationEntries(files, read) {
  const entries = new Set()
  for (const path of read('package.json').pi.extensions) entries.add('Pi ' + path)
  for (const file of files) {
    if (/^polyfills\/[^/]+\/opencode\/plugin\/package\.json$/.test(file)) {
      const {name, main} = read(file)
      entries.add([file, name, main].join(' '))
    }
    if (/^polyfills\/[^/]+\/(?:[^/]+\/bundle-manifest\.json|hermes\/plugin\/plugin\.yaml)$/.test(file)
        || file === 'examples/plugin-with-polyfill/add-polyfill.cjs') entries.add(file)
    if (!marketplaces.includes(file)) continue
    const catalog = read(file)
    for (const plugin of catalog.plugins) {
      const source = plugin.source ?? plugin.install?.source
      const local = typeof source === 'string' ? source : source?.source === 'local' && source.path
      const path = local ? join(catalog.metadata?.pluginRoot ?? '', local) : ''
      if (path && read === json && !statSync(path).isDirectory()) throw Error('Missing plugin ' + path)
      entries.add([file, plugin.name, path].join(' '))
    }
  }
  return entries
}
const marketplaces = ['.agents/plugins/marketplace.json', '.github/plugin/marketplace.json',
  '.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json', 'muse-marketplace.json']
const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trimEnd()
const installed = installationEntries(git('ls-files').split('\n'), json)
if (process.argv.includes('--upgrade')) {
  const previous = installationEntries(git('ls-tree', '-r', '--name-only', 'origin/main').split('\n'),
    file => JSON.parse(git('show', 'origin/main:' + file)))
  for (const entry of previous) {
    if (!installed.has(entry)) throw Error('Removed Git install entry: ' + entry)
  }
  console.log('Preserved ' + previous.size + ' existing Git install entries.')
}
const manifests = paths.filter(p => p.endsWith('/bundle-manifest.json'))
const specs = new Set(globSync('polyfills/*/*/bundle-spec.json'))
for (const path of manifests) {
  const manifest = json(path)
  if (path !== 'polyfills/' + manifest.extension + '/' + manifest.host + '/bundle-manifest.json' || !manifest.files.length)
    throw Error('Incomplete distribution manifest ' + path)
  // The Apps and Cursor builders generate complete manifests directly.
  if (!specs.delete(join(dirname(path), 'bundle-spec.json')) && manifest.extension !== 'apps' && manifest.host !== 'cursor')
    throw Error('Missing bundle spec for ' + path)
  for (const asset of manifest.files) {
    if (asset.url && !asset.sha256 && process.argv.includes('--release')) throw Error('Unpublished helper ' + asset.url)
  }
}
if (specs.size) throw Error('Missing installer manifests for ' + [...specs].join(', '))
console.log('Verified ' + manifests.length + ' manifests and Git installation paths.')

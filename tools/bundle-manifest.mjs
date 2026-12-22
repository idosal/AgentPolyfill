#!/usr/bin/env node
// Stamps checkout files and validates release entries in each bundle-manifest.json.
//
//   node tools/bundle-manifest.mjs           writes the hashes
//   node tools/bundle-manifest.mjs --check   fails if a hash is missing or stale
//
// Either way it stops on a manifest whose `settings` block is not in the shape the setup command reads,
// and on a Copilot marketplace that lists another version than the plugin's own.
//
// A plugin author's setup command (examples/plugin-with-polyfill/add-polyfill.cjs)
// refuses a copied file whose bytes do not match its manifest entry. Run this
// after rebuilding an adapter whose files a manifest lists.

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')

/** Every polyfills/<extension>/<host>/bundle-manifest.json. */
function manifests() {
  const found = []
  const base = join(root, 'polyfills')
  for (const extension of readdirSync(base)) {
    const dir = join(base, extension)
    if (!statSync(dir).isDirectory()) continue
    for (const host of readdirSync(dir)) {
      const file = join(dir, host, 'bundle-manifest.json')
      if (statSync(file, { throwIfNoEntry: false })?.isFile()) found.push(file)
    }
  }
  return found.sort()
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

// Release assets are stamped by their publisher. Only the manifest is available here.
function checkReleaseFile({ url, from, to, size, sha256 }, where) {
  if (from !== undefined) throw Error(`${where}: a bundle file must have either url or from`)
  let address
  if (typeof url === 'string' && /^https?:\/\/[^/\\?#\s]/i.test(url) && !/[\\\s\x00-\x1f\x7f]/.test(url)) {
    try { address = new URL(url) } catch { /* report the manifest below */ }
  }
  if (!address || !(address.protocol === 'https:' || address.protocol === 'http:' &&
      (address.hostname === 'localhost' || address.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(address.hostname)))) {
    throw Error(`${where}: url must be absolute and use HTTPS, or HTTP on loopback`)
  }
  if (address.username || address.password) throw Error(`${where}: use a URL without credentials`)
  const name = typeof to === 'string' && to.replace(/^(?:\.\/)+/, '')
  if (!name || /[\\:%?#\x00-\x1f\x7f]/.test(name) || name.split('/').some(part => !part || ['.', '..', '.git'].includes(part.toLowerCase())) ||
      ['.add-polyfill-files.json', 'bundle.json'].includes(name.split('/')[0].toLowerCase())) throw Error(`${where}: invalid files.to`)
  if (!Number.isInteger(size) || size < 1 || size > 67108864) throw Error(`${where}: size must be a whole number from 1 to 67108864`)
  if (sha256 !== null && (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256))) throw Error(`${where}: sha256 must be null or 64 hex digits`)
}

/**
 * The optional `settings` block: the default answer of a copy and the lists its author declares.
 * The setup command reads the block by the same rules and refuses a manifest that breaks one.
 */
function checkSettings(settings, where) {
  if (settings === undefined) return
  const fail = (what) => { throw Error(`${where}: settings${what}`) }
  const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  const distinct = (list) => Array.isArray(list) && new Set(list).size === list.length
  if (!plain(settings)) fail(' must be an object')
  for (const key of Object.keys(settings)) if (!['ask', 'fixed', 'lists', 'required', 'requiredAny'].includes(key)) fail(` has an unknown key "${key}"`)
  if (settings.ask !== undefined && typeof settings.ask !== 'boolean') fail('.ask must be true or false')
  if (settings.fixed !== undefined && !(distinct(settings.fixed) && settings.fixed.every((key) => key === 'ask'))) fail('.fixed can list only "ask"')
  const lists = settings.lists ?? {}
  if (!plain(lists)) fail('.lists must be an object')
  for (const [name, list] of Object.entries(lists)) {
    if (!['origins', 'registries', 'relays'].includes(name)) fail(`.lists has an unknown list "${name}"`)
    if (!plain(list) || Object.keys(list).some((key) => !['max', 'kind'].includes(key))) fail(`.lists.${name} takes max and kind`)
    if (!Number.isInteger(list.max) || list.max < 1 || list.max > 64) fail(`.lists.${name}.max must be a whole number from 1 to 64`)
    if (!['origin', 'url'].includes(list.kind)) fail(`.lists.${name}.kind must be "origin" or "url"`)
  }
  if (settings.required !== undefined && !(distinct(settings.required) && settings.required.every((key) => Object.hasOwn(lists, key)))) {
    fail('.required can name only the lists in settings.lists')
  }
  // requiredAny names lists of which one entry in any is enough for the copy to do something.
  const any = settings.requiredAny
  if (any !== undefined && !(distinct(any) && any.length > 1 && any.every((key) => Object.hasOwn(lists, key)))) {
    fail('.requiredAny names two or more of the lists in settings.lists')
  }
  if (any !== undefined && settings.required?.length) fail(' takes required or requiredAny, not both')
  if (settings.fixed?.includes('ask') && settings.ask !== true) fail('.ask must be true when settings.fixed names ask')
}

/**
 * A copy says its version in up to three places: the manifest, the arguments its launcher starts with
 * (--tasks=0.1.6) and a JSON file it brings along. A copy in which they differ may not start.
 */
function checkVersion({ version, entry, files }, adapter, where) {
  const fail = (what, other) => { throw Error(`${where}: version is ${version}, but ${what} says ${other}`) }
  for (const [argument, other] of JSON.stringify(entry ?? {}).matchAll(/--[a-z-]+=(\d+\.\d+\.\d+)(?![\d.])/g)) if (other !== version) fail(argument, other)
  for (const { from } of files) {
    if (!/(?:^|\/)(?:version|release)\.json$/.test(from ?? '')) continue
    const other = JSON.parse(readFileSync(resolve(adapter, from), 'utf8')).version
    if (other !== undefined && other !== version) fail(from, other)
  }
}

/** Copilot updates an installed plugin by the version its marketplace lists, so that version must be the plugin's own. */
function checkListing(listing) {
  if (!statSync(join(root, listing), { throwIfNoEntry: false })) return
  for (const { name, version, source } of JSON.parse(readFileSync(join(root, listing), 'utf8')).plugins) {
    const own = JSON.parse(readFileSync(join(root, source, 'plugin.json'), 'utf8')).version
    if (own !== version) throw Error(`${listing}: ${name} is listed as ${version}, but its plugin.json says ${own}`)
  }
}

checkListing('.github/plugin/marketplace.json')

const stale = []
const unpublished = new Set()
let files = 0

for (const file of manifests()) {
  const text = readFileSync(file, 'utf8')
  const manifest = JSON.parse(text)
  const adapter = dirname(file)
  const where = relative(root, file)
  checkSettings(manifest.settings, where)
  let changed = false
  for (const entry of manifest.files) {
    if (entry.mode !== undefined && entry.mode !== '755') throw Error(`${where}: mode can only be "755"`)
    if (Object.hasOwn(entry, 'url')) {
      checkReleaseFile(entry, where)
      if (entry.sha256 === null) unpublished.add(where)
      continue
    }
    const source = resolve(adapter, entry.from)
    if (source !== adapter && !source.startsWith(adapter + sep)) throw Error(`${where}: ${entry.from} is outside its adapter`)
    const hash = sha256(source)
    files++
    if (entry.sha256 === hash) continue
    stale.push(`${where}: ${entry.from}`)
    entry.sha256 = hash
    changed = true
  }
  checkVersion(manifest, adapter, where)
  if (changed && !check) {
    // One entry per line when the manifest already is, and the file's own indentation otherwise.
    const indent = /^( +|\t)"/m.exec(text)?.[1] ?? '  '
    const compact = /^\s*\{ "from"/m.test(text)
    let out = JSON.stringify(manifest, null, indent)
    if (compact) {
      out = out.replace(/\{\s*"from": ("(?:[^"\\]|\\.)*"),\s*"to": ("(?:[^"\\]|\\.)*"),\s*"sha256": ("[0-9a-f]{64}")\s*\}/g, '{ "from": $1, "to": $2, "sha256": $3 }')
    }
    writeFileSync(file, out + '\n')
  }
}

if (check && stale.length) {
  console.error(`Stale or missing sha256 in:\n  ${stale.join('\n  ')}\nRun: node tools/bundle-manifest.mjs`)
  process.exitCode = 1
} else console.log(check ? `${files} files match their manifests.` : stale.length ? `Updated ${stale.length} of ${files} hashes.` : `${files} hashes were already current.`)
if (unpublished.size) console.log(`Waiting for release files in: ${[...unpublished].join(', ')}.`)

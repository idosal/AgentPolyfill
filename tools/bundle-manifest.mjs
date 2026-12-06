#!/usr/bin/env node
// Keeps the `sha256` of every file named in a `bundle-manifest.json` true.
//
//   node tools/bundle-manifest.mjs           writes the hashes
//   node tools/bundle-manifest.mjs --check   fails if a hash is missing or stale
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
const stale = []
let files = 0

for (const file of manifests()) {
  const text = readFileSync(file, 'utf8')
  const manifest = JSON.parse(text)
  const adapter = dirname(file)
  let changed = false
  for (const entry of manifest.files) {
    const source = resolve(adapter, entry.from)
    if (source !== adapter && !source.startsWith(adapter + sep)) throw Error(`${relative(root, file)}: ${entry.from} is outside its adapter`)
    const hash = sha256(source)
    files++
    if (entry.sha256 === hash) continue
    stale.push(`${relative(root, file)}: ${entry.from}`)
    entry.sha256 = hash
    changed = true
  }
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
  process.exit(1)
}
console.log(check ? `${files} files match their manifests.` : stale.length ? `Updated ${stale.length} of ${files} hashes.` : `${files} hashes were already current.`)

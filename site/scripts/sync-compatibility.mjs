// Run node site/scripts/sync-compatibility.mjs after adding a host or bundle.
import { readFileSync, writeFileSync } from 'node:fs'
import { markdownTable } from '../compatibility.data.js'

const file = new URL('../../README.md', import.meta.url)
const original = readFileSync(file, 'utf8')
const start = '<!-- compatibility:start -->'
const end = '<!-- compatibility:end -->'
const from = original.indexOf(start)
const to = original.indexOf(end)
if (from < 0 || to <= from) throw new Error('Missing compatibility markers in README.md')
const table = markdownTable('https://agentpolyfill.com/guide')
const updated = original.slice(0, from + start.length) + '\n\n' + table + '\n\n' + original.slice(to)
if (updated !== original) {
  if (process.argv.includes('--check')) throw new Error('Update README.md with node site/scripts/sync-compatibility.mjs')
  writeFileSync(file, updated)
}

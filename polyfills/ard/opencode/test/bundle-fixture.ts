import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repo = fileURLToPath(new URL('../../../../', import.meta.url))
export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
export const prefix = (owner: string) => 'ard_' + hash(owner).slice(0, 20) + '_'
export const answerFile = (data: string, owner: string) => join(data, 'opencode/mcp-ard/bundled/choices', hash(owner), 'answer')
export function answer(data: string, owner: string, value: 'on' | 'off') {
  const file = answerFile(data, owner)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, value + '\n')
}

export function install(root: string, owner: string, settings: object, families = ['ard'],
  source = `export default { id: ${JSON.stringify(owner)}, async setup() {} }`) {
  const dir = join(root, owner)
  mkdirSync(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: owner, version: '1.0.0', main: './own.mjs' }))
  writeFileSync(join(dir, 'own.mjs'), source)
  for (const family of families) execFileSync(process.execPath, [
    join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', dir, '--host', 'opencode', family,
  ])
  writeFileSync(join(dir, 'vendor/ard/bundle.json'), JSON.stringify(settings))
  return dir
}

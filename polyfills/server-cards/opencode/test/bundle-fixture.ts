// Install the manifest into a package with its own V2 server entry.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repo = fileURLToPath(new URL('../../../../', import.meta.url))
export const digest = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')
export const toolId = (owner: string) => 'cards_' + digest(owner).slice(0, 20) + '_discover_mcp_servers'

export function setup(dir: string, ...args: string[]) {
  return execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
    '--from', repo, '--plugin', dir, '--host', 'opencode', ...args], { encoding: 'utf8' })
}

export function install(root: string, owner: string, source = `export default { id: ${JSON.stringify(owner)}, async setup() {} }`, families = ['server-cards']) {
  const dir = join(root, owner)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: owner, version: '1.0.0', type: 'module', main: './own.mjs' }))
  writeFileSync(join(dir, 'own.mjs'), source)
  for (const family of families) setup(dir, family)
  return dir
}

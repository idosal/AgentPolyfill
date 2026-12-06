import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const adapter = fileURLToPath(new URL('../..', import.meta.url))
export function pack(root: string, name: string, settings: object, options: { version?: string; events?: boolean } = {}) {
  const dir = join(root, name)
  mkdirSync(dir)
  writeFileSync(join(dir, 'own.js'), 'export default () => {}\n')
  const extensions = ['./own.js']
  for (const source of [...(options.events ? [join(adapter, '../../events/pi')] : []), adapter]) {
    const manifest = JSON.parse(readFileSync(join(source, 'bundle-manifest.json'), 'utf8'))
    const folder = join(dir, manifest.folder)
    for (const file of manifest.files) {
      const path = join(folder, file.to)
      mkdirSync(dirname(path), { recursive: true })
      copyFileSync(join(source, file.from), path)
    }
    for (const op of manifest.entry.json) {
      assert.equal(op.file, 'package.json')
      assert.deepEqual(op.path, ['pi', 'extensions'])
      extensions.push(op.append.replace('{folder}', manifest.folder))
    }
    if (manifest.extension === 'ard') {
      writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings))
      if (options.version) writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-ard-pi', version: options.version }))
    }
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', pi: { extensions } }))
  return dir
}

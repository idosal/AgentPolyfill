import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { temp } from './pi-rpc.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
test('the installed Pi package names the bundled extension', () => {
  assert.ok(readFileSync(join(ROOT, 'extension/dist/index.js')).length > 0)
      const pkg = JSON.parse(readFileSync(join(ROOT, 'extension/package.json'), 'utf8'))
      assert.deepEqual(pkg.pi, { extensions: ['./dist/index.js'] })
      assert.deepEqual(pkg.keywords, ['pi-package'])
      assert.equal(pkg.type, 'module')
})

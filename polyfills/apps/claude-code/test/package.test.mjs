import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { writeBundleAssets } from '../package/bundle-assets.mjs'

test('pack publishes the exact staged bytes, including the Windows suffix, and clears absent assets', t => {
  const dir = mkdtempSync(join(tmpdir(), 'apps-assets-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const stage = join(dir, 'plugin'), out = join(dir, 'release')
  mkdirSync(out)
  const template = JSON.parse(readFileSync(new URL('../bundle-manifest.json', import.meta.url)))
  const files = template.files.filter(f => f.url)
  assert.equal(files.length, 5)
  for (const file of files) {
    const src = join(stage, file.to)
    mkdirSync(dirname(src), { recursive: true })
    writeFileSync(src, Buffer.from(file.to))
  }
  function pack() {
    writeBundleAssets(structuredClone(template), stage, out, template.version)
    return JSON.parse(readFileSync(join(out, 'bundle-manifest.json'))).files.filter(f => f.url)
  }
  for (const file of pack()) {
    const key = file.to.split('/')[2], suffix = key === 'win32-x64' ? '.exe' : ''
    const name = 'mcp-apps-cli-helper-' + key + suffix
    assert.equal(file.url, 'https://github.com/idosal/AgentPolyfill/releases/download/mcp-apps-cli-v' + template.version + '/' + name)
    const bytes = readFileSync(join(out, name))
    assert.deepEqual(bytes, readFileSync(join(stage, file.to)))
    assert.equal(file.size, bytes.length)
    assert.equal(file.sha256, createHash('sha256').update(bytes).digest('hex'))
  }
  rmSync(join(stage, files[0].to))
  const [missing, present] = pack()
  assert.equal(missing.sha256, null)
  assert.equal(missing.size, 1)
  assert.equal(existsSync(join(out, basename(missing.url))), false)
  assert.ok(present.sha256)
})

test('package.sh publishes assets for exactly the helpers in its validated zip', t => {
  const source = fileURLToPath(new URL('..', import.meta.url)), temp = mkdtempSync(join(tmpdir(), 'apps-pack-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, 'polyfills/apps/claude-code'), out = join(temp, 'release')
  mkdirSync(root, { recursive: true })
  cpSync(join(source, 'LICENSE'), join(temp, 'LICENSE'))
  for (const name of ['package/package.sh', 'package/bundle-assets.mjs', 'THIRD_PARTY_LICENSES.txt', 'bundle-manifest.json',
    'mod/hooks', 'mod/types', 'mod/.claude-plugin', 'mod/README.md']) cpSync(join(source, name), join(root, name), { recursive: true })
  // A Mach-O arm64 executable header suffices for file(1). The fixture never executes it.
  const bytes = Buffer.alloc(32)
  for (const [i, value] of [0xfeedfacf, 0x0100000c, 0, 2].entries()) bytes.writeUInt32LE(value, 4 * i)
  const dest = join(root, 'mod/helper/bin/darwin-arm64/mcp-apps-cli-helper')
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, bytes)
  execFileSync('sh', [join(root, 'package/package.sh'), '--out', out], { stdio: 'pipe' })
  const manifest = JSON.parse(readFileSync(join(out, 'bundle-manifest.json')))
  const packed = manifest.files.filter(f => f.url && f.sha256)
  assert.deepEqual(packed.map(f => f.to), ['helper/bin/darwin-arm64/mcp-apps-cli-helper'])
  assert.equal(packed[0].size, bytes.length)
  assert.deepEqual(readFileSync(join(out, basename(packed[0].url))), bytes)
  const zipped = execFileSync('unzip', ['-p', join(out, 'mcp-apps-cli-' + manifest.version + '.zip'), 'mcp-apps-cli/' + packed[0].to])
  assert.deepEqual(zipped, bytes)
})

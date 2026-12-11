import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../../bundle/ard.mjs', import.meta.url))

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ard-lists-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return (name: string, settings: object) => {
    const folder = join(root, name)
    mkdirSync(folder)
    writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings))
    return folder
  }
}

function helper(operation: string, folders: string[], args = {}, approved?: unknown) {
  const result = spawnSync(process.execPath, [entry, operation], {
    input: JSON.stringify({ folders, args, approved }), encoding: 'utf8',
    env: { ...process.env, ARD_DISCOVERY_REGISTRY: 'https://environment.test' },
  })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('the shipped schemas use only valid lists and expose one argument each', t => {
  const add = workspace(t)
  const first = add('first', { origins: ['https://docs.test'] })
  const second = add('second', { registries: ['https://r.test/base?lang=en'] })
  const linked = add('linked', {})
  rmSync(join(linked, 'bundle.json'))
  symlinkSync(join(first, 'bundle.json'), join(linked, 'bundle.json'))
  assert.deepEqual(helper('schemas', [linked]), [])
  const schemas = helper('schemas', [first, second])
  assert.deepEqual(schemas.map((s: any) => [s.name, Object.keys(s.parameters.properties), s.parameters.additionalProperties]), [
    ['ard_copy_discover', ['domain'], false], ['ard_copy_search', ['query'], false],
  ])
})

test('combined scopes deduplicate endpoints and stop at three across all members', t => {
  const add = workspace(t)
  const folders = [
    add('oversized', { registries: [1, 2, 3, 4].map(i => 'https://extra.test/' + i) }),
    add('alpha', { registries: ['https://one.test/base?lang=en', 'https://two.test'] }),
    add('beta', { registries: ['https://two.test/', 'https://three.test', 'https://four.test'] }),
  ]
  const plan = helper('prepare', folders, { query: 'find tools' })
  assert.deepEqual(plan.endpoints, ['https://one.test/base/search?lang=en', 'https://two.test/search', 'https://three.test/search'])
  assert.equal(plan.followReferrals, false)
  for (const endpoint of plan.endpoints) assert.ok(plan.question.includes(endpoint))
  assert.ok(plan.question.includes('"find tools"'))
})

test('a prepared search cannot authorize other words or destinations', t => {
  const add = workspace(t)
  const folder = add('alpha', { registries: ['http://localhost:1/old'] })
  const args = { query: 'already shown' }
  const plan = helper('prepare', [folder], args)
  assert.match(helper('ard_copy_search', [folder], { query: 'different' }, plan).error, /needs approval/)
  writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ registries: ['http://localhost:1/new'] }))
  assert.match(helper('ard_copy_search', [folder], args, plan).error, /needs approval/)
  assert.match(helper('ard_copy_search', [folder], { ...args, registry: plan.endpoints[0] }, plan).error, /registry argument/)
})

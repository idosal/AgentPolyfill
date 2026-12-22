import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { matches, pathsOf, plan, startOf, suites } from './suites.mjs'

const root = new URL('../../', import.meta.url)
const workflow = name => readFileSync(new URL('.github/workflows/' + name, root), 'utf8')
const ids = groups => groups.flatMap(({ suites }) => suites.split(' '))

test('every suite has a workflow with a path filter, and folders npm can install', () => {
  assert.equal(new Set(suites.map(suite => suite.id)).size, suites.length)
  for (const { id, install, run, workflow: name } of suites) {
    assert.ok(pathsOf(workflow(name)).length, `${name} lists no paths`)
    assert.ok(run.length, id)
    for (const dir of install) assert.ok(existsSync(new URL(dir + '/package-lock.json', root)), `${id}: ${dir}`)
  }
  for (const text of ['polyfills/events/t3', 'T3_VERSION']) assert.ok(workflow('t3-events-test.yml').includes(text))
})

test('a suite listed here takes no macOS machine of its own', () => {
  const own = readdirSync(new URL('.github/workflows/', root)).filter(name => /macos-latest/.test(workflow(name)))
  assert.deepEqual(own, ['grok-bot-test.yml', 'host-kit-test.yml', 'macos-test.yml', 'messages-apps-test.yml', 'plugin-with-polyfill-test.yml'])
})

test('a change runs the suites whose own workflow it starts', () => {
  assert.deepEqual(plan(['README.md', 'docs/host-changes.md']), [])
  assert.deepEqual(ids(plan(['polyfills/events/t3/src/server.ts'])), ['events/t3'])
  const shared = ids(plan(['polyfills/events/core/src/store.ts']))
  for (const id of ['events/claude-code', 'events/codex', 'events/pi', 'events/copilot', 'events/opencode', 'hermes']) assert.ok(shared.includes(id), id)
})

test('everything runs when the list itself changes, or when it is not known what changed', () => {
  for (const changed of [['tools/macos/suites.mjs'], ['.github/workflows/macos-test.yml'], undefined]) {
    const groups = plan(changed)
    assert.equal(ids(groups).length, suites.length)
    assert.ok(groups.length <= 4, 'GitHub runs few macOS jobs at once')
  }
})

test('a push to a branch covers the whole branch, and a push to main only what it adds', () => {
  const none = '0'.repeat(40), before = 'a'.repeat(40)
  assert.deepEqual(startOf({ BEFORE: before, GITHUB_REF: 'refs/heads/fix' }), { leaves: 'origin/main' })
  assert.deepEqual(startOf({ BEFORE: before, GITHUB_REF: 'refs/heads/main' }), { commit: before })
  assert.deepEqual(startOf({ BEFORE: none, GITHUB_REF: 'refs/heads/main' }), { leaves: 'origin/main' })
  assert.deepEqual(startOf({ BASE: 'b'.repeat(40), BEFORE: '', GITHUB_REF: 'refs/pull/1/merge' }), { leaves: 'b'.repeat(40) })
  // A run on main is never cancelled, so nothing it covers is lost to the next push.
  assert.match(workflow('macos-test.yml'), /group: macos-test-\$\{\{ github\.ref == 'refs\/heads\/main' && github\.sha \|\| github\.ref \}\}/)
})

test('path patterns follow GitHub: the last match decides, and only ** crosses folders', () => {
  assert.ok(matches('a/b/c.ts', ['a/**']))
  assert.ok(matches('a/c.ts', ['a/**/c.ts']))
  assert.ok(!matches('a/b/c.ts', ['a/*.ts']))
  assert.ok(!matches('a/README.md', ['a/**', '!**/*.md']))
  assert.ok(matches('a/README.md', ['!**/*.md', 'a/**']))
  assert.deepEqual(pathsOf("on:\n  push:\n    paths: &paths\n      - 'a/**'\n      # a note\n      - \"b.md\"\n  pull_request:\n    paths:\n      - c\n"), ['a/**', 'b.md'])
})

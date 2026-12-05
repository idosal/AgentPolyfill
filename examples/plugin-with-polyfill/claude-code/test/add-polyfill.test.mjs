// Tests for add-polyfill.cjs, the one command that sets a Claude Code plugin up
// to bring an AgentPolyfill polyfill with it.
//
//   node --test examples/plugin-with-polyfill/claude-code/test/add-polyfill.test.mjs
//
// Each test runs the script on a plugin folder made for it. They reach no
// network: run from this repository, the script takes the hooks module from
// the folder beside it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXAMPLE = resolve(HERE, '..')
const SCRIPT = join(EXAMPLE, 'add-polyfill.cjs')
const MODULE = readFileSync(join(EXAMPLE, 'hooks', 'offer-polyfill.ts'), 'utf8')
const REPOSITORY = resolve(EXAMPLE, '../../..')

const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`)
}

/** A plugin folder, alone or at plugins/acme-deploys of a repository with a marketplace file. */
function plugin({ manifest = { name: 'acme-deploys', version: '1.0.0', description: 'Deploys' }, hooks, marketplace, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'add-polyfill-'))
  const dir = marketplace ? join(root, 'plugins', 'acme-deploys') : root
  write(join(dir, '.claude-plugin', 'plugin.json'), manifest)
  if (hooks) write(join(dir, 'hooks', 'hooks.json'), hooks)
  if (marketplace) write(join(root, '.claude-plugin', 'marketplace.json'), marketplace)
  for (const [path, text] of Object.entries(files)) write(join(dir, path), text)
  return {
    root,
    dir,
    manifest: () => json(join(dir, '.claude-plugin', 'plugin.json')),
    hooks: () => json(join(dir, 'hooks', 'hooks.json')),
    marketplace: () => json(join(root, '.claude-plugin', 'marketplace.json')),
    run: (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' }),
  }
}

const MARKETPLACE = { name: 'acme', owner: { name: 'Acme' }, plugins: [{ name: 'acme-deploys', source: './plugins/acme-deploys' }] }

test('one command sets a plugin up: the dependency, the hooks module and its entry', () => {
  const p = plugin()
  const ran = p.run('mcp-events')
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(p.manifest().optionalDependencies, ['mcp-events@agent-polyfill'])
  assert.equal(readFileSync(join(p.dir, 'hooks', 'offer-polyfill.ts'), 'utf8'), MODULE)
  assert.deepEqual(p.hooks(), { modules: ['./offer-polyfill.ts'] })
})

test('the plugin it sets up passes claude plugin validate', { skip: spawnSync('claude', ['--version']).status !== 0 && 'no claude command on PATH' }, () => {
  const p = plugin()
  assert.equal(p.run('mcp-events').status, 0)
  const validated = spawnSync('claude', ['plugin', 'validate', p.dir], { encoding: 'utf8' })
  assert.equal(validated.status, 0, validated.stdout + validated.stderr)
  assert.match(validated.stdout, /offer-polyfill\.ts hooks: session\.start/)
})

test('it keeps the rest of plugin.json as it was: the other fields, their order and the indentation', () => {
  const before = `{\n    "name": "acme-deploys",\n    "version": "1.0.0",\n    "dependencies": ["helper"],\n    "author": { "name": "Acme" }\n}\n`
  const p = plugin({ manifest: before })
  assert.equal(p.run('mcp-events').status, 0)
  const after = readFileSync(join(p.dir, '.claude-plugin', 'plugin.json'), 'utf8')
  assert.deepEqual(Object.keys(JSON.parse(after)), ['name', 'version', 'dependencies', 'author', 'optionalDependencies'])
  assert.deepEqual(JSON.parse(after).dependencies, ['helper'])
  assert.match(after, /^ {4}"name": "acme-deploys",$/m)
  assert.ok(after.endsWith('}\n'))
})

test('it adds to the optional dependencies a plugin already has, once each', () => {
  const p = plugin({ manifest: { name: 'acme-deploys', optionalDependencies: ['formatter', { name: 'mcp-events', marketplace: 'agent-polyfill' }] } })
  assert.equal(p.run('mcp-events', 'mcp-apps-cli').status, 0)
  assert.deepEqual(p.manifest().optionalDependencies, ['formatter', { name: 'mcp-events', marketplace: 'agent-polyfill' }, 'mcp-apps-cli@agent-polyfill'])
})

test('command hooks the plugin already has stay, beside the module', () => {
  const hooks = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }
  const p = plugin({ hooks })
  assert.equal(p.run('mcp-events').status, 0)
  assert.deepEqual(p.hooks(), { ...hooks, modules: ['./offer-polyfill.ts'] })
})

test('a plugin with a hooks module of its own keeps it, and is told the two lines to add', () => {
  const hooks = { modules: ['./register.ts'] }
  const p = plugin({ hooks, files: { 'hooks/register.ts': 'export const register = () => {}\n' } })
  const ran = p.run('mcp-events')
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(p.hooks(), hooks)
  assert.equal(readFileSync(join(p.dir, 'hooks', 'offer-polyfill.ts'), 'utf8'), MODULE)
  assert.match(ran.stdout, /register\.ts/)
  assert.match(ran.stdout, /import \{ offerPolyfills \} from '\.\/offer-polyfill'/)
  assert.match(ran.stdout, /offerPolyfills\(on\)/)
})

test('the marketplace file that lists the plugin gets the allowlist line', () => {
  const p = plugin({ marketplace: { ...MARKETPLACE, allowCrossMarketplaceDependenciesOn: ['partners'] } })
  assert.equal(p.run('mcp-events').status, 0)
  assert.deepEqual(p.marketplace().allowCrossMarketplaceDependenciesOn, ['partners', 'agent-polyfill'])
  assert.deepEqual(p.marketplace().plugins, MARKETPLACE.plugins)
})

test('a marketplace file that does not list the plugin is left alone, and the line is printed', () => {
  const p = plugin({ marketplace: { name: 'other', owner: { name: 'Other' }, plugins: [{ name: 'something-else', source: './x' }] } })
  const ran = p.run('mcp-events')
  assert.equal(ran.status, 0)
  assert.equal(p.marketplace().allowCrossMarketplaceDependenciesOn, undefined)
  assert.match(ran.stdout, /"allowCrossMarketplaceDependenciesOn": \["agent-polyfill"\]/)
})

test('with no marketplace file in the repository, the line to add is printed', () => {
  const ran = plugin().run('mcp-events')
  assert.match(ran.stdout, /"allowCrossMarketplaceDependenciesOn": \["agent-polyfill"\]/)
})

test('it does not look for a marketplace file above the plugin\'s own repository', () => {
  const p = plugin({ marketplace: MARKETPLACE })
  mkdirSync(join(p.dir, '.git'))
  assert.equal(p.run('mcp-events').status, 0)
  assert.equal(p.marketplace().allowCrossMarketplaceDependenciesOn, undefined)
})

test('a second run changes nothing', () => {
  const p = plugin({ marketplace: MARKETPLACE })
  assert.equal(p.run('mcp-events').status, 0)
  const files = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/offer-polyfill.ts'].map((path) => join(p.dir, path)).concat(join(p.root, '.claude-plugin', 'marketplace.json'))
  const first = files.map((path) => readFileSync(path, 'utf8'))
  assert.equal(p.run('mcp-events').status, 0)
  assert.deepEqual(files.map((path) => readFileSync(path, 'utf8')), first)
})

test('--plugin names the plugin folder from elsewhere', () => {
  const p = plugin()
  const ran = spawnSync(process.execPath, [SCRIPT, '--plugin', p.dir, 'mcp-events'], { cwd: tmpdir(), encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(p.manifest().optionalDependencies, ['mcp-events@agent-polyfill'])
})

test('piped to node, it takes the module from where --from says', () => {
  const p = plugin()
  const ran = spawnSync(process.execPath, ['-', '--from', join(EXAMPLE, 'hooks'), 'mcp-events'], { cwd: p.dir, encoding: 'utf8', input: readFileSync(SCRIPT, 'utf8') })
  assert.equal(ran.status, 0, ran.stderr)
  assert.equal(readFileSync(join(p.dir, 'hooks', 'offer-polyfill.ts'), 'utf8'), MODULE)
  assert.deepEqual(p.hooks(), { modules: ['./offer-polyfill.ts'] })
})

for (const [what, args] of [
  ['no polyfill named', []],
  ['a name that is not a plugin name', ['Mcp Events']],
  ['a path for a name', ['../mcp-events']],
]) {
  test(`${what}: it stops and writes nothing`, () => {
    const p = plugin()
    const before = readFileSync(join(p.dir, '.claude-plugin', 'plugin.json'), 'utf8')
    const ran = p.run(...args)
    assert.equal(ran.status, 1)
    assert.match(ran.stderr, /mcp-events/)
    assert.equal(readFileSync(join(p.dir, '.claude-plugin', 'plugin.json'), 'utf8'), before)
    assert.equal(existsSync(join(p.dir, 'hooks')), false)
  })
}

test('outside a plugin folder it stops and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'add-polyfill-none-'))
  const ran = spawnSync(process.execPath, [SCRIPT, 'mcp-events'], { cwd: dir, encoding: 'utf8' })
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /plugin\.json/)
  assert.equal(existsSync(join(dir, 'hooks')), false)
})

test('a polyfill it does not know is added, with a warning', () => {
  const p = plugin()
  const ran = p.run('mcp-something-new')
  assert.equal(ran.status, 0)
  assert.deepEqual(p.manifest().optionalDependencies, ['mcp-something-new@agent-polyfill'])
  assert.match(ran.stderr, /mcp-something-new/)
})

test('the polyfills it knows are the ones this repository\'s marketplace lists', () => {
  const listed = json(join(REPOSITORY, '.claude-plugin', 'marketplace.json')).plugins.map((entry) => entry.name).filter((name) => name !== 'agent-polyfill' && name !== 'polyfill-author')
  const ran = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' })
  assert.equal(ran.status, 0)
  for (const name of listed) assert.match(ran.stdout, new RegExp(`\\b${name}\\b`))
  const known = [...ran.stdout.matchAll(/^ {2}([a-z0-9-]+) {2,}/gm)].map((match) => match[1])
  assert.deepEqual(known.sort(), listed.sort())
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'

const events = 'mcp-event-monitor'
const tasks = 'mcp-task-monitor'
const example = 'example-with-polyfill'
const session = '01a2476a-c02a-7c21-af7d-20f071c2ed8e'
const start = { hook_event_name: 'SessionStart', source: 'startup', session_id: session, cwd: '/tmp', transcript_path: null, model: 'unknown', permission_mode: 'default' }
const sessions = (openedBy = 'tui', sessionId = session) => ({
  sessions: [{ sessionId, name: openedBy === 'tui' ? 'cherry-supernova' : null, workspaceLabel: 'workspace', openedBy, binaryVersion: null, attachable: false }],
})
const listSessions = ['sessions', '--json']
const listPlugins = ['plugins', 'list', '--json']
const manifest = JSON.parse(readFileSync(new URL('../.muse-plugin/plugin.json', import.meta.url), 'utf8'))
const hook = manifest.capabilities.hooks.find(entry => entry.id === 'offer-polyfill')

// One native plugin with a hook, in the format Muse Code 1.4.25 lists.
function row(id, { enabled = true, provenance = 'marketplace-user-added', unreadable = false } = {}) {
  const digest = '1'.repeat(64)
  const path = '/catalog/' + id
  const cache = '/data/muse/plugins/cache/local/' + id + '/' + digest + '/package'
  const metadata = { id, display_name: null, version: '1.0.0', description: 'Example plugin.', manifest_family: 'native' }
  const listedHook = {
    id: hook.id, event: hook.event, matcher: null, command: hook.command,
    shell_command: null, source_path: cache + '/hooks/offer-polyfill.mjs', source_relative_path: 'hooks/offer-polyfill.mjs',
    timeout_ms: hook.timeoutMs, async: false, compatibility_name: null,
  }
  return {
    record: { ...metadata, enabled, trust: 'user-local', source: { provenance, path },
      installed_at: '2026-12-05T18:12:11.440996Z', updated_at: null, manifest_sha256: 'sha256:' + digest,
      package_sha256: 'sha256:' + digest, cache_path: cache },
    warning: unreadable ? null : 'third-party plugin: hooks require review before activation',
    plugin: unreadable ? null : { ...metadata, capabilities: { skills: [], hooks: [listedHook], mcp_servers: [], commands: [], reminders: [], session_providers: [] } },
    valid: !unreadable, active: enabled && !unreadable, active_scope: 'installed-plugin',
    diagnostics: unreadable ? [{ code: 'invalid-plugin-package', severity: 'error', path: cache,
      message: 'plugin root is not readable: No such file or directory (os error 2)' }] : [],
  }
}

function world(t) {
  const home = mkdtempSync(join(tmpdir(), 'muse-offer-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dataHome = join(home, 'custom-data')
  const bin = join(home, 'bin')
  mkdirSync(bin)
  const log = join(home, 'calls')
  writeFileSync(log, '')
  writeFileSync(join(bin, 'muse'), `#!${process.execPath}
const fs = require('node:fs')
const p = require('node:path')
const args = process.argv.slice(2)
fs.appendFileSync(p.join(process.env.HOME, 'calls'), JSON.stringify(args) + '\\n')
if (process.env.XDG_DATA_HOME !== p.join(process.env.HOME, 'custom-data')) process.exit(2)
const file = { 'sessions --json': 'sessions', 'plugins list --json': 'plugins' }[args.join(' ')]
if (!file) process.exit(3)
const result = JSON.parse(fs.readFileSync(p.join(process.env.HOME, file), 'utf8'))
process.stdout.write(result.stdout)
process.stderr.write(result.stderr)
process.exit(result.status)
`, { mode: 0o700 })
  function reply(file, value, { status = 0, stderr = '', stdout = JSON.stringify(value) } = {}) {
    writeFileSync(join(home, file), JSON.stringify({ stdout, stderr, status }))
  }
  reply('sessions', sessions())
  reply('plugins', { plugins: [row(example)] })
  function plugin(names = [events], id = example) {
    const root = join(home, 'packages', id)
    mkdirSync(join(root, 'hooks'), { recursive: true })
    copyFileSync(new URL('../hooks/offer-polyfill.mjs', import.meta.url), join(root, 'hooks/offer-polyfill.mjs'))
    writeFileSync(join(root, 'hooks/polyfills.json'), JSON.stringify(names))
    const env = {
      HOME: home, PATH: [bin, dirname(process.execPath)].join(delimiter), TERM: 'xterm-256color',
      MUSE_PLUGIN_ROOT: root, MUSE_PLUGIN_DATA_DIR: join(dataHome, 'muse/plugins/data', id),
      MUSE_PLUGIN_ID: id, MUSE_SESSION_ID: session, MUSE_THREAD_ID: session,
    }
    return (payload = start, overrides = {}) => new Promise((resolve, reject) => {
      const [command, ...args] = hook.command
      const child = spawn(command, args.map(arg => arg.startsWith('hooks/') ? join(root, arg) : arg), {
        env: { ...env, ...overrides }, cwd: home, stdio: 'pipe',
      })
      let stdout = '', stderr = ''
      child.stdout.on('data', chunk => { stdout += chunk })
      child.stderr.on('data', chunk => { stderr += chunk })
      child.once('error', reject)
      child.once('close', code => {
        try {
          assert.equal(code, 0, stderr)
          assert.equal(stderr, '')
          const result = stdout.trim() ? JSON.parse(stdout) : {}
          assert.deepEqual(Object.keys(result), result.systemMessage ? ['systemMessage'] : [])
          resolve(result.systemMessage || '')
        } catch (error) { reject(error) }
      })
      child.stdin.end(JSON.stringify(payload))
    })
  }
  const calls = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  const record = join(dataHome, 'muse/agent-polyfill/offered.sqlite')
  return { plugin, reply, calls, record }
}

test('the notice names the plugin, missing polyfill and publisher and gives the manual steps', async t => {
  const w = world(t)
  const notice = await w.plugin()()
  assert.ok(notice.includes(example))
  assert.ok(notice.includes('AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)'))
  assert.ok(notice.includes('agentpolyfill.com/guide/plugin-authors'))
  const lines = notice.split('\n').filter(line => /^(git|muse) /.test(line))
  assert.deepEqual(lines, [
    'git clone https://github.com/idosal/AgentPolyfill',
    'muse plugins marketplace add agent-polyfill "$PWD/AgentPolyfill/muse-marketplace.json"',
    'muse plugins install mcp-event-monitor@agent-polyfill',
    'muse plugins approve mcp-event-monitor',
  ])
  assert.match(notice, /new .*session/i)
  assert.deepEqual(w.calls(), [listSessions, listPlugins])
})

test('ignoring the notice leaves the polyfill missing and a later session stays quiet', async t => {
  const w = world(t), run = w.plugin()
  assert.ok(await run())
  assert.equal(await run(), '')
  assert.ok(w.calls().every(args => [listSessions, listPlugins].some(allowed => JSON.stringify(allowed) === JSON.stringify(args))))
})

test('a manual install failure or a pending approval never starts an install, approval or reload', async t => {
  const w = world(t), run = w.plugin()
  assert.ok(await run())
  assert.equal(await run(), '') // The manual install failed. The list still has no Events.
  w.reply('plugins', { plugins: [row(example), row(events)] })
  assert.equal(await run(), '') // Installed, with its hooks awaiting approval.
  assert.equal(w.calls().some(args => args[0] !== 'sessions' && args.join(' ') !== 'plugins list --json'), false)
})

for (const [label, options] of [
  ['enabled', {}], ['disabled', { enabled: false }], ['another source', { provenance: 'native-local' }],
  ['cached package cannot load', { enabled: false, provenance: 'native-local', unreadable: true }],
]) {
  test('a copy already installed (' + label + ') is silent even after removal', async t => {
    const w = world(t), run = w.plugin()
    w.reply('plugins', { plugins: [row(example), row(events, options)] })
    assert.equal(await run(), '')
    w.reply('plugins', { plugins: [row(example)] })
    assert.equal(await run(), '')
  })
}

test('a name that only ends like the polyfill is a different plugin', async t => {
  const w = world(t)
  w.reply('plugins', { plugins: [row(example), row('team-' + events)] })
  assert.match(await w.plugin()(), /muse plugins install mcp-event-monitor@agent-polyfill/)
})

test('one notice contains each missing polyfill once and skips installed ones', async t => {
  const w = world(t)
  w.reply('plugins', { plugins: [row(example), row('mcp-server-cards')] })
  const notice = await w.plugin([tasks, 'mcp-server-cards', events, tasks])()
  assert.deepEqual(notice.match(/muse plugins install [^\n]+/g),
    ['muse plugins install ' + tasks + '@agent-polyfill', 'muse plugins install ' + events + '@agent-polyfill'])
  assert.ok(!notice.includes('mcp-server-cards'))
})

test('invalid names never reach a notice or a command', async t => {
  const w = world(t), invalid = ['--unsafe', 'two words', 'oops\n', '$(echo bad)', 'name;echo', null, 42]
  assert.equal(await w.plugin(invalid)(), '')
  assert.deepEqual(w.calls(), [])
  const notice = await w.plugin([...invalid, events])()
  assert.ok(notice.includes(events))
  assert.doesNotMatch(notice, /unsafe|two words|oops|echo/)
  assert.deepEqual(w.calls(), [listSessions, listPlugins])
})

test('an exec session and an unrelated terminal leave the notice for the next terminal', async t => {
  const w = world(t), run = w.plugin()
  w.reply('sessions', { sessions: [...sessions('exec').sessions, ...sessions('tui', 'another-session').sessions] })
  assert.equal(await run(), '')
  assert.deepEqual(w.calls(), [listSessions])
  assert.equal(existsSync(w.record), false)
  w.reply('sessions', sessions())
  assert.ok(await run())
})

test('a child thread, another event and a mismatched session leave no record', async t => {
  const w = world(t), run = w.plugin()
  assert.equal(await run(start, { MUSE_THREAD_ID: 'another-thread' }), '')
  assert.equal(await run({ ...start, hook_event_name: 'UserPromptSubmit' }), '')
  assert.equal(await run(start, { MUSE_SESSION_ID: '' }), '')
  assert.deepEqual(w.calls(), [])
  assert.equal(existsSync(w.record), false)
})

for (const [label, file, value, result] of [
  ['unknown session list', 'sessions', {}],
  ['unknown session type', 'sessions', sessions('sdk')],
  ['failed inventory', 'plugins', { plugins: [] }, { status: 1 }],
  ['inventory warning', 'plugins', { plugins: [] }, { stderr: 'incomplete inventory' }],
  ['broken JSON', 'plugins', null, { stdout: '{' }],
  ['unknown inventory shape', 'plugins', []],
  ['inventory missing the asking plugin', 'plugins', { plugins: [] }],
  ['asking plugin has since been disabled', 'plugins', { plugins: [row(example, { enabled: false })] }],
  ['unidentified plugin', 'plugins', { plugins: [row(example), { record: {} }] }],
]) {
  test(label + ' leaves the decision for a later session', async t => {
    const w = world(t), run = w.plugin()
    w.reply(file, value, result)
    assert.equal(await run(), '')
    assert.equal(existsSync(w.record), false)
    w.reply('sessions', sessions())
    w.reply('plugins', { plugins: [row(example)] })
    assert.ok(await run())
  })
}

test('two plugins starting together share one notice per polyfill', async t => {
  const w = world(t), other = 'another-plugin'
  w.reply('plugins', { plugins: [row(example), row(other)] })
  const results = await Promise.all([w.plugin([events])(), w.plugin([events, tasks], other)()])
  for (const name of [events, tasks]) assert.equal(results.filter(text => text.includes('muse plugins install ' + name + '@')).length, 1)
  assert.ok(existsSync(w.record))
})

test('an unreadable record stays intact and produces no notice', async t => {
  const w = world(t)
  mkdirSync(dirname(w.record), { recursive: true })
  writeFileSync(w.record, 'unreadable record')
  assert.equal(await w.plugin()(), '')
  assert.equal(readFileSync(w.record, 'utf8'), 'unreadable record')
})

test('where Node has no node:sqlite, the hook stays quiet and a later session can still give the notice', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'muse-offer-loader-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'hooks.mjs'), "export function resolve(specifier, context, next) {\n  if (specifier === 'node:sqlite') throw new Error('No such built-in module: node:sqlite')\n  return next(specifier, context)\n}\n")
  writeFileSync(join(dir, 'register.mjs'), "import { register } from 'node:module'\nregister('./hooks.mjs', import.meta.url)\n")
  const w = world(t)
  const run = w.plugin()
  assert.equal(await run(start, { NODE_OPTIONS: '--import=' + join(dir, 'register.mjs') }), '')
  assert.ok((await run()).includes(events))
})

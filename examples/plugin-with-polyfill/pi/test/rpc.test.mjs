import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { BRAIN, Pi, waitFor } from '../../../../polyfills/server-cards/pi/test/pi-rpc.ts'

const path = relative => fileURLToPath(new URL(relative, import.meta.url))
const own = path('../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const cli = existsSync(own) ? own : process.env.PI_TEST_CLI
const run = promisify(execFile)
const target = 'git:github.com/idosal/AgentPolyfill'
const example = path('../')
const notice = (pi, text) => pi.records.some(r => r.type === 'extension_ui_request' && r.method === 'notify' && r.message?.includes(text))

function setup(t) {
  assert.ok(cli && existsSync(cli), 'Install the pinned devDependency or set PI_TEST_CLI to Pi 1.6.0 cli.js')
  const root = mkdtempSync(join(tmpdir(), 'pi-offer-rpc-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const agentDir = join(root, 'agent')
  mkdirSync(home)
  mkdirSync(agentDir)
  const env = { ...process.env, HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agentDir,
    GIT_ALLOW_PROTOCOL: 'file', npm_config_offline: 'true', PI_OFFLINE: '1' }
  const command = (...args) => {
    const p = run(process.execPath, [cli, ...args], { env, cwd: root, timeout: 30000 })
    p.child.stdin.end()
    return p
  }
  const rpc = (options = {}) => {
    const pi = new Pi({ extensions: [], cwd: root, env, agentDir, piBin: cli, ...options })
    t.after(() => pi.stop())
    return pi
  }
  return { root, home, agentDir, env, command, rpc }
}

test('Pi accepts the example, lists local and filtered packages, and keeps print and JSON runs unattended', async t => {
  const { root, agentDir, command, rpc } = setup(t)
  assert.equal((await command('--version')).stdout.trim(), '1.6.0')
  assert.equal((await command('list')).stdout.trim(), 'No packages installed.')
  await command('install', example)
  const stored = JSON.parse(readFileSync(join(agentDir, 'settings.json'), 'utf8'))
  assert.equal(typeof stored.packages[0], 'string')
  assert.equal((await command('list')).stdout.trimEnd(), `User packages:\n  ${stored.packages[0]}\n    ${example.replace(/\/$/, '')}`)
  for (const mode of ['text', 'json']) {
    const check = await command('--offline', '--mode', mode, '--provider', 'scripted', '--model', 'm1', '-e', BRAIN, '--no-session', '-p', 'ping')
    assert.match(check.stdout, /ok/)
    assert.doesNotMatch(check.stdout, /extension_ui_request|independent community project/)
    assert.equal(existsSync(join(agentDir, 'agent-polyfill', 'offered.json')), false)
  }
  const pi = rpc({ answer: () => 'Not now' })
  await pi.ready()
  await waitFor(() => notice(pi, 'pi install ' + target))
  assert.equal(pi.ui.length, 1)
  assert.deepEqual(pi.ui[0].options, ['Not now', 'Install'])
  assert.equal(pi.records.some(r => r.type === 'agent_start' || r.type === 'message_start'), false)

  const project = join(root, '.pi')
  mkdirSync(project)
  const events = path('../../../../polyfills/events/pi/extension')
  writeFileSync(join(project, 'settings.json'), JSON.stringify({ packages: [{ source: events, extensions: [] }] }))
  assert.ok((await command('list', '--approve')).stdout.includes(`Project packages:\n  ${events} (filtered)\n    ${events}\n`))
})

function localInstall(t, available = true) {
  const { root, agentDir, rpc } = setup(t)
  const fixture = join(root, 'local package')
  mkdirSync(fixture)
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ name: 'agent-polyfill', pi: { extensions: ['./index.ts'] } }))
  writeFileSync(join(fixture, 'index.ts'), "export default pi => pi.registerCommand('fixture-loaded', { description: 'Local package', handler: () => {} })\n")
  const plugin = join(root, 'publisher')
  mkdirSync(plugin)
  copyFileSync(path('../offer-polyfill.ts'), join(plugin, 'offer-polyfill.ts'))
  copyFileSync(path('../package.json'), join(plugin, 'package.json'))
  // Route only the exact install request to the local package. Pi runs the command and the reload.
  writeFileSync(join(plugin, 'test-entry.ts'), `
    import offer from './offer-polyfill.ts'
    import assert from 'node:assert/strict'
    export default pi => offer({ ...pi, exec: (command, args, options) => {
      if (args[1] !== 'install') return pi.exec(command, args, options)
      assert.equal(command, process.execPath)
      assert.deepEqual(args, [process.argv[1], 'install', ${JSON.stringify(target)}])
      return pi.exec(command, [args[0], 'install', ${JSON.stringify(available ? fixture : join(root, 'missing'))}], options)
    } })
  `)
  return { agentDir, start: () => rpc({ extensions: [join(plugin, 'test-entry.ts')], answer: () => 'Install' }) }
}

test('Install uses the Pi CLI and reloads a new command in the same RPC session without a model turn', async t => {
  const { start, agentDir } = localInstall(t)
  const pi = start()
  await pi.ready()
  let n = 0
  await waitFor(async () => {
    const id = 'commands-' + ++n
    pi.send({ type: 'get_commands', id })
    const reply = await waitFor(() => pi.records.find(r => r.type === 'response' && r.id === id))
    return reply.data?.commands.some(c => c.name === 'fixture-loaded')
  }, 20000, 'the newly installed command')
  assert.equal(JSON.parse(readFileSync(join(agentDir, 'settings.json'), 'utf8')).packages.length, 1)
  assert.equal(pi.ui.length, 1)
  assert.deepEqual(pi.records.filter(r => r.type === 'extension_error' || r.type === 'agent_start' || r.type === 'message_start'), [])
  pi.send({ type: 'get_messages', id: 'messages' })
  const reply = await waitFor(() => pi.records.find(r => r.type === 'response' && r.id === 'messages'))
  assert.deepEqual(reply.data.messages, [])
  assert.equal(existsSync(pi.brainLog), false)
})


test('Pi reports an install failure and a second process remembers the answer', async t => {
  const { start, agentDir } = localInstall(t, false)
  const first = start()
  await first.ready()
  await waitFor(() => notice(first, 'install failed'))
  assert.ok(notice(first, 'pi install ' + target))
  assert.ok(notice(first, '/reload'))
  assert.deepEqual(JSON.parse(readFileSync(join(agentDir, 'agent-polyfill', 'offered.json'), 'utf8')), ['events'])
  const next = start()
  await next.ready()
  assert.deepEqual(next.ui, [])
  assert.equal(existsSync(first.brainLog) || existsSync(next.brainLog), false)
})

test('a cancelled RPC selection is remembered by another plugin using the same Pi home', async t => {
  const { root, rpc, agentDir } = setup(t)
  const first = rpc({ extensions: [example], answer: () => undefined })
  await first.ready()
  await waitFor(() => notice(first, 'Nothing was installed'))
  const sibling = join(root, 'sibling')
  mkdirSync(sibling)
  copyFileSync(path('../offer-polyfill.ts'), join(sibling, 'offer-polyfill.ts'))
  const manifest = JSON.parse(readFileSync(path('../package.json'), 'utf8'))
  writeFileSync(join(sibling, 'package.json'), JSON.stringify({ ...manifest, name: 'sibling' }))
  const next = rpc({ extensions: [sibling], answer: () => 'Install' })
  await next.ready()
  assert.deepEqual(next.ui, [])
  assert.deepEqual(JSON.parse(readFileSync(join(agentDir, 'agent-polyfill', 'offered.json'), 'utf8')), ['events'])
  assert.equal(existsSync(next.brainLog), false)
})

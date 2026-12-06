// Muse reports its tool inventory before the first turn. The echo provider needs no model or credentials.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const owner = 'acme-deploys'
const profile = pluginProfile(owner, true)
const ard = `plugin:${owner}:ard-copy`
const events = `plugin:${owner}:events-copy`
const full = 'plugin:ard-discovery:ard-discovery'

async function inventory(ardServer: string, commandId: string) {
  const host = spawn('muse', ['serve', '--provider', 'echo', '--trust-workspace', '--disable-shell'], {
    env: profile.env, cwd: profile.home, stdio: ['pipe', 'pipe', 'pipe'],
  })
  const exited = once(host, 'close')
  const timeout = setTimeout(() => host.kill('SIGKILL'), 60000)
  const lines = createInterface({ input: host.stdout })
  const reader = lines[Symbol.asyncIterator]()
  let stderr = '', id = 0
  host.stderr.on('data', chunk => { stderr += chunk })
  async function request(method: string, params: object) {
    const sent = ++id
    host.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: sent, method, params }) + '\n')
    for (;;) {
      const line = await reader.next()
      assert.ok(!line.done, 'Muse closed during ' + method + ': ' + stderr)
      const reply = JSON.parse(line.value)
      if (reply.id !== sent) continue
      assert.ok(!reply.error, method + ': ' + JSON.stringify(reply.error))
      return reply.result
    }
  }
  try {
    const init = await request('initialize', {
      clientInfo: { name: 'ard_test', version: '1' }, capabilities: { experimentalApi: true },
    })
    assert.equal(init.experimentalApi, true)
    host.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n')
    const { session } = await request('session/start', { commandId, workspaceRoot: profile.home })
    const end = Date.now() + 20000
    for (;;) {
      const { servers } = await request('mcpServer/readInventory', { sessionId: session.sessionId, includeTools: true })
      const tools = (name: string): string[] => servers.find(server => server.name === name)?.tools ?? []
      if (tools(ardServer).length && tools(events).length) return tools
      assert.ok(Date.now() < end, 'Muse tool inventory: ' + JSON.stringify(servers))
      await delay(200)
    }
  } finally {
    host.stdin.end()
    await exited
    clearTimeout(timeout)
    lines.close()
  }
}

try {
  assert.ok(profile.available, 'Muse Code must be on PATH')
  const plugin = join(profile.home, owner)
  mkdirSync(join(plugin, '.muse-plugin'), { recursive: true })
  writeFileSync(join(plugin, '.muse-plugin/plugin.json'), JSON.stringify({
    schemaVersion: 1, name: owner, version: '1.0.0', description: 'Local ARD publisher',
    compat: { source: 'native', manifestDir: '.muse-plugin' },
  }))
  const setup = join(root, 'examples/plugin-with-polyfill/add-polyfill.cjs')
  for (const args of [['events'], ['ard', '--origin', 'http://127.0.0.1:1']]) {
    execFileSync(process.execPath, [setup, '--from', root, '--plugin', plugin, '--host', 'muse', ...args],
      { env: profile.env, cwd: profile.home })
  }
  profile.command('plugins', 'install', plugin)
  profile.command('plugins', 'approve', owner)
  const bundled = await inventory(ard, '01936a6d-52e4-7000-8000-000000000001')
  assert.deepEqual(bundled(ard), ['ard_copy_discover'])
  assert.ok(bundled(events).includes('list_event_types'))
  assert.ok(!bundled(events).includes('ard_copy_discover'))
  console.log(profile.command('--version').trim() + ' listed ard_copy_discover and ' + bundled(events).length + ' Events tools before the first turn.')

  profile.command('plugins', 'install', join(root, 'polyfills/ard/codex/plugin'))
  profile.command('plugins', 'approve', 'ard-discovery')
  const standalone = await inventory(full, '01936a6d-52e4-7000-8000-000000000002')
  assert.deepEqual(standalone(full).sort(), ['add_mcp_server', 'ard_discover'])
  assert.deepEqual(standalone(ard), [])
  assert.deepEqual(standalone(events).sort(), bundled(events).sort())
  console.log('With the full plugin enabled, Muse listed add_mcp_server and ard_discover, zero bundled ARD tools and the same Events tools.')
} finally {
  profile.close()
}

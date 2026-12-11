// Read Muse Code's own MCP inventory before any turn starts.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { pluginProfile } from '../../../events/muse/test/plugin-fixture.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const owner = 'acme-deploys'
const profile = pluginProfile(owner, true)
try {
  assert.ok(profile.available, 'Muse Code must be on PATH')
  const plugin = join(profile.home, owner)
  mkdirSync(join(plugin, '.muse-plugin'), { recursive: true })
  writeFileSync(join(plugin, '.muse-plugin/plugin.json'), JSON.stringify({
    schemaVersion: 1, name: owner, version: '1.0.0', description: 'Local card publisher',
    compat: { source: 'native', manifestDir: '.muse-plugin' },
  }))
  const setup = join(root, 'examples/plugin-with-polyfill/add-polyfill.cjs')
  for (const args of [['events'], ['server-cards', '--origin', 'http://127.0.0.1:1']]) {
    execFileSync(process.execPath, [setup, '--from', root, '--plugin', plugin, '--host', 'muse', ...args],
      { env: profile.env, cwd: profile.home })
  }
  profile.command('plugins', 'install', plugin)
  profile.command('plugins', 'approve', owner)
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
      clientInfo: { name: 'cards_test', version: '1' }, capabilities: { experimentalApi: true },
    })
    assert.equal(init.experimentalApi, true)
    host.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n')
    const start = await request('session/start', {
      commandId: '01936a6d-52e4-7000-8000-000000000001', workspaceRoot: profile.home,
    })
    const sessionId = start.session.sessionId
    const catalog = () => request('mcpServer/readInventory', { sessionId, includeTools: true })
    let { servers } = await catalog()
    const end = Date.now() + 20000
    const tools = (family: string): string[] => servers.find(s => s.name === `plugin:${owner}:${family}-copy`)?.tools ?? []
    while ((!tools('cards').length || !tools('events').length) && Date.now() < end) {
      await delay(200)
      servers = (await catalog()).servers
    }
    assert.deepEqual(tools('cards'), ['cards_discover_mcp_servers'], JSON.stringify(servers))
    assert.ok(tools('events').includes('list_event_types'), JSON.stringify(servers))
    assert.ok(!tools('events').includes('cards_discover_mcp_servers'))
    console.log(profile.command('--version').trim() + ' listed ' + tools('cards')[0] + ' and ' + tools('events').length + ' Events tools before the first turn.')
  } finally {
    host.stdin.end()
    await exited
    clearTimeout(timeout)
    lines.close()
  }
  const marketplace = JSON.parse(readFileSync(join(root, 'muse-marketplace.json'), 'utf8'))
  const full = marketplace.plugins.find(p => p.name === 'mcp-server-cards')
  const { installed } = profile.command('plugins', 'install', join(root, full.install.source))
  assert.equal(installed.package_sha256, full.integrity.digest)
  console.log('Full plugin matches the marketplace digest ' + installed.package_sha256)
} finally {
  profile.close()
}

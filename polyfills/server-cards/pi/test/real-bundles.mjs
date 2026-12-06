// Pi's RPC slash command reads the live tool inventory without starting a model turn.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const adapter = fileURLToPath(new URL('..', import.meta.url))
const repo = join(adapter, '../../..')
const cli = process.env.PI_TEST_CLI || join(adapter, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n')

async function inventory(home, owner, full) {
  const probe = join(home, 'inspect.mjs')
  const report = join(home, 'tools.json')
  writeFileSync(probe, `import { writeFileSync } from 'node:fs'
    export default pi => pi.registerCommand('bundle-tools', { handler() {
      writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools().filter(t => t.exposure !== 'hidden')))
    } })`)
  const args = [cli, '--offline', '--mode', 'rpc', '--no-session', '-e', owner, '-e', probe]
  if (full) args.push('-e', full)
  const pi = spawn(process.execPath, args, {
    cwd: home, timeout: 25_000, env: {
      PATH: process.env.PATH, HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: join(home, 'agent'),
      XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home, XDG_STATE_HOME: home,
      NODE_DISABLE_COMPILE_CACHE: '1', PI_OFFLINE: '1', npm_config_offline: 'true',
    },
  })
  const closed = once(pi, 'close')
  let stderr = ''
  pi.stderr.on('data', chunk => { stderr += chunk })
  try {
    pi.stdin.write(JSON.stringify({ type: 'prompt', id: 'inventory', message: '/bundle-tools' }) + '\n')
    for await (const line of createInterface({ input: pi.stdout })) {
      const reply = JSON.parse(line)
      assert.ok(!['agent_start', 'turn_start', 'extension_ui_request'].includes(reply.type), line)
      if (reply.type === 'response' && reply.id === 'inventory') {
        assert.equal(reply.success, true, line)
        return JSON.parse(readFileSync(report, 'utf8'))
      }
    }
    assert.fail('Pi exited before listing tools. ' + stderr)
  } finally {
    pi.stdin.end()
    pi.kill()
    await closed
  }
}

for (const fullName of [undefined, 'server-cards', 'mcp-server-cards-pi']) {
  test(fullName ? 'real Pi leaves Cards to ' + fullName + ' alongside bundled Events' : 'real Pi lists Cards and Events from the same installed plugin', async t => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'pi-cards-inventory-')))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const owner = join(home, 'acme')
    mkdirSync(owner)
    writeJson(join(owner, 'package.json'), {
      name: 'acme', version: '1.0.0', type: 'module', keywords: ['pi-package'], pi: { extensions: ['./own.js'] },
    })
    writeFileSync(join(owner, 'own.js'), 'export default function own() {}\n')
    const setup = [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', owner, '--host', 'pi']
    execFileSync(process.execPath, [...setup, 'events'])
    execFileSync(process.execPath, [...setup, 'server-cards', '--origin', 'https://docs.example'])
    let full
    if (fullName) {
      full = join(home, 'full')
      cpSync(join(adapter, 'extension'), full, { recursive: true })
      const manifest = join(full, 'package.json')
      writeJson(manifest, { ...JSON.parse(readFileSync(manifest, 'utf8')), name: fullName })
    }
    const tools = await inventory(home, owner, full)
    const eventTools = tools.filter(tool => tool.name.startsWith('events_acme_'))
    assert.equal(eventTools.length, 6)
    assert.ok(eventTools.every(tool => tool.sourceInfo.path === join(owner, 'vendor/events/bundled.js')))
    const cards = tools.filter(tool => tool.name.startsWith('cards_'))
    const fullTools = tools.filter(tool => ['discover_mcp_servers', 'add_mcp_server'].includes(tool.name))
    if (fullName) {
      assert.deepEqual(cards, [])
      assert.deepEqual(fullTools.map(tool => tool.name).sort(), ['add_mcp_server', 'discover_mcp_servers'])
      assert.ok(fullTools.every(tool => tool.sourceInfo.path === join(full, 'dist/index.js')))
    } else {
      assert.deepEqual(cards.map(tool => tool.name), ['cards_acme_discover_mcp_servers'])
      assert.equal(cards[0].sourceInfo.path, join(owner, 'vendor/server-cards/bundled.js'))
      assert.equal(cards[0].annotations?.readOnlyHint, true)
      assert.deepEqual(fullTools, [])
    }
  })
}

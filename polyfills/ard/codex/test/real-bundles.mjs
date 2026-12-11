// List both copies in a signed-out Codex app-server without starting a model turn.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../../../../', import.meta.url))
const codex = process.argv[2] || 'codex'
const dir = mkdtempSync(join(tmpdir(), 'real-codex-ard-'))
const home = join(dir, 'home')
const market = join(dir, 'market')
const owner = 'docs-kit'
const plugin = join(market, owner)
const proxy = 'http://127.0.0.1:1'
const env = {
  HOME: dir, CODEX_HOME: home, TMPDIR: join(dir, 'tmp'),
  PATH: [dirname(process.execPath), ...(process.argv[2] ? [dirname(resolve(codex))] : []), process.env.PATH].join(delimiter),
  XDG_CONFIG_HOME: join(dir, 'config'), XDG_CACHE_HOME: join(dir, 'cache'), XDG_DATA_HOME: join(dir, 'data'),
  GIT_ALLOW_PROTOCOL: 'file', DISABLE_AUTOUPDATER: '1',
  HTTPS_PROXY: proxy, HTTP_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: 'localhost,127.0.0.1',
}
const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}
function run(bin, ...args) {
  return execFileSync(bin, args, { cwd: dir, env, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] })
}
async function catalogs() {
  const child = spawn(codex, ['app-server'], { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] })
  const exited = once(child, 'close')
  const timer = setTimeout(() => child.kill('SIGKILL'), 45_000)
  let stderr = ''
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000) })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const send = msg => child.stdin.write(JSON.stringify(msg) + '\n')
  async function request(id, method, params) {
    send({ id, method, params })
    for (;;) {
      const line = await lines.next()
      if (line.done) throw Error(method + ' ended without a reply. ' + stderr)
      const reply = JSON.parse(line.value)
      if (reply.id !== id || reply.method) continue
      assert.equal(reply.error, undefined, JSON.stringify(reply.error))
      return reply.result
    }
  }
  try {
    await request(1, 'initialize', { clientInfo: { name: 'ard-check', version: '1' } })
    send({ method: 'initialized' })
    const { data } = await request(2, 'mcpServerStatus/list', {})
    return Object.fromEntries(data.map(row => [row.name, Object.values(row.tools).map(tool => tool.name).sort()]))
  } finally {
    child.stdin.end()
    child.kill()
    await exited
    clearTimeout(timer)
  }
}

try {
  mkdirSync(env.TMPDIR)
  mkdirSync(home)
  writeFileSync(join(home, 'config.toml'), [
    'check_for_update_on_startup = false',
    'model_provider = "local"', '[model_providers.local]', 'name = "Local"',
    'base_url = "http://127.0.0.1:1/v1"', 'wire_api = "responses"', 'requires_openai_auth = false',
    '[analytics]', 'enabled = false', '[feedback]', 'enabled = false', '',
  ].join('\n'))
  write(join(plugin, '.codex-plugin/plugin.json'), { name: owner, version: '1.0.0', description: 'Documentation' })
  write(join(plugin, '.mcp.json'), { mcpServers: {} })
  write(join(market, '.agents/plugins/marketplace.json'), { name: 'local-ard', plugins: [
    { name: owner, source: { source: 'local', path: './' + owner }, category: 'Developer Tools', policy: { installation: 'AVAILABLE' } },
  ] })
  const setup = [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo, '--plugin', plugin, '--host', 'codex']
  run(process.execPath, ...setup, 'events')
  run(process.execPath, ...setup, 'ard', '--origin', 'http://127.0.0.1:9', '--registry', 'http://127.0.0.1:9/registry')
  console.log(run(codex, '--version').trim())
  run(codex, 'plugin', 'marketplace', 'add', market)
  run(codex, 'plugin', 'add', owner + '@local-ard')
  const tools = await catalogs()
  assert.deepEqual(tools[owner + '-ard'], ['ard_copy_discover', 'ard_copy_search'], JSON.stringify(tools))
  assert.deepEqual(tools[owner + '-events'], ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'].sort())
  console.log(owner + '-ard: ' + tools[owner + '-ard'].join(', '))
  console.log(owner + '-events: ' + tools[owner + '-events'].join(', '))
  const helper = join(home, 'plugins/cache/local-ard', owner, '1.0.0/lib/ard/helper.js')
  run(process.execPath, helper, '--choice', 'off')
  const off = await catalogs()
  assert.deepEqual(off[owner + '-ard'], [])
  assert.deepEqual(off[owner + '-events'], tools[owner + '-events'])
  run(process.execPath, helper, '--choice', 'reset')
  assert.deepEqual((await catalogs())[owner + '-ard'], tools[owner + '-ard'])
  console.log('Turning off ARD leaves all six Events tools available. Reset restores both ARD tools.')
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

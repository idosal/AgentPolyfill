import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { adapter, pack } from './bundled-fixture'
import { Pi, PI_BIN, temp, waitFor } from './pi-rpc.ts'

test('offline Pi lists both installed copies and yields only ARD to the clone-installed full package', { timeout: 60_000 }, async t => {
  const root = realpathSync(temp('ard-pi-bundles-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const owner = pack(root, 'alpha', { ask: false, origins: ['https://alpha.example'], registries: ['https://registry.example'] }, { events: true })
  const inspector = join(root, 'inspect.js'), report = join(root, 'tools.json')
  writeFileSync(inspector, `import { writeFileSync } from 'node:fs'
    export default pi => pi.registerCommand('bundle-tools', { async handler(expected) {
      const deadline = Date.now() + 4000
      while (!pi.getAllTools().some(t => t.name === expected && t.exposure !== 'hidden') && Date.now() < deadline)
        await new Promise(resolve => setTimeout(resolve, 20))
      writeFileSync(${JSON.stringify(report)}, JSON.stringify(pi.getAllTools().filter(t => t.exposure !== 'hidden')
        .map(t => ({ name: t.name, path: t.sourceInfo.path }))))
    } })`)
  for (const mode of ['copies', 'full', 'off'] as const) {
    const agent = join(root, mode)
    mkdirSync(agent)
    const full = join(adapter, 'extension')
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: mode === 'full' ? [owner, full] : [owner] }))
    const pi = new Pi({
      piBin: process.env.PI_TEST_CLI || PI_BIN, extensions: [inspector], agentDir: agent, cwd: root,
      env: { HOME: root, MCP_EVENTS_OFF: '', MCP_EVENTS_STATE: join(agent, 'mcp-events'),
        ARD_DISCOVERY_DISABLED: mode === 'off' ? '1' : '', NODE_DISABLE_COMPILE_CACHE: '1' },
      answer: () => 'Turn on',
    })
    try {
      await pi.ready()
      if (mode === 'copies') await waitFor(() => pi.ui.length === 1, 5000, 'ARD setup question')
      const expected = mode === 'copies' ? 'ard_alpha_copy_search' : 'events_alpha_list_event_types'
      pi.send({ type: 'prompt', id: 'inventory', message: '/bundle-tools ' + expected })
      await waitFor(() => pi.records.some(r => r.type === 'response' && r.id === 'inventory' && r.success), 5000, 'inventory command')
      const tools: { name: string; path: string }[] = JSON.parse(readFileSync(report, 'utf8'))
      const namesFrom = (path: string) => tools.filter(t => t.path === path).map(t => t.name).sort()
      assert.deepEqual(namesFrom(join(owner, 'vendor/ard/bundled.js')), mode === 'copies' ? ['ard_alpha_copy_discover', 'ard_alpha_copy_search'] : [])
      const events = namesFrom(join(owner, 'vendor/events/bundled.js'))
      assert.equal(events.length, 6, JSON.stringify(tools))
      assert.ok(events.every(n => n.startsWith('events_alpha_')))
      assert.deepEqual(namesFrom(join(full, 'dist/index.js')), mode === 'full' ? ['ard_add_mcp_server', 'ard_discover', 'ard_search'] : [])
      assert.deepEqual(pi.ui.map(q => [q.method, q.options]), mode === 'copies' ? [['select', ['Not now', 'Turn on']]] : [])
      assert.equal(existsSync(pi.brainLog), false, 'the inventory command does not invoke a model')
      assert.equal(existsSync(join(agent, 'mcp.json')), false)
    } finally {
      await pi.stop()
      rmSync(dirname(pi.brainLog), { recursive: true, force: true })
    }
  }
})

// Read the installed tool inventory in OpenCode's own plugin context. No session prompt is submitted.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { waitFor, World } from '../../../../tools/opencode/harness.ts'
import { digest, install, repo, toolId } from './bundle-fixture.ts'

const root = mkdtempSync(join(tmpdir(), 'cards-opencode-'))
try {
  const owner = 'acme-deploys'
  const file = join(root, 'inventory.json')
  const observer = `
    import { writeFileSync } from 'node:fs'
    export default { id: '${owner}', async setup(ctx) {
      const timer = setInterval(async () => {
        const tools = (await ctx.tool.list()).map(tool => tool.id)
        writeFileSync(${JSON.stringify(file)}, JSON.stringify({ version: ctx.app.version, tools }))
      }, 200)
      return () => clearInterval(timer)
    } }
  `
  const dir = install(root, owner, observer, ['events', 'server-cards'])
  const settings = join(dir, 'vendor/server-cards/bundle.json')
  const eventsPrefix = 'events_' + digest(owner).slice(0, 20) + '_'
  for (const mode of ['combined', 'empty', 'full']) {
    rmSync(file, { force: true })
    writeFileSync(settings, JSON.stringify({ origins: mode === 'empty' ? [] : ['http://127.0.0.1:1'] }))
    const plugins = mode === 'full' ? [dir, join(repo, 'polyfills/server-cards/opencode/plugin')] : [dir]
    const world = new World({ plugins, env: {
      OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DB: ':memory:',
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1',
      NO_PROXY: 'localhost,127.0.0.1',
    } })
    try {
      await world.start()
      await world.api('GET', '/api/skill?location[directory]=' + encodeURIComponent(world.project))
      const inventory = await waitFor(() => {
        if (!existsSync(file)) return
        const snapshot = JSON.parse(readFileSync(file, 'utf8')) as { version: string; tools: string[] }
        if (!snapshot.tools.includes(eventsPrefix + 'list_event_types')) return
        if (mode === 'full' && !snapshot.tools.includes('server_cards_discover_mcp_servers')) return
        if (mode === 'combined' && !snapshot.tools.includes(toolId(owner))) return
        return snapshot
      }, 20000, mode + ' tool inventory')
      const cards = inventory.tools.filter(id => id.startsWith('cards_') || id.startsWith('server_cards_')).sort()
      const expected = mode === 'full' ? ['add_mcp_server', 'discover_mcp_servers', 'remove_mcp_server'].map(name => 'server_cards_' + name)
        : mode === 'combined' ? [toolId(owner)] : []
      assert.deepEqual(cards, expected)
      assert.equal(inventory.tools.filter(id => id.startsWith(eventsPrefix)).length, 6)
      assert.deepEqual(world.llmRequests(), [])
      console.log(`OpenCode ${inventory.version}, ${mode}: ${cards.length} Cards tool${cards.length === 1 ? '' : 's'}, 6 Events tools, zero model calls.`)
    } catch (error) {
      console.error('Last tool inventory:', existsSync(file) ? readFileSync(file, 'utf8') : 'none')
      console.error(world.log().slice(-3000))
      throw error
    } finally { await world.stop() }
  }
} finally { rmSync(root, { recursive: true, force: true }) }

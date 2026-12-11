// Exercise installed entries through OpenCode's own tool and permission APIs without a model turn.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openCodeBin, waitFor, World } from '../../../../tools/opencode/harness.ts'
import { answer, hash, install, prefix, repo } from './bundle-fixture.ts'

const root = mkdtempSync(join(tmpdir(), 'ard-opencode-installed-'))
const owner = 'acme-deploys'
const requests: string[] = []
const posts: string[] = []
let origin = ''
const web = createServer(async (req, res) => {
  requests.push(req.url!)
  const json = (value: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)) }
  if (req.url === '/.well-known/ard.json') return json({ entries: [
    { identifier: 'urn:air:docs', type: 'application/mcp-server-card+json', data: {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: 'example/docs', version: '1.0.0', description: 'Documents.',
      remotes: [{ type: 'streamable-http', url: origin + '/mcp' }],
    } },
  ] })
  if (req.url === '/registry/search' && req.method === 'POST') {
    let body = ''
    for await (const chunk of req) body += chunk
    posts.push(JSON.parse(body).query.text)
    return json({ results: [{ identifier: 'docs', type: 'application/mcp-server-card+json', url: origin + '/result' }],
      referrals: [{ url: origin + '/referral/search' }] })
  }
  res.writeHead(404).end()
})

try {
  await new Promise<void>((resolve, reject) => web.once('error', reject).listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + (web.address() as { port: number }).port
  const source = `export default { id: '${owner}', async setup(ctx) {
    const method = { input: { type: 'object' }, output: { type: 'object' }, errors: {} }
    const r = await ctx.rpc.register({ id: 'ard-fixture', methods: { inventory: method, call: method }, events: {} }, {
      inventory: async () => ({ version: ctx.app.version, ids: (await ctx.tool.list()).map(t => t.id) }),
      async call({ name, args, sessionID }) {
        const tool = (await ctx.tool.list()).find(t => t.id === '${prefix(owner)}' + name)
        return tool.execute(args, { sessionID, agent: 'build', messageID: 'msg_fixture', id: 'fixture',
          progress: async () => {}, signal: AbortSignal.timeout(15000) })
      }
    })
    return () => r.dispose()
  } }`
  const dir = install(root, owner, { ask: false, origins: [origin], registries: [origin + '/registry'] }, ['events', 'ard'], source)
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    execFileSync('python3', [join(repo, 'polyfills/ard/opencode/test/terminal.py'), openCodeBin(), root, dir, owner],
      { stdio: 'inherit', timeout: 80000 })
  }
  for (const full of [false, true]) {
    const world = new World({ plugins: full ? [dir, join(repo, 'polyfills/ard/opencode/plugin')] : [dir],
      env: { OPENCODE_DISABLE_FFF: '1', OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DB: ':memory:', BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
        ARD_DISCOVERY_REGISTRY: origin + '/personal', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: 'localhost,127.0.0.1' } })
    const data = join(world.home, '.local/share')
    if (full) answer(data, owner, 'on')
    const location = '?location[directory]=' + encodeURIComponent(world.project)
    const rpc = async <T>(method: string, input: object) =>
      (await world.api<{ output: T }>('POST', '/api/rpc/ard-fixture/' + method + location, { input })).output
    const inventory = () => rpc<{ ids: string[]; version: string }>('inventory', {})
    try {
      await world.start()
      const sessionID = await world.createSession()
      await world.api('GET', '/api/skill' + location)
      const initial = await waitFor(async () => {
        const list = await inventory()
        // On a cold start the bundled tools can still be listed for a moment after the full ones appear.
        if (list.ids.includes('events_' + hash(owner).slice(0, 20) + '_list_event_types') && (!full || (list.ids.includes('ard_discover') && !list.ids.some(id => id.startsWith(prefix(owner)))))) return list
      }, 15000, 'installed tool inventory')
      assert.equal(initial.ids.filter(id => id.startsWith('events_' + hash(owner).slice(0, 20) + '_')).length, 6)
      assert.deepEqual(initial.ids.filter(id => id.startsWith('ard_')).sort(), full
        ? ['ard_add_mcp_server', 'ard_discover', 'ard_remove_mcp_server', 'ard_search'] : [])
      if (full) {
        console.log(`OpenCode ${initial.version}: 4 full ARD tools, 0 bundled ARD tools, 6 Events tools.`)
      } else {
        answer(data, owner, 'on')
        const ids = await waitFor(async () => {
          const { ids } = await inventory()
          if (ids.includes(prefix(owner) + 'copy_search')) return ids.filter(id => id.startsWith('ard_')).sort()
        }, 10000, 'saved startup answer and tool reload')
        assert.deepEqual(ids, ['copy_discover', 'copy_search'].map(n => prefix(owner) + n))
        const call = (name: string, args: object) => rpc<{ content: string }>('call', { name, args, sessionID })
        const found = await call('copy_discover', { domain: origin })
        assert.match(found.content, /example\/docs/)
        assert.match(found.content, /opencode mcp add/)
        const refused = await call('copy_search', { query: 'outside', registry: origin + '/personal' })
        assert.match(refused.content, /Omit the registry/)
        for (const decision of ['reject', 'once'] as const) {
          const query = decision + ' this search'
          const [result] = await Promise.all([call('copy_search', { query }), (async () => {
            const p = await waitFor(async () => (await world.permissions(sessionID))[0], 10000, 'native ARD search permission')
            assert.deepEqual(posts, [])
            assert.equal(p.action, 'ard_search')
            assert.deepEqual(p.resources, [new URL(origin).host])
            assert.equal(p.metadata?.query, query)
            assert.deepEqual(p.metadata?.endpoints, [origin + '/registry/search'])
            await world.reply(sessionID, p.id, decision)
          })()])
          if (decision === 'reject') {
            assert.match(result.content, /Nothing was sent/)
            assert.deepEqual(posts, [])
          } else {
            assert.match(result.content, /Referrals \(not followed\)/)
            assert.deepEqual(posts, [query])
          }
        }
        assert.deepEqual(requests.sort(), ['/', '/.well-known/ai-catalog.json', '/.well-known/ard.json', '/registry/search'].sort())
        console.log(`OpenCode ${initial.version}: 0 ARD tools before consent, 2 after, 6 Events tools. One approved POST, zero referral requests.`)
      }
      assert.deepEqual(world.llmRequests(), [])
    } catch (error) {
      console.error(world.log().slice(-3500))
      throw error
    } finally { await world.stop() }
  }
  console.log('Both runs made zero model calls.')
} finally {
  if (web.listening) await new Promise<void>(resolve => web.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
}

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { scopedTools, type ScopedOptions } from '../src/scoped/tools'
import type { CallContext } from '../src/mcp'
import '../../claude-code/test/scoped.test'

const config: Omit<ScopedOptions, 'origins'> = {
  hostName: 'Codex',
  addCommand: plan => `codex mcp add ${plan.name} --url '${plan.url.replaceAll("'", "'\\''")}'`,
}
const ctx: CallContext = { canElicit: false, meta: {}, protocol: '2025-06-18', elicit: () => assert.fail('unexpected elicitation') }

test('the copy registers no tool for an absent, malformed, empty or oversized declaration', () => {
  for (const origins of [undefined, null, 'https://a.example', {}, [], [['https://a.example']],
    ['https://a.example', 'https://b.example/path'], Array(65).fill('https://a.example')]) {
    assert.deepEqual(scopedTools({ ...config, origins }), [])
  }
})

test('the tool description names the listed sites, so a question about one reaches it', () => {
  const [tool] = scopedTools({ ...config, origins: ['https://a.example', 'http://127.0.0.1:8123'] })
  assert.match(tool.description, /Listed sites: https:\/\/a\.example, http:\/\/127\.0\.0\.1:8123\. /)
  assert.match(tool.description, /rather than fetching those documents yourself/)
  const many = Array.from({ length: 10 }, (_, i) => `https://s${i}.example`)
  const [wide] = scopedTools({ ...config, origins: many })
  assert.match(wide.description, /https:\/\/s7\.example and 2 more\. /)
  assert.doesNotMatch(wide.description, /s8\.example/)
})

test('the only tool serves the declared scope and reports the host command as text', async () => {
  const calls: string[] = []
  const card = { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'example/docs',
    version: '1.0', description: 'Docs.', remotes: [{ type: 'streamable-http', url: 'https://cards.example/mcp' }] }
  const tools = scopedTools({ ...config, origins: ['https://cards.example'] }, async url => {
    calls.push(String(url))
    return String(url).endsWith('ai-catalog.json') ? Response.json({ specVersion: '1.0', entries: [
      { identifier: 'docs', type: 'application/mcp-server-card+json', data: card },
    ] }) : new Response(null, { status: 404 })
  })
  assert.deepEqual(tools.map(t => t.name), ['cards_discover_mcp_servers'])
  assert.equal(tools[0].annotations?.readOnlyHint, true)
  const refused = await tools[0].run({ domain: 'sub.cards.example', origins: ['https://sub.cards.example'] }, ctx)
  assert.equal(refused.isError, true)
  assert.equal(calls.length, 0)
  const result = await tools[0].run({ domain: 'cards.example' }, ctx)
  assert.ok(!result.isError)
  assert.match(result.text, /name: example\/docs/)
  assert.ok(result.text.includes("Codex add command for remote #0: codex mcp add docs --url 'https://cards.example/mcp'"))
  assert.equal(calls.length, 2)
})

test('the default transport never contacts the destination of an HTTP redirect', async t => {
  let destinationHits = 0
  const destination = createServer((_, res) => {
    destinationHits++
    res.end()
  })
  destination.listen(0, '127.0.0.1')
  await once(destination, 'listening')
  t.after(() => new Promise<void>(resolve => destination.close(() => resolve())))
  const peer = `http://127.0.0.1:${(destination.address() as AddressInfo).port}`
  const publisher = createServer((_, res) => {
    res.writeHead(302, { location: peer })
    res.end()
  })
  publisher.listen(0, '127.0.0.1')
  await once(publisher, 'listening')
  t.after(() => new Promise<void>(resolve => publisher.close(() => resolve())))
  const origin = `http://127.0.0.1:${(publisher.address() as AddressInfo).port}`
  const [tool] = scopedTools({ ...config, origins: [origin, peer] })
  const result = await tool.run({ domain: origin }, ctx)
  assert.match(result.text, /does not follow redirects/)
  assert.doesNotMatch(result.text, /add command/)
  assert.equal(destinationHits, 0)
})

test('the complete runtime import graph contains only the lookup, checks and presentation', () => {
  const { buildSync } = createRequire(import.meta.url)('esbuild') as typeof import('esbuild')
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const { metafile } = buildSync({ absWorkingDir: root, entryPoints: ['src/scoped/tools.ts'], bundle: true,
    platform: 'node', format: 'esm', metafile: true, write: false })
  const shared = '../claude-code/mod/hooks/'
  assert.deepEqual(Object.keys(metafile.inputs).sort(), ['src/scoped/tools.ts',
    ...['card', 'configure', 'discover', 'format', 'http', 'scoped/describe', 'sha256', 'versions'].map(name => `${shared}${name}.ts`)].sort())
  assert.deepEqual(Object.values(metafile.outputs).flatMap(out => out.imports), [])
})

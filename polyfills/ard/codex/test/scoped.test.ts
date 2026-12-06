import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { CallContext } from '../../../server-cards/codex/src/mcp'
import { scopedTools } from '../src/scoped/tools'
import '../../claude-code/test/scoped.test'

test('the MCP form requires an explicit decision for each search and names the query and destinations', async () => {
  const calls: string[] = []
  const tools = scopedTools({ hostName: 'Codex', registries: ['https://r.example/a'] }, async url => {
    calls.push(String(url))
    return Response.json({ results: [], referrals: [{ url: 'https://peer.example/search' }] })
  })
  const [search] = tools
  let asked = 0
  const ctx: CallContext = { protocol: '2025-11-25', meta: {}, canElicit: true, elicit: async (message, schema) => {
    assert.ok(message.includes('https://r.example/a/search'))
    assert.ok(message.includes('"find docs"'))
    assert.deepEqual((schema.properties as any).decision.oneOf.map((c: { const: string }) => c.const), ['no', 'search'])
    return ++asked === 1 ? { action: 'accept', content: { decision: 'search' } } : { action: 'decline' }
  } }
  const args = { query: 'find docs' }
  assert.equal((await search.run({ ...args, registry: 'https://override.example' }, ctx)).isError, true)
  assert.equal((await search.run(args, { ...ctx, canElicit: false })).isError, true)
  assert.deepEqual(calls, [])
  assert.match((await search.run(args, ctx)).text, /https:\/\/peer.example\/search/)
  assert.equal((await search.run(args, ctx)).isError, true)
  assert.equal(asked, 2)
  assert.deepEqual(calls, ['https://r.example/a/search'])
})

test('neither scoped entry point ships a configuration reader, writer, filesystem or process runner', () => {
  const { buildSync } = createRequire(import.meta.url)('esbuild') as typeof import('esbuild')
  const root = fileURLToPath(new URL('../..', import.meta.url))
  for (const entry of ['src/scoped/tools.ts', '../claude-code/mod/hooks/scoped/tools.ts']) {
    const built = buildSync({ absWorkingDir: root, entryPoints: [entry], bundle: true, platform: 'node', format: 'esm',
      metafile: true, write: false, logLevel: 'silent' })
    const [out] = Object.values(built.metafile.outputs)
    assert.deepEqual(out.imports, [])
    assert.ok(!Object.keys(out.inputs).some(p => /\/(codex|host|register|main)\.ts$/.test(p)))
    assert.doesNotMatch(built.outputFiles[0].text, /\b(?:process\.env|writeEntry|isNameTaken|configPath)\b/)
  }
})

test('a real HTTP redirect cannot forward the approved search body', async t => {
  const { createServer } = await import('node:http')
  const calls: string[] = []
  const server = createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`)
    if (req.url === '/api/search') res.writeHead(307, { location: '/unlisted' })
    res.end()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const [tool] = scopedTools({ hostName: 'Codex', registries: [`http://127.0.0.1:${addr.port}/api`] })
  const result = await tool.run({ query: 'find docs' }, { protocol: '2025-11-25', meta: {}, canElicit: true,
    elicit: async () => ({ action: 'accept', content: { decision: 'search' } }) })
  assert.match(result.text, /does not follow redirects/)
  assert.deepEqual(calls, ['POST /api/search'])
})

test('Antigravity search uses the host approval hook for the exact call', async () => {
  const calls: string[] = []
  const fetchImpl: typeof fetch = async url => { calls.push(String(url)); return Response.json({ results: [] }) }
  const ctx: CallContext = { protocol: '2025-11-25', meta: {}, canElicit: true, elicit: async () => assert.fail('unexpected MCP form') }
  const options = { hostName: 'Antigravity', registries: ['https://r.example'] }
  const [ungated] = scopedTools(options, fetchImpl)
  assert.equal((await ungated.run({ query: 'approved words' }, ctx)).isError, true)
  const [tool] = scopedTools({ ...options, approveSearch: async (plan, args, context) => {
    assert.equal(context, ctx)
    assert.deepEqual(plan.endpoints, ['https://r.example/search'])
    return args.ticket === 'host-ticket' && plan.query === 'approved words'
  } }, fetchImpl)
  assert.equal((await tool.run({ query: 'different words', ticket: 'host-ticket' }, ctx)).isError, true)
  assert.deepEqual(calls, [])
  assert.ok(!(await tool.run({ query: 'approved words', ticket: 'host-ticket' }, ctx)).isError)
  assert.deepEqual(calls, ['https://r.example/search'])
})

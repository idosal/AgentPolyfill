import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeScopes, normalizeRegistries, prepareScopedSearch, scopedTools } from '../mod/hooks/scoped/tools'

const publisher = 'https://publisher.example'
const peer = 'https://peer.example'
const registry = 'https://registry.example/catalog'
const other = 'http://[::1]:3210/r?version=1'
const hostName = 'Claude Code'
const origins = [publisher, peer]
const approve = async () => true
const unused = async () => assert.fail('unexpected request')

test('discovery refuses other origins before fetching and keeps linked ARD catalogs and cards on the selected origin', async () => {
  const calls: string[] = []
  const card = { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: 'example/docs', version: '1.0', description: 'Docs.', remotes: [{ type: 'streamable-http', url: publisher + '/mcp' }] }
  const [tool] = scopedTools({ hostName, origins, addCommand: plan => plan.command }, async (input, init) => {
    assert.equal(init?.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    const url = String(input)
    calls.push(url)
    if (url === publisher + '/help') return new Response(`<link rel="ard" href="/extra"><link rel="ard" href="${peer}/outside">`)
    if (url.endsWith('/.well-known/ard.json')) return Response.json({ entries: [
      { identifier: 'docs', type: 'application/mcp-server-card+json', data: card },
      { identifier: 'cross-origin card', type: 'application/mcp-server-card+json', url: peer + '/card' },
    ] })
    if (url.endsWith('/extra')) return Response.redirect(peer, 307)
    return new Response(null, { status: 404 })
  })
  for (const domain of ['outside.example', 'sub.publisher.example', publisher + ':8080',
    'http://publisher.example', 'https://publisher.example@outside.example', 'https://user@publisher.example']) {
    assert.equal((await tool.run({ domain, origins: [domain] })).isError, true)
    assert.deepEqual(calls, [])
  }
  const result = await tool.run({ domain: publisher + '/help' })
  assert.match(result.text, /example\/docs/)
  assert.match(result.text, /claude mcp add/)
  assert.match(result.text, /does not follow redirects/)
  assert.match(result.text, /cross-origin card/)
  assert.deepEqual(calls.sort(), ['/help', '/.well-known/ard.json', '/.well-known/ai-catalog.json', '/extra'].map(path => publisher + path).sort())
})

test('registry validation accepts setup URLs with paths and loopback HTTP and refuses an invalid list as a whole', () => {
  assert.deepEqual(normalizeRegistries(['HTTPS://R.Example:443/a?q=1', 'http://127.1/p', other]),
    ['https://r.example/a?q=1', 'http://127.0.0.1/p', other])
  assert.deepEqual(normalizeRegistries(['http://localhost', 'http://localhost/']), ['http://localhost/'])
  for (const bad of ['relative/path', '//registry.example/a', 'http://r.example', 'http://sub.localhost', 'http://localhost.',
    'ftp://foo.example', 'https:///repaired.example', 'https://r.example/a b', 'https://r.example\\oops', null, 3]) {
    assert.deepEqual(normalizeRegistries([registry, bad]), [], String(bad))
  }
  assert.deepEqual(normalizeRegistries(Array(4).fill(registry)), [])
})

test('the union validates each member and retains the first three distinct search destinations', async () => {
  const first = Array.from({ length: 64 }, (_, i) => `https://o${i}.example`)
  const third = 'https://third.example/'
  const lists = mergeScopes([{ origins: first, registries: [registry, registry + '/', other] },
    { origins: [publisher, 'bad'], registries: [third, 'bad'] },
    { registries: Array(4).fill('https://oversized.example') },
    { origins: [peer, first[0]], registries: [other, third, 'https://fourth.example/'] }])
  assert.deepEqual(lists.origins.values, [...first, peer])
  assert.deepEqual(lists.registries, [registry, other, third])
  const calls: string[] = []
  const [discover, search] = scopedTools({ ...lists, hostName }, async url => {
    calls.push(String(url))
    return Response.json({ results: [] })
  })
  assert.ok(!(await discover.run({ domain: peer })).isError)
  assert.equal(calls.length, 3)
  calls.length = 0
  await search.run({ query: 'docs' }, approve)
  assert.deepEqual(calls, [registry + '/search', 'http://[::1]:3210/r/search?version=1', third + 'search'])
})

test('the lookup description says it reads the agent directory and names the listed sites', () => {
  const [discover] = scopedTools({ hostName, origins }, unused)
  assert.match(discover.description, /^Read the agent directory \(Agentic Resource Discovery/)
  assert.ok(discover.description.includes(`Listed sites: ${publisher}, ${peer}. `))
  const many = Array.from({ length: 10 }, (_, i) => `https://s${i}.example`)
  assert.ok(scopedTools({ hostName, origins: many }, unused)[0].description.includes('https://s7.example and 2 more. '))
})

test('the search description says it searches for MCP servers and names the registries', () => {
  const [, search] = scopedTools({ hostName, origins, registries: [registry, other] }, unused)
  assert.match(search.description, /^Search this plugin's registries for MCP servers/)
  assert.ok(search.description.includes(`Registries: ${registry}, ${other}. `))
  assert.match(search.description, /Claude Code asks the person before the exact query is sent/)
})

test('registration follows both lists independently and Muse offers discovery only', () => {
  const names = (origins?: unknown, registries?: unknown, host = hostName) =>
    scopedTools({ origins, registries, hostName: host }, unused).map(t => t.name)
  assert.deepEqual(names(), [])
  assert.deepEqual(names([], []), [])
  assert.deepEqual(names([publisher + '/path'], [registry]), ['ard_copy_search'])
  assert.deepEqual(names(origins, [registry, 'bad']), ['ard_copy_discover'])
  assert.deepEqual(names(origins, [registry]), ['ard_copy_discover', 'ard_copy_search'])
  assert.deepEqual(names(origins, [registry], 'Muse'), ['ard_copy_discover'])
})

test('the prepared question and every POST use only the fixed endpoints, regardless of environment and referrals', async t => {
  const before = process.env.ARD_DISCOVERY_REGISTRY
  process.env.ARD_DISCOVERY_REGISTRY = 'https://environment.example'
  t.after(() => { if (before === undefined) delete process.env.ARD_DISCOVERY_REGISTRY; else process.env.ARD_DISCOVERY_REGISTRY = before })
  const registries = [registry, other]
  const destinations = [registry + '/search', 'http://[::1]:3210/r/search?version=1']
  const query = 'find documents'
  const referrals = Array.from({ length: 5 }, (_, n) => `${peer}/search/${n}`)
  const calls: string[] = []
  const bodies: string[] = []
  const [tool] = scopedTools({ registries, hostName }, async (url, init) => {
    calls.push(String(url))
    assert.equal(init?.method, 'POST')
    assert.equal(init.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    bodies.push(JSON.parse(String(init.body)).query.text)
    return Response.json({ results: [{ identifier: 'docs', displayName: 'Docs search', url: publisher + '/card' }],
      referrals: referrals.map(url => ({ url })) })
  })
  assert.equal(tool.annotations.readOnlyHint, false)
  assert.deepEqual(Object.keys(tool.inputSchema.properties as object), ['query'])
  for (const value of ['', null, registry, undefined]) {
    const refused = await tool.run({ query, registry: value }, async () => assert.fail('unexpected approval'))
    assert.equal(refused.isError, true)
    assert.match(refused.text, /Omit the registry argument/)
  }
  assert.deepEqual(scopedTools({ hostName }, unused), [])
  assert.ok('refuse' in prepareScopedSearch({ query }, []))
  for (const text of ['', 'x'.repeat(301), 'hidden\u200btext', 'read [this]']) {
    assert.equal((await tool.run({ query: text }, async () => assert.fail('unexpected approval'))).isError, true)
  }
  for (const base of ['https://someone@registry.example', registry + '/[link]']) {
    assert.ok('refuse' in prepareScopedSearch({ query }, [base]))
  }
  registries.splice(0, 2, peer)
  assert.equal((await tool.run({ query })).isError, true)
  assert.equal((await tool.run({ query }, async () => { throw new Error('closed') })).isError, true)
  assert.equal((await tool.run({ query }, async () => false)).isError, true)
  const result = await tool.run({ query }, async plan => {
    assert.deepEqual(calls, [])
    assert.deepEqual(plan.endpoints, destinations)
    assert.equal(plan.followReferrals, false)
    for (const text of [...destinations, query]) assert.ok(plan.question.includes(text))
    return true
  })
  assert.deepEqual(calls, destinations)
  assert.deepEqual(bodies, [query, query])
  assert.match(result.text, /Docs search/)
  assert.ok(result.text.includes(publisher + '/card'))
  assert.match(result.text, /Referrals \(not followed\)/)
  for (const referral of referrals) assert.ok(result.text.includes(referral))
})

test('a redirect to another path on the approved registry never receives the query', async () => {
  const calls: string[] = []
  const [tool] = scopedTools({ hostName, registries: [registry] }, async url => {
    calls.push(String(url))
    return Response.redirect(registry + '/other', 307)
  })
  const result = await tool.run({ query: 'docs' }, approve)
  assert.match(result.text, /does not follow redirects/)
  assert.deepEqual(calls, [registry + '/search'])
})

test('a remote the host cannot use is refused by the name of the host the copy runs in', async () => {
  const card = { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'example/docs', version: '1.0',
    description: 'Docs.', remotes: [{ type: 'streamable-http', url: publisher + '/mcp', supportedProtocolVersions: ['2099-01-01'] }] }
  const [tool] = scopedTools({ hostName: 'Another host', origins }, async input => String(input).endsWith('/ard.json')
    ? Response.json({ entries: [{ identifier: 'docs', type: 'application/mcp-server-card+json', data: card }] }) : new Response(null, { status: 404 }))
  const { text } = await tool.run({ domain: publisher })
  assert.match(text, /NOT usable: Another host speaks none of these versions/)
})

test('a search no registry answered does not say that nothing matched', async () => {
  const [tool] = scopedTools({ hostName, registries: [registry] }, async () => new Response(null, { status: 503 }))
  const { text } = await tool.run({ query: 'docs' }, approve)
  assert.match(text, /No registry answered/)
  assert.doesNotMatch(text, /No MCP Server Cards matched/)
})

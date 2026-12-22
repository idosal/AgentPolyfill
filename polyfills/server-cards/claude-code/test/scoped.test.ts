import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD_SCHEMA_URL, CARD_TYPE } from '../mod/hooks/card'
import { CATALOG_TYPE } from '../mod/hooks/discover'
import { formatServer } from '../mod/hooks/format'
import { createScopedDescribe, mergeOrigins, normalizeOrigins, type ScopedOptions } from '../mod/hooks/scoped/describe'

const origin = 'https://cards.example'
const other = 'https://peer.example'
const catalog = `${origin}/.well-known/ai-catalog.json`
const card = { $schema: CARD_SCHEMA_URL, name: 'example/docs', version: '1', description: 'Search the docs.',
  remotes: [{ type: 'streamable-http', url: `${origin}/mcp` }] }
const options: ScopedOptions = { origins: [origin], hostName: 'Claude Code', addCommand: plan => plan.command }

function web(routes: Record<string, () => Response> = {}) {
  const calls: string[] = []
  const fetchImpl: typeof fetch = async (target, init) => {
    assert.equal(init?.redirect, 'manual')
    assert.equal(init?.credentials, 'omit')
    const url = String(target)
    calls.push(url)
    return routes[url]?.() ?? new Response(null, { status: 404 })
  }
  return { calls, fetchImpl }
}

test('a scoped lookup refuses other origins before the first request', async () => {
  const { calls, fetchImpl } = web()
  const describe = createScopedDescribe(options, fetchImpl)!
  for (const target of [other, 'https://sub.cards.example', 'https://cards.example:444/docs',
    'https://cards.example.peer.example/docs', `${other}/https://cards.example`, 'https://cards.example@peer.example/']) {
    assert.match((await describe(target) as { error: string }).error, /does not list/)
    assert.equal(calls.length, 0)
  }
})

test('the shared handler returns the checked cards, their full descriptions and only usable add commands', async () => {
  const { calls, fetchImpl } = web({
    [catalog]: () => Response.json({ specVersion: '1.0', entries: [
      { identifier: 'docs', type: CARD_TYPE, url: '/card' },
      { identifier: 'broken', type: CARD_TYPE, data: { ...card, name: 'invalid' } },
    ] }),
    [`${origin}/card`]: () => Response.json(card),
  })
  const result = await createScopedDescribe(options, fetchImpl)!('HTTPS://CARDS.EXAMPLE:443/docs#about')
  assert.ok('discovery' in result)
  assert.deepEqual(calls.sort(), [catalog, `${origin}/docs`, `${origin}/card`].sort())
  assert.deepEqual(result.discovery.servers[0].card, card)
  assert.equal(result.discovery.servers[1].card, undefined)
  result.discovery.servers.forEach((s, i) => assert.ok(result.text.includes(formatServer(s, i + 1))))
  assert.match(result.text, /Claude Code add command for remote #0: claude mcp add --transport http --scope local docs https:\/\/cards\.example\/mcp/)
  assert.equal(result.text.match(/add command/g)?.length, 1)
  assert.doesNotMatch(result.text, /call add_mcp_server/)
})

test('redirects, linked and nested catalogs and card URLs cannot leave the selected origin, including for a listed peer', async () => {
  const { calls, fetchImpl } = web({
    [catalog]: () => Response.json({ specVersion: '1.0', entries: [
      { identifier: 'nested', type: CATALOG_TYPE, url: `${other}/catalog` },
      { identifier: 'linked-card', type: CARD_TYPE, url: `${other}/card` },
      { identifier: 'redirected-card', type: CARD_TYPE, url: '/redirect' },
    ] }),
    [`${origin}/`]: () => new Response(`<link rel="ai-catalog" href="${other}/page-catalog">`),
    [`${origin}/redirect`]: () => Response.redirect(`${other}/redirect-end`, 302),
  })
  const result = await createScopedDescribe({ ...options, origins: [origin, other] }, fetchImpl)!(origin)
  assert.ok('discovery' in result)
  assert.deepEqual(calls.sort(), [catalog, `${origin}/`, `${origin}/redirect`].sort())
  assert.ok(result.discovery.servers.every(s => !s.card && s.errors.length))
  assert.match(result.text, /does not follow redirects/)
  assert.doesNotMatch(result.text, /add command/)
})

test('a checked card with a required input shows the input and cannot produce a runnable command', async () => {
  const templated = { ...card, remotes: [{ type: 'streamable-http', url: `${origin}/{tenant}`,
    variables: { tenant: { isRequired: true } } }] }
  const { fetchImpl } = web({
    [catalog]: () => Response.json({ specVersion: '1.0', entries: [{ identifier: 'docs', type: CARD_TYPE, data: templated }] }),
  })
  const describe = createScopedDescribe({ ...options, addCommand: () => assert.fail('unresolved input') }, fetchImpl)!
  const result = await describe(origin)
  assert.ok('discovery' in result)
  assert.deepEqual(result.discovery.servers[0].card, templated)
  assert.match(result.text, /No Claude Code add command for remote #0: requires tenant/)
})

test('origin declarations follow setup spelling, canonicalization and the 64-entry member limit', () => {
  assert.deepEqual(normalizeOrigins(['HTTPS://CARDS.Example:443/', origin, 'http://localhost:88/', 'http://127.1', 'http://[::1]/']),
    [origin, 'http://localhost:88', 'http://127.0.0.1', 'http://[::1]'])
  for (const bad of ['cards.example', `${origin}/a/..`, `${origin}//`, `${origin}/?`, `${origin}#`, 'https://@cards.example',
    'https://user:password@cards.example', 'https://cards.example\\', ` ${origin}`, 'https:///', 'http://public.example',
    'http://sub.localhost', 'http://localhost.', 'ftp://cards.example', null, 1]) {
    assert.deepEqual(normalizeOrigins([origin, bad]), [], String(bad))
  }
  assert.deepEqual(normalizeOrigins(Array(65).fill(origin)), [])
})

test('a union retains first-seen order and serves the last origin even when the union exceeds 64', async () => {
  const first = Array.from({ length: 64 }, (_, n) => `https://site-${n}.example`)
  const merged = mergeOrigins([first, [origin, 'bad'], Array(65).fill(origin), [first[0], other.toUpperCase(), other]])
  assert.deepEqual(merged.values, [...first, other])
  const { calls, fetchImpl } = web()
  const describe = createScopedDescribe({ ...options, origins: merged }, fetchImpl)!
  assert.ok('error' in await describe(origin))
  assert.equal(calls.length, 0)
  assert.ok('discovery' in await describe(other))
  assert.equal(calls.length, 2)
})

test('what a remote is refused for names the host the copy runs in', async () => {
  const { fetchImpl } = web({
    [catalog]: () => Response.json({ specVersion: '1.0', entries: [
      { identifier: 'later', type: CARD_TYPE, data: { ...card, remotes: [{ ...card.remotes[0], supportedProtocolVersions: ['2099-01-01'] }] } },
    ] }),
  })
  const result = await createScopedDescribe({ ...options, hostName: 'Another host' }, fetchImpl)!(origin)
  assert.ok('text' in result)
  assert.match(result.text, /NOT usable: Another host speaks none of these versions/)
  assert.match(result.text, /none of which Another host speaks/)
  assert.doesNotMatch(result.text, /Claude Code/)
})

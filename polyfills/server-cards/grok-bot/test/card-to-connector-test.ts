// The built script, run as the skill runs it (node, arguments), against a local web on 127.0.0.1
// that serves an AI Catalog, Server Cards and OAuth metadata.

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../skills/server-card-connector/scripts/card-to-connector.mjs', import.meta.url))
const SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'
const card = (extra: Record<string, unknown>) => ({ $schema: SCHEMA, name: 'com.example/tickets', version: '1.2.0', description: 'Support tickets.', title: 'Example Tickets', ...extra })

const requests: { method?: string; path?: string }[] = []
let origin = ''
let server: ReturnType<typeof createServer>

before(async () => {
  const routes = (o: string): Record<string, unknown> => ({
    '/.well-known/ai-catalog.json': {
      specVersion: '1.0',
      entries: [
        { identifier: 'urn:air:localhost:tickets', type: 'application/mcp-server-card+json', url: `${o}/tickets.json` },
        { identifier: 'urn:air:localhost:open', type: 'application/mcp-server-card+json', url: `${o}/open.json` },
        { identifier: 'urn:air:localhost:search', displayName: 'Example Search', type: 'application/ai-registry+json', url: o + '/registry' }
      ]
    },
    '/.well-known/ard.json': { entries: [
      { identifier: 'urn:air:localhost:ard-only', type: 'application/mcp-server-card+json', url: o + '/oauth.json' },
      { identifier: 'urn:air:localhost:search', displayName: 'Example Search', type: 'application/ai-registry+json', url: o + '/registry' },
      { identifier: 'urn:air:localhost:helper', type: 'application/agent-card+json', url: o + '/helper.json' }
    ] },
    '/tickets.json': card({
      remotes: [
        {
          type: 'streamable-http',
          url: `${o}/mcp`,
          headers: [
            { name: 'Authorization', value: 'Bearer {token}', variables: { token: { isSecret: true, isRequired: true, description: 'Your API token' } } },
            { name: 'X-Region', value: 'eu' }
          ]
        }
      ]
    }),
    '/open.json': card({ name: 'com.example/open', title: 'Open', remotes: [{ type: 'streamable-http', url: `${o}/{workspace}/mcp`, variables: { workspace: { isRequired: true, description: 'Your workspace id' } } }] }),
    '/regions.json': card({ remotes: [{ type: 'streamable-http', url: `${o}/{region}/mcp`, variables: {
      region: { isRequired: true, choices: ['eu', 'us'] }
    } }] }),
    '/unavailable.json': card({ name: 'com.example/unavailable', title: 'Unavailable', remotes: [{ type: 'streamable-http', url: `${o}/unavailable/mcp` }] }),
    '/oauth.json': card({ name: 'com.example/oauth', title: 'OAuthy', remotes: [{ type: 'streamable-http', url: `${o}/oauth/mcp` }] }),
    '/.well-known/oauth-protected-resource/oauth/mcp': { resource: `${o}/oauth/mcp`, authorization_servers: [`${o}/auth`] },
    '/.well-known/oauth-authorization-server/auth': { issuer: `${o}/auth`, authorization_endpoint: `${o}/auth/authorize`, token_endpoint: `${o}/auth/token`, registration_endpoint: `${o}/auth/register` }
  })
  server = createServer((req, res) => {
    requests.push({ method: req.method, path: req.url })
    if (req.url === '/.well-known/oauth-protected-resource/unavailable/mcp') { res.writeHead(503).end(); return }
    const body = routes(origin)[req.url ?? '']
    if (body === undefined) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => server.close())

// Asynchronously: the local web runs in this process, so a blocking spawn would never be answered.
const run = (...args: string[]) =>
  new Promise<{ code: number | null; out: string }>(resolve =>
    execFile(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000 }, (err, stdout, stderr) =>
      resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: stdout + stderr }),
    ),
  )

describe('card-to-connector', () => {
  test('card and ARD lookups stop at matching servers even when a draft was requested', async () => {
    for (const args of [[], ['--ard']]) {
      const start = requests.length
      const r = await run(origin, ...args, '--draft-for', '01234567-1234-1234-1234-123456789abc')
      assert.equal(r.code, 0, r.out)
      assert.match(r.out, /servers found; run again with --server/)
      assert.match(r.out, /urn:air:localhost:tickets: Example Tickets, Support tickets\./)
      if (args.length) assert.match(r.out, /urn:air:localhost:ard-only/)
      assert.doesNotMatch(r.out, /grokbot:|Set up this account-wide/)
      const lookups = requests.slice(start)
      assert.ok(lookups.length > 0)
      assert.ok(lookups.every(req => req.method === 'GET' && !req.path?.endsWith('/mcp')))
    }
  })

  test('one server: the URL, a plain header as it is, a secret header to type, and the OAuth answer', async () => {
    const r = await run(origin, '--server', 'urn:air:localhost:tickets')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Add a custom connector → Remote HTTPS/)
    assert.match(r.out, /Name: {2}example-tickets/)
    assert.ok(r.out.includes(`URL:   ${origin}/mcp`), r.out)
    assert.match(r.out, /Header: Authorization = Bearer <token \(Your API token\)> {3}← type this value yourself; it is a secret/)
    assert.match(r.out, /Header: X-Region = eu/)
    assert.match(r.out, /OAuth client id: leave empty \(no OAuth metadata was published/)
    assert.match(r.out, /Note: This URL is not https/)
  })

  test('a card read by its own URL, whose server uses OAuth with dynamic registration', async () => {
    const r = await run(`${origin}/oauth.json`)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /OAuthy \(com\.example\/oauth 1\.2\.0\)/)
    assert.match(r.out, /OAuth client id: leave empty\. The server signs in with OAuth through http:\/\/127\.0\.0\.1:\d+\/auth, which lets clients register themselves/)
  })

  test('an input the card leaves open is asked for with --set, then filled in', async () => {
    const first = await run(origin, '--server', 'com.example/open')
    assert.equal(first.code, 1)
    assert.match(first.out, /--set workspace=<value> {3}\(Your workspace id\)/)
    const second = await run(origin, '--server', 'com.example/open', '--set', 'workspace=acme', '--json')
    assert.equal(second.code, 0, second.out)
    const j = JSON.parse(second.out)
    assert.equal(j.connector.url, `${origin}/acme/mcp`)
    assert.deepEqual(j.connector.headers, [])
  })

  test('a missing public preference stops at discovery until an offered value is supplied', async () => {
    const url = origin + '/regions.json'
    const start = requests.length
    const first = await run(url, '--draft-for', '01234567-1234-1234-1234-123456789abc')
    assert.equal(first.code, 1)
    assert.match(first.out, /one of: eu, us/)
    assert.doesNotMatch(first.out, /grokbot:/)
    assert.deepEqual(requests.slice(start), [{ method: 'GET', path: '/regions.json' }])

    const invalid = await run(url, '--set', 'region=unknown')
    assert.equal(invalid.code, 1)
    const selected = await run(url, '--set', 'region=eu', '--json')
    assert.equal(selected.code, 0, selected.out)
    assert.equal(JSON.parse(selected.out).connector.url, origin + '/eu/mcp')
    assert.ok(requests.slice(start).every(req => req.method === 'GET' && req.path !== '/eu/mcp'))
  })

  test('an ARD-only entry produces the connector fields', async () => {
    const r = await run(origin, '--ard', '--server', 'urn:air:localhost:ard-only', '--json')
    assert.equal(r.code, 0, r.out)
    assert.equal(JSON.parse(r.out).connector.url, origin + '/oauth/mcp')
    assert.deepEqual(JSON.parse(r.out).listedIn, [origin + '/.well-known/ard.json'])
  })

  test('a lookup also names the registries and other entries the site lists, each once, and sends them nothing', async () => {
    const start = requests.length
    const registry = `Also listed: 1 search registry: Example Search (urn:air:localhost:search) at ${origin}/registry. This lookup did not search it.`
    for (const args of [[], ['--server', 'urn:air:localhost:ard-only']]) {
      const r = await run(origin, '--ard', ...args)
      assert.equal(r.code, 0, r.out)
      assert.ok(r.out.includes(registry), r.out)
      assert.ok(r.out.includes('Also listed, and not MCP servers: entries of type application/agent-card+json.'), r.out)
    }
    const json = JSON.parse((await run(origin, '--ard', '--server', 'urn:air:localhost:ard-only', '--json')).out)
    assert.deepEqual(json.registries, [{ identifier: 'urn:air:localhost:search', url: origin + '/registry', displayName: 'Example Search' }])
    assert.deepEqual(json.otherTypes, ['application/agent-card+json'])
    assert.ok(requests.slice(start).every(req => req.method === 'GET' && !req.path?.startsWith('/registry') && req.path !== '/helper.json'))
    const cards = await run(origin)
    assert.ok(cards.out.includes(registry), cards.out)
    assert.doesNotMatch(cards.out, /agent-card/)
    assert.doesNotMatch((await run(`${origin}/oauth.json`)).out, /Also listed/)
  })

  test('a directory that lists only a registry is an answer, not a failure', async () => {
    const entries = [{ identifier: 'urn:air:localhost:search', type: 'application/ai-registry+json', url: '/registry' }]
    const only = createServer((req, res) => {
      if (req.url !== '/.well-known/ard.json') return void res.writeHead(404).end()
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ entries }))
    })
    await new Promise<void>(r => only.listen(0, '127.0.0.1', r))
    const o = `http://127.0.0.1:${(only.address() as AddressInfo).port}`
    try {
      const r = await run(o, '--ard')
      assert.equal(r.code, 0, r.out)
      assert.ok(r.out.includes(`Also listed: 1 search registry: urn:air:localhost:search at ${o}/registry.`), r.out)
      assert.match(r.out, /No valid Server Card found/)
      assert.equal((await run(o)).code, 1)
      entries.push({ identifier: 'urn:air:localhost:gone', type: 'application/mcp-server-card+json', url: '/gone.json' })
      const broken = await run(o, '--ard')
      assert.equal(broken.code, 1, broken.out)
      assert.match(broken.out, /urn:air:localhost:gone[^]*Also listed: 1 search registry/)
    } finally {
      only.close()
    }
  })

  test('the answer names the catalog or ARD directory that lists the server', async () => {
    const ard = await run(origin, '--ard', '--server', 'urn:air:localhost:ard-only')
    assert.equal(ard.code, 0, ard.out)
    assert.ok(ard.out.includes(`The site lists it in ${origin}/.well-known/ard.json.`), ard.out)
    const cards = await run(origin, '--server', 'urn:air:localhost:tickets')
    assert.equal(cards.code, 0, cards.out)
    assert.ok(cards.out.includes(`The site lists it in ${origin}/.well-known/ai-catalog.json.`), cards.out)
    const direct = await run(`${origin}/oauth.json`)
    assert.doesNotMatch(direct.out, /lists it in/)
  })

  test('temporary failure checking sign-in is reported as unknown', async () => {
    const r = await run(origin + '/unavailable.json', '--json')
    assert.equal(r.code, 0, r.out)
    assert.equal(JSON.parse(r.out).oauth.kind, 'unknown')
  })

  test('nothing there: it says so', async () => {
    const r = await run("http://127.0.0.1:9/") // a port nothing listens on
    assert.equal(r.code, 1)
    assert.match(r.out, /No valid Server Card found/)
  })
})

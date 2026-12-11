import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, type TestContext } from 'node:test'
import { localWeb } from '../../../server-cards/antigravity/test/harness'
// @ts-expect-error Shared with the standalone real-host script.
import { ardClient, choice, client, discover, hooks, json, owner, search, setup, write } from './bundle-fixture.mjs'
import { ardService } from '../src/bundle-tools'

function rig(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'ard-copy-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const config = join(home, '.gemini/config'), bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/rows"\n', { mode: 0o700 })
  const env = { HOME: home, PATH: bin + ':' + process.env.PATH }
  const rows: object[] = []
  function copy(name: string, settings: object, events = false, version = '0.1.0') {
    const path = join(config, 'plugins', name)
    owner(path, name)
    if (events) {
      const upstream = fileURLToPath(new URL('../../../../events/claude-code/test/fixture-events-server.ts', import.meta.url))
      copyFileSync(upstream, join(path, 'feed.ts'))
      writeFileSync(join(path, 'updates'), '')
      write(join(path, 'mcp_config.json'), { mcpServers: { feed: { command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/feed.ts'],
        env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/updates', FIXTURE_TICKET_DELIVERY: 'push' } } } })
      setup(path, 'events')
    }
    setup(path, 'ard')
    const folder = join(path, 'lib/ard'), file = join(folder, 'bundle.json')
    write(file, settings)
    write(join(folder, 'version.json'), { name: 'mcp-ard-antigravity', version })
    const row = { path, name, file, enabled: true, mcpServers: Object.keys(json(join(path, 'mcp_config.json')).mcpServers) }
    rows.push(row)
    write(join(home, 'rows'), rows)
    return row
  }
  return { home, config, env, copy }
}

function terminal(w: ReturnType<typeof rig>) {
  // The parent process stands in for an attended agy terminal. The installed hooks and server are real.
  const file = join(w.home, 'terminal.cjs')
  writeFileSync(file, `
    const cp = require('node:child_process'), exec = cp.execFileSync
    cp.execFileSync = (file, args, ...rest) => {
      if (file === '/bin/ps' && args[0] === '-ww' && args[2] === String(process.ppid))
        return args.at(-1) === 'comm=' ? '1 ttys01 agy' : 'agy'
      return exec(file, args, ...rest)
    }
    require('node:module').syncBuiltinESMExports()
  `)
  return { ...w.env, NODE_OPTIONS: '--require=' + JSON.stringify(file) }
}

for (const turnOn of [false, true]) test('startup card remembers ' + (turnOn ? 'Turn on even with ask false' : 'Not now by default'), async t => {
  const w = rig(t), env = terminal(w)
  const row = w.copy('alpha', { origins: ['https://example.test'], ...(turnOn ? { ask: false } : {}) })
  const cli = await ardClient(row, env, 'cli')
  try {
    assert.deepEqual(await cli.tools(), ['enable'])
    assert.match(JSON.stringify(cli.hook('SessionStart')), /mcp_alpha_ar_enable/)
    const card = cli.gate('enable')
    assert.equal(card.decision, 'force_ask')
    assert.match(card.reason, /Turn on ARD for alpha\?.*registries.*Not now.*Turn on/)
    if (turnOn) {
      assert.equal((await cli.send('enable', card.overwrite)).isError, false)
      assert.deepEqual(await cli.tools(), [discover])
    } else {
      cli.hook('Stop')
      assert.equal((await cli.send('enable', card.overwrite)).isError, true)
    }
  } finally { await cli.close() }
  const next = await ardClient(row, env, 'cli')
  try {
    assert.deepEqual(next.hook('SessionStart'), {})
    assert.deepEqual(await next.tools(), turnOn ? [discover] : [])
  } finally { await next.close() }
})

test('the server tells the model it reads listed sites\' agent directories and searches the registries', () => {
  const { instructions } = ardService()
  assert.match(instructions, /agent directory/)
  assert.match(instructions, /\/\.well-known\/ard\.json/)
  assert.match(instructions, /search this plugin's ARD registries|searches this plugin's ARD registries/)
})

test('the App offers once, the IDE and unattended CLI stay off, and empty or invalid lists offer nothing', async t => {
  const w = rig(t), row = w.copy('alpha', { ask: false, registries: ['https://r.test'] })
  const app = hooks(row, w.env)
  assert.match(JSON.stringify(app.hook('SessionStart')), /--choice on/)
  assert.deepEqual(app.hook('SessionStart'), {})
  const list = async (surface: string, env = w.env) => {
    const c = await ardClient(row, env, surface)
    try { return await c.tools() } finally { await c.close() }
  }
  assert.deepEqual(await list('app'), [])
  choice(row, w.env, 'on')
  assert.deepEqual(await list('app'), [search])
  assert.deepEqual(await list('cli'), [])
  for (const surface of ['ide', 'cli']) {
    const h = hooks(row, w.env, surface)
    assert.deepEqual(h.hook('SessionStart'), {})
    assert.equal(h.gate(search, { query: 'hello' }).overwrite, undefined)
  }
  choice(row, w.env, 'reset')
  for (const settings of [{}, { origins: ['https://invalid.test/path'], registries: Array(4).fill('https://r.test') }]) {
    write(row.file, settings)
    assert.deepEqual(await list('cli', terminal(w)), [])
    assert.deepEqual(hooks(row, terminal(w), 'cli').hook('SessionStart'), {})
    assert.deepEqual(app.hook('SessionStart'), {})
  }
})

test('lookup and Events list their own tools, leave personal MCP config alone and honor both off switches and full ARD', async t => {
  const w = rig(t), web = await localWeb({
    '/.well-known/ard.json': { body: { entries: [{ identifier: 'urn:air:localhost:docs', type: 'application/mcp-server-card+json', url: '{origin}/card' }] } },
    '/card': { body: { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'com.example/docs', title: 'Docs', description: 'Local Docs.', version: '1.0.0',
      remotes: [{ type: 'streamable-http', url: '{origin}/mcp' }] } },
  })
  t.after(web.close)
  const row = w.copy('alpha', { origins: [web.origin] }, true)
  const personal = join(w.config, 'mcp_config.json')
  writeFileSync(personal, 'unreadable private MCP configuration')
  choice(row, w.env, 'on')
  const c = await ardClient(row, w.env)
  t.after(() => c.close())
  assert.deepEqual(await c.tools(), [discover])
  assert.equal((await c.lookup('https://unlisted.test')).isError, true)
  const found = await c.lookup(web.origin)
  assert.equal(found.isError, false, found.content[0].text)
  assert.match(found.content[0].text, /Antigravity add command: agy mcp add/)
  assert.equal(readFileSync(personal, 'utf8'), 'unreadable private MCP configuration')
  assert.equal((await c.send('add_mcp_server', {})).isError, true)
  write(personal, { mcpServers: {} })
  const events = await client(row, w.env, 'ev')
  t.after(() => events.close())
  assert.equal((await events.tools()).length, 6)
  assert.doesNotMatch((await events.tools()).join(' '), /ard_copy/)
  const feed = await events.call('list_event_types', {}, randomUUID())
  assert.match(feed, /alpha_feed/)
  assert.doesNotMatch(feed, /alpha_ar\b|alpha_ev\b/)
  assert.ok(existsSync(join(w.home, '.gemini/agentpolyfill/ard-discovery/bundles/choices/alpha.json')))
  assert.ok(!existsSync(join(w.home, '.gemini/agentpolyfill/mcp-events/bundles/choices/alpha.json')))
  assert.match(choice(row, w.env, 'off'), /ARD is off for alpha/)
  assert.deepEqual(await c.tools(), [])
  choice(row, w.env, 'on')
  const settings = join(w.home, '.gemini/agentpolyfill/ard-discovery/settings.json')
  write(settings, { ARD_DISCOVERY_DISABLED: '1' })
  assert.deepEqual(await c.tools(), [])
  assert.equal((await events.tools()).length, 6)
  write(settings, {})
  owner(join(w.config, 'plugins/ard-discovery'), 'ard-discovery')
  assert.deepEqual(await c.tools(), [])
  write(join(w.config, 'config.json'), { plugins: { 'ard-discovery': { enabled: false } } })
  assert.deepEqual(await c.tools(), [discover])
})

test('each registry POST requires a fresh approval of its exact query and endpoints and leaves referrals as text', async t => {
  const w = rig(t), other = await localWeb({})
  t.after(other.close)
  const web = await localWeb({ '/catalog/search': { body: { results: [{
    identifier: 'urn:air:localhost:ci', type: 'application/mcp-server-card+json', url: other.origin + '/card', displayName: 'CI',
  }], referrals: [{ url: other.origin + '/next' }] } } })
  t.after(web.close)
  const declared = { registries: [web.origin + '/catalog'] }
  const row = w.copy('alpha', declared)
  const env = { ...w.env, ARD_DISCOVERY_REGISTRY: other.origin }
  choice(row, env, 'on')
  const c = await ardClient(row, env)
  t.after(() => c.close())
  assert.deepEqual(await c.tools(), [search])
  const args = { query: 'find CI' }
  assert.equal(c.gate(search, { ...args, registry: other.origin }).decision, 'deny')
  assert.equal((await c.send(search, args)).isError, true)
  const card = () => {
    const gate = c.gate(search, args)
    assert.equal(gate.decision, 'force_ask', gate.reason)
    assert.ok(gate.reason.includes(web.origin + '/catalog/search'))
    assert.match(gate.reason, /Query: "find CI"/)
    return { ...args, ...gate.overwrite }
  }
  const declined = card()
  c.hook('PreInvocation')
  assert.equal((await c.send(search, declined)).isError, true)
  assert.equal((await c.send(search, { ...card(), query: 'different' })).isError, true)
  const changed = card()
  write(row.file, { registries: [other.origin] })
  assert.equal((await c.send(search, changed)).isError, true)
  write(row.file, declared)
  assert.equal(web.requests.length, 0)
  const approved = card()
  const result = await c.send(search, approved)
  assert.equal(result.isError, false, result.content[0].text)
  assert.deepEqual(result.content.map((item: {type: string}) => item.type), ['text'])
  assert.match(result.content[0].text, /urn:air:localhost:ci/)
  assert.ok(result.content[0].text.includes(other.origin + '/next'))
  assert.equal((await c.send(search, approved)).isError, true)
  assert.deepEqual(web.requests.map(r => [r.method, r.path, JSON.parse(r.body).query.text]), [['POST', '/catalog/search', args.query]])
  assert.deepEqual(other.requests, [])
})

for (const tie of [false, true]) test('combined scope follows ' + (tie ? 'plugin name' : 'newest version') + ' and excludes private and off owners', async t => {
  const w = rig(t), web = await localWeb({})
  t.after(web.close)
  const a = w.copy('alpha', { origins: [web.origin], registries: [web.origin + '/a'] }, false, tie ? '1.10.0' : '1.9.0')
  const b = w.copy('beta', { registries: ['/b', '/c', '/d'].map(p => web.origin + p) }, false, '1.10.0')
  const solo = w.copy('solo', { combine: false, origins: ['https://solo.test'] }, false, '2.0.0')
  const off = w.copy('never', { ask: false, origins: ['https://never.test'], registries: ['https://never.test'] }, false, '3.0.0')
  for (const row of [a, b, solo]) choice(row, w.env, 'on')
  const leader = await ardClient(tie ? a : b, w.env)
  t.after(() => leader.close())
  const follower = await ardClient(tie ? b : a, w.env)
  t.after(() => follower.close())
  const privateCopy = await ardClient(solo, w.env)
  t.after(() => privateCopy.close())
  assert.deepEqual(await leader.tools(), [discover, search])
  assert.deepEqual(await follower.tools(), [])
  assert.deepEqual(await privateCopy.tools(), [discover])
  assert.match((await privateCopy.lookup(web.origin)).content[0].text, /does not list/)
  assert.equal((await leader.lookup(web.origin)).isError, false)
  for (const domain of ['https://solo.test', 'https://never.test']) assert.match((await leader.lookup(domain)).content[0].text, /does not list/)
  const card = leader.gate(search, { query: 'docs' })
  assert.equal(card.decision, 'force_ask')
  for (const p of ['/a', '/b', '/c']) assert.ok(card.reason.includes(web.origin + p + '/search'), card.reason)
  assert.doesNotMatch(card.reason, /never\.test|\/d\/search/)
  choice(off, w.env, 'off')
  choice(a, w.env, 'off')
  assert.deepEqual(await leader.tools(), tie ? [] : [search])
})

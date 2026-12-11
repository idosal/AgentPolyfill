import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { localWeb } from './harness'
import { addCommand } from '../src/bundle-tools'
import type { Plan } from '../../claude-code/mod/hooks/configure'
// @ts-expect-error Shared with the standalone real-host script.
import { adapter, cardsClient, client, json, lookup as name, owner, repo, runHook, setup, write } from './bundle-fixture.mjs'

function rig(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'agy-cards-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const config = join(home, '.gemini/config'), bin = join(home, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'agy'), '#!/bin/sh\n/bin/cat "$HOME/rows"\n', { mode: 0o700 })
  const env = { HOME: home, PATH: bin + ':' + process.env.PATH }
  const rows: object[] = []
  function copy(key: string, origins: string[], events = false, version = '0.1.0') {
    const path = join(config, 'plugins', key)
    owner(path, key)
    if (events) {
      copyFileSync(join(repo, 'polyfills/events/claude-code/test/fixture-events-server.ts'), join(path, 'feed.ts'))
      writeFileSync(join(path, 'updates'), '')
      write(join(path, 'mcp_config.json'), { mcpServers: { feed: { command: 'node', args: ['--no-warnings', '${PLUGIN_ROOT}/feed.ts'],
        env: { FIXTURE_UPSTREAM: '${PLUGIN_ROOT}/updates', FIXTURE_TICKET_DELIVERY: 'push' } } } })
      setup(path, 'events')
    }
    setup(path, 'server-cards')
    const folder = join(path, 'lib/server-cards'), settings = join(folder, 'bundle.json')
    write(settings, { origins })
    write(join(folder, 'version.json'), { name: 'mcp-cards-antigravity', version })
    const row = { path, name: key, enabled: true, mcpServers: Object.keys(json(join(path, 'mcp_config.json')).mcpServers) }
    rows.push(row)
    write(join(home, 'rows'), rows)
    const choice = (value: string) => execFileSync(process.execPath, [join(folder, 'server.mjs'), '--choice', value], { env, encoding: 'utf8' })
    return { ...row, folder, settings, choice }
  }
  return { home, env, config, copy }
}

test('the packaged copy describes only a listed origin, emits a quoted command, and coexists with Events', async t => {
  const other = await localWeb({})
  t.after(other.close)
  const web = await localWeb({
    '/.well-known/ai-catalog.json': { body: { specVersion: '1.0', entries: [{ identifier: 'urn:air:localhost:docs', type: 'application/mcp-server-card+json', url: '{origin}/card.json' }] } },
    '/card.json': { body: { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json', name: 'com.example/docs',
      title: 'Docs', description: 'Documentation.', version: '1.0.0',
      remotes: [{ type: 'streamable-http', url: '{origin}/mcp', headers: [{ name: 'X-Team', value: "O'Brien" }] }] } },
    '/redirect': { status: 302, headers: { location: other.origin }, body: '' },
  })
  t.after(web.close)
  const w = rig(t), row = w.copy('alpha', [web.origin], true)
  const personal = join(w.config, 'mcp_config.json')
  writeFileSync(personal, 'unreadable MCP configuration')
  chmodSync(personal, 0)
  const cards = await cardsClient(row, w.env)
  t.after(() => cards.close())
  const tools = (await cards.request('tools/list')).tools
  assert.deepEqual(tools.map((tool: { name: string }) => tool.name), [name])
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.equal((await cards.lookup(other.origin)).isError, true)
  assert.equal((await cards.request('tools/call', { name: 'add_mcp_server', arguments: {} })).isError, true)
  const found = await cards.lookup(web.origin)
  assert.equal(found.isError, false)
  assert.ok(found.content[0].text.includes("agy mcp add --header 'X-Team: O'\\''Brien' 'docs' '" + web.origin + "/mcp'"), found.content[0].text)
  await cards.lookup(web.origin + '/redirect')
  assert.ok(web.requests.some(r => r.path === '/redirect'))
  assert.deepEqual(other.requests, [])
  chmodSync(personal, 0o600)
  assert.equal(readFileSync(personal, 'utf8'), 'unreadable MCP configuration')
  write(personal, { mcpServers: {} })
  const events = await client(row, w.env, 'ev')
  t.after(() => events.close())
  const feed = await events.call('list_event_types', {}, randomUUID())
  assert.match(feed, /alpha_feed/)
  assert.doesNotMatch(feed, /alpha_sc|alpha_ev|cards_discover/)
})

test('the installed copy withdraws on empty or invalid origins, personal off, global off and full installation', async t => {
  const w = rig(t), row = w.copy('alpha', ['https://docs.test'])
  const cards = await cardsClient(row, w.env)
  t.after(() => cards.close())
  assert.deepEqual(await cards.tools(), [name])
  for (const origins of [[], ['https://docs.test', 'https://bad.test/path'], Array(65).fill('https://docs.test')]) {
    write(row.settings, { origins })
    assert.deepEqual(await cards.tools(), [])
    assert.equal((await cards.lookup('https://docs.test')).isError, true)
  }
  write(row.settings, { origins: ['https://docs.test'] })
  assert.match(row.choice('off'), /off for alpha/)
  assert.deepEqual(await cards.tools(), [])
  row.choice('reset')
  assert.deepEqual(await cards.tools(), [name])
  const settings = join(w.home, '.gemini/agentpolyfill/mcp-server-cards/settings.json')
  write(settings, { MCP_SERVER_CARDS_DISABLED: '1' })
  assert.deepEqual(await cards.tools(), [])
  write(settings, {})
  owner(join(w.config, 'plugins/mcp-events'), 'mcp-events')
  assert.deepEqual(await cards.tools(), [name])
  owner(join(w.config, 'plugins/mcp-server-cards'), 'mcp-server-cards')
  assert.deepEqual(await cards.tools(), [])
  assert.equal((await cards.lookup('https://docs.test')).isError, true)
  write(join(w.config, 'config.json'), { plugins: { 'mcp-server-cards': { enabled: false } } })
  assert.deepEqual(await cards.tools(), [name])
})

for (const tie of [false, true]) test('the installed copies combine by ' + (tie ? 'name' : 'version') + ' and respect separate and off choices', async t => {
  const w = rig(t)
  const web = await localWeb({})
  t.after(web.close)
  const betaWeb = await localWeb({})
  t.after(betaWeb.close)
  const a = w.copy('alpha', [web.origin], false, tie ? '1.10.0' : '1.9.0')
  const b = w.copy('beta', [betaWeb.origin], false, '1.10.0')
  const c = w.copy('private', ['https://solo.test'], false, '2.0.0')
  const d = w.copy('off', ['https://off.test'], false, '3.0.0')
  write(c.settings, { origins: ['https://solo.test'], combine: false })
  d.choice('off')
  const leader = await cardsClient(tie ? a : b, w.env)
  t.after(() => leader.close())
  const follower = await cardsClient(tie ? b : a, w.env)
  t.after(() => follower.close())
  const solo = await cardsClient(c, w.env)
  t.after(() => solo.close())
  assert.deepEqual(await leader.tools(), [name])
  assert.deepEqual(await follower.tools(), [])
  assert.deepEqual(await solo.tools(), [name])
  assert.equal((await leader.lookup(web.origin)).isError, false)
  assert.ok(web.requests.length > 0)
  assert.equal((await leader.lookup(betaWeb.origin)).isError, false)
  assert.ok(betaWeb.requests.length > 0)
  for (const domain of ['https://solo.test', 'https://off.test']) assert.match((await leader.lookup(domain)).content[0].text, /does not list/)
  assert.match((await solo.lookup(web.origin)).content[0].text, /does not list/)
  const count = web.requests.length
  a.choice('off')
  assert.equal((await leader.lookup(web.origin)).isError, true)
  assert.equal(web.requests.length, count)
})

test('an empty owner advertises the lookup only while a claimed peer contributes an origin', async t => {
  const w = rig(t), web = await localWeb({})
  t.after(web.close)
  const leader = w.copy('alpha', []), peer = w.copy('beta', [web.origin])
  const cards = await cardsClient(leader, w.env)
  t.after(() => cards.close())
  assert.deepEqual(await cards.tools(), [name])
  assert.equal((await cards.lookup(web.origin)).isError, false)
  w.copy('later', [web.origin])
  peer.choice('off')
  assert.deepEqual(await cards.tools(), [])
  assert.equal((await cards.lookup(web.origin)).isError, true)
})

function attendedCli(w: ReturnType<typeof rig>) {
  // Only the parent terminal is simulated. The hook command and stdio server run from the installed copy.
  const preload = join(w.home, 'terminal.cjs')
  writeFileSync(preload, `
    const cp = require('node:child_process'), exec = cp.execFileSync
    cp.execFileSync = (file, args, ...rest) => {
      if (file === '/bin/ps' && args[0] === '-ww' && args[2] === String(process.ppid))
        return args.at(-1) === 'comm=' ? '1 ttys01 agy' : 'agy'
      return exec(file, args, ...rest)
    }
    require('node:module').syncBuiltinESMExports()
  `)
  return { ...w.env, NODE_OPTIONS: '--require=' + JSON.stringify(preload) }
}

for (const answer of ['Not now', 'Turn on']) test('the interactive CLI offers the card once and keeps ' + answer, async t => {
  const w = rig(t), web = await localWeb({})
  t.after(web.close)
  const row = w.copy('alpha', [web.origin])
  write(row.settings, { origins: [web.origin], ask: true })
  const env = attendedCli(w)
  const cli = await cardsClient(row, env)
  try {
    assert.deepEqual(await cli.tools(), ['enable'])
    assert.match(JSON.stringify(cli.hook('SessionStart')), /mcp_alpha_sc_enable/)
    const card = cli.gate('enable')
    assert.equal(card.decision, 'force_ask')
    assert.match(card.reason, /Turn on Server Cards for alpha\?.*Not now.*Turn on/)
    assert.ok(card.overwrite.agentpolyfill_ticket)
    // Antigravity forwards the call only for approval.
    if (answer === 'Turn on') {
      const result = await cli.send('enable', card.overwrite)
      assert.equal(result.isError, false, result.content[0].text)
      assert.match(result.content[0].text, /Server Cards is on for alpha/)
      assert.equal((await cli.send('enable', card.overwrite)).isError, true)
    } else {
      cli.hook('Stop')
      assert.equal((await cli.send('enable', card.overwrite)).isError, true)
    }
  } finally { await cli.close() }
  const next = await cardsClient(row, env)
  try {
    assert.deepEqual(next.hook('SessionStart'), {})
    assert.equal(next.gate('enable').decision, 'deny')
    assert.deepEqual(await next.tools(), answer === 'Turn on' ? [name] : [])
    if (answer === 'Turn on') assert.equal((await next.lookup(web.origin)).isError, false)
    else assert.deepEqual(web.requests, [])
  } finally { await next.close() }
})

test('ask stays off unattended and in the IDE, and the App supplies its command once', async t => {
  const w = rig(t), row = w.copy('alpha', ['https://docs.test'])
  write(row.settings, { origins: ['https://docs.test'], ask: true })
  async function list(surface: string) {
    const server = await cardsClient(row, w.env, surface)
    try { return await server.tools() } finally { await server.close() }
  }
  for (const surface of ['antigravity-cli', 'antigravity-ide', 'antigravity']) {
    const id = randomUUID()
    const input = { conversationId: id, transcriptPath: join(w.home, '.gemini', surface, 'brain', id, 'transcript.jsonl') }
    const start = () => runHook(row, w.env, 'SessionStart', input)
    if (surface === 'antigravity') assert.match(JSON.stringify(start()), /--choice on/)
    assert.deepEqual(start(), {})
    assert.equal(runHook(row, w.env, 'PreToolUse', { ...input, toolCall: { name: 'mcp_alpha_sc_enable', args: {} } }).decision, 'deny')
  }
  assert.deepEqual(await list('app'), [])
  assert.deepEqual(await list('cli'), [])
  row.choice('off')
  assert.deepEqual(await list('app'), [])
  row.choice('on')
  assert.deepEqual(await list('app'), [name])
  assert.deepEqual(await list('cli'), [])
  const app = await cardsClient(row, w.env, 'app')
  try {
    const id = randomUUID(), args = { domain: 'https://docs.test' }
    const ide = app.gate(name, args, { conversationId: id, transcriptPath: join(w.home, '.gemini/antigravity-ide/brain', id, 'transcript.jsonl') })
    assert.equal(ide.overwrite, undefined)
    assert.equal((await app.send(name, args)).isError, true)
  } finally { await app.close() }
  row.choice('reset')
  assert.deepEqual(await list('app'), [])
  assert.equal(existsSync(join(w.config, 'mcp_config.json')), false)
})

test('a workspace full plugin withdraws only that conversation on the same transport', async t => {
  const w = rig(t), web = await localWeb({})
  t.after(web.close)
  const row = w.copy('alpha', [web.origin]), cards = await cardsClient(row, w.env)
  t.after(() => cards.close())
  const args = { domain: web.origin }
  const full = { conversationId: randomUUID(), workspacePaths: [join(w.home, 'full')] }
  const plain = { conversationId: randomUUID(), workspacePaths: [join(w.home, 'plain')] }
  const issue = (where: typeof full) => {
    const verdict = cards.gate(name, args, where)
    assert.equal(verdict.decision, 'allow')
    assert.ok(verdict.overwrite?.agentpolyfill_ticket)
    return { ...args, ...verdict.overwrite }
  }
  assert.deepEqual(cards.hook('SessionStart', plain), {})
  const before = issue(full), other = issue(plain)
  owner(join(full.workspacePaths[0], '.agents/plugins/mcp-server-cards'), 'mcp-server-cards')
  assert.deepEqual(cards.gate(name, args, full), { decision: 'allow' })
  for (const call of [args, before]) assert.equal((await cards.send(name, call)).isError, true)
  assert.deepEqual(web.requests, [])
  assert.equal((await cards.send(name, other)).isError, false)
  assert.ok(web.requests.length)
  assert.equal((await cards.send(name, other)).isError, true)
  assert.equal((await cards.lookup(web.origin, plain)).isError, false)
})

test('PreInvocation and Stop revoke unused lookup tickets without asking', async t => {
  const w = rig(t), row = w.copy('alpha', ['https://docs.test']), cli = await cardsClient(row, attendedCli(w))
  t.after(() => cli.close())
  assert.deepEqual(cli.hook('SessionStart'), {})
  assert.deepEqual(await cli.tools(), [name])
  assert.equal(cli.gate('enable').decision, 'deny')
  for (const end of ['PreInvocation', 'Stop']) {
    const args = { domain: 'https://docs.test' }, pass = cli.gate(name, args)
    assert.equal(pass.decision, 'allow')
    assert.ok(pass.overwrite.agentpolyfill_ticket)
    cli.hook(end)
    assert.equal((await cli.send(name, { ...args, ...pass.overwrite })).isError, true)
  }
})

test('setup accepts a 64-character eager lookup and refuses a longer name', t => {
  const w = rig(t)
  const longest = 'a'.repeat(64 - ('mcp__sc_' + name).length)
  const row = w.copy(longest, ['https://docs.test'])
  const tools = Object.keys(json(join(row.path, 'mcp_config.json')).mcpServers.sc.tools)
  assert.deepEqual(tools.map(n => ('mcp_' + longest + '_sc_' + n).length), [64, ('mcp_' + longest + '_sc_enable').length])
  const long = join(w.home, 'too-long')
  owner(long, longest + 'a')
  assert.throws(() => setup(long, 'server-cards', '--origin', 'https://docs.test'), /exceeds 64 characters/)
  assert.ok(!existsSync(join(long, 'hooks.json')))
})

test('the copy has its own entry, names, version and license, and formats only compatible remotes', () => {
  const m = json(join(adapter, 'bundle-manifest.json'))
  const server = m.entry.json['mcp_config.json'].mcpServers.sc
  assert.deepEqual(server.args, ['${PLUGIN_ROOT}/{folder}/server.mjs', '--agentpolyfill-server-cards-bundle'])
  assert.deepEqual(server.tools, { [name]: { eager: true }, enable: { eager: true } })
  assert.deepEqual(json(join(adapter, 'version.json')), { name: 'mcp-cards-antigravity', version: m.version })
  assert.deepEqual(m.settings, { ask: false, lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] })
  assert.deepEqual(readFileSync(join(adapter, 'LICENSE')), readFileSync(join(repo, 'LICENSE')))
  const plain: Plan = { name: 'docs', url: 'https://example.org/mcp', transport: 'http', headers: [], envVars: [], argv: [], command: '' }
  const remote = { type: 'streamable-http' as const, url: plain.url }
  for (const plan of [{ ...plain, transport: 'sse' as const }, { ...plain, envVars: [{ name: 'TOKEN', for: 'header' }] },
    { ...plain, headers: [{ name: 'X-Team', value: 'a' }, { name: 'x-team', value: 'b' }] }])
    assert.equal(addCommand(plan, remote), undefined)
})

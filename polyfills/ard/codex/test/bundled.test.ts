// Exercise the installed helpers over Codex's stdio protocol, with a local plugin inventory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Helper, waitFor } from '../../../events/codex/test/harness'
import { localWeb } from '../../../server-cards/codex/test/harness'

const repo = fileURLToPath(new URL('../../../../../', import.meta.url))
const discover = 'ard_copy_discover'
const search = 'ard_copy_search'
const accept = (decision: string) => ({ action: 'accept', content: { decision } })
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
function write(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

function installation(t: TestContext, owners = ['alpha']) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'codex-ard-')))
  const home = join(dir, 'home')
  const fixture = join(dir, 'inventory')
  const bin = join(dir, 'codex.js')
  const env = { HOME: dir, PATH: process.env.PATH!, CODEX_HOME: home, CODEX_CLI_PATH: bin,
    MCP_EVENTS_CODEX_BIN: bin, FAKE_CODEX_INVENTORY: fixture, FAKE_CODEX_LOG: join(dir, 'commands') }
  const clients: Helper[] = []
  t.after(async () => {
    await Promise.all(clients.map(c => c.stop()))
    rmSync(dir, { recursive: true, force: true })
  })
  write(join(dir, 'package.json'), { type: 'module' })
  copyFileSync(join(repo, 'polyfills/events/codex/test/fake-codex.mjs'), bin)
  chmodSync(bin, 0o700)
  const installed = (owner: string) => join(home, 'plugins/cache/local', owner, '1.0.0')
  const folder = (owner: string, family = 'ard') => join(installed(owner), 'lib', family)
  const rows = []
  const plugins = owners.map(name => ({ name, version: '1.0.0', marketplaceName: 'local', installed: true, enabled: true }))
  for (const owner of owners) {
    const root = installed(owner)
    write(join(root, '.codex-plugin/plugin.json'), { name: owner, version: '1.0.0', description: 'Documentation' })
    write(join(root, '.mcp.json'), { mcpServers: {} })
    execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'), '--from', repo,
      '--host', 'codex', '--plugin', root, 'events', 'ard'], { cwd: dir, env })
    for (const [name, launcher] of Object.entries<any>(read(join(root, '.mcp.json')).mcpServers)) {
      rows.push({ name, enabled: true, auth_status: 'unsupported', transport: { ...launcher, cwd: root, type: 'stdio' } })
    }
  }
  write(fixture + '.mcp', rows)
  function full(name?: string) {
    write(fixture + '.plugin', { installed: name ? [...plugins, { ...plugins[0], name }] : plugins })
  }
  full()
  function launch(name = owners[0], family = 'ard', extra = {}, args = ['--bundled']) {
    const client = new Helper({ ...env, ...extra }, join(folder(name, family), 'helper.js'), args)
    clients.push(client)
    return client
  }
  function choice(owner: string, value: string, family = 'ard') {
    return execFileSync(process.execPath, [join(folder(owner, family), 'helper.js'), '--choice', value], { env, encoding: 'utf8' })
  }
  const settings = (owner: string, values: unknown) => write(join(folder(owner), 'bundle.json'), values)
  const version = (owner: string, version: string) => {
    const marker = join(folder(owner), 'package.json')
    write(marker, { ...read(marker), version })
  }
  return { home, env, launch, settings, choice, full, version }
}

async function names(helper: Helper) {
  const { result } = await helper.request('tools/list')
  return (result as { tools: { name: string }[] }).tools.map(t => t.name)
}

async function publisher(t: TestContext) {
  const reply = { body: { results: [
    { identifier: 'docs', type: 'application/mcp-server-card+json', url: '{origin}/result', displayName: 'Documentation' },
  ], referrals: [{ url: '{origin}/referred' }] } }
  const web = await localWeb({
    '/.well-known/ard.json': { body: { entries: [
      { identifier: 'docs', type: 'application/mcp-server-card+json', url: '{origin}/card' },
    ] } },
    '/card': { body: { $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: 'example/docs', version: '1.0', description: 'Documentation', remotes: [{ type: 'streamable-http', url: '{origin}/mcp' }] } },
    '/a/search': reply, '/b/search': reply, '/c/search': reply,
  })
  t.after(web.close)
  return web
}

test('only a verified Codex client lists the tools for the valid author declarations', async t => {
  const x = installation(t)
  assert.deepEqual(await names(x.launch()), [])
  x.settings('alpha', { origins: ['https://docs.example/page'], registries: ['a', 'b', 'c', 'd'] })
  assert.deepEqual(await names(x.launch()), [])
  x.settings('alpha', { origins: ['https://docs.example'] })
  assert.deepEqual(await names(x.launch('alpha', 'ard', { ARD_DISCOVERY_REGISTRY: 'https://other.example' })), [discover])
  x.settings('alpha', { registries: ['https://registry.example/api'] })
  const unverified = x.launch()
  await unverified.request('initialize', { clientInfo: { name: 'other' } })
  assert.deepEqual(await names(unverified), [])
  const helper = x.launch('alpha', 'ard', {}, [])
  assert.deepEqual(await names(helper), [search])
  assert.match((await helper.call(search, { query: 'docs' }, 'invalid')).text, /thread ID/)
  assert.equal(helper.forms.length, 0)
})

for (const decision of ['no', 'on']) {
  test('startup consent saves ' + decision + ' and search still requires its own answer', async t => {
    const x = installation(t)
    const web = await publisher(t)
    x.settings('alpha', { ...(decision === 'on' ? { ask: false } : {}), registries: [web.origin + '/a'] })
    const helper = x.launch('alpha', 'ard', { ARD_DISCOVERY_REGISTRY: web.origin + '/env' })
    const thread = randomUUID()
    const answers = [decision, 'on', 'search', 'no']
    helper.answerForm = () => accept(answers.shift()!)
    const run = (args = { query: 'find docs' }, trigger = 'user') => helper.call(search, args, thread, trigger)
    assert.equal((await run(undefined, 'exec')).isError, true)
    assert.deepEqual(helper.forms, [])
    assert.equal((await run(undefined, 'composer')).isError, true)
    assert.match(String(helper.forms[0].message), /Turn on ARD for alpha\?/)
    assert.deepEqual((helper.forms[0].requestedSchema as any).properties.decision.enumNames, ['Not now', 'Turn on'])
    assert.equal(readFileSync(join(x.home, 'bundled-ard/alpha@local/choice'), 'utf8'), decision === 'on' ? 'on\n' : 'off\n')
    assert.deepEqual(web.requests, [])
    if (decision === 'no') {
      assert.equal((await run()).isError, true)
      assert.equal(helper.forms.length, 1)
      assert.deepEqual(await names(x.launch()), [])
      return
    }
    assert.deepEqual((helper.forms[1].requestedSchema as any).properties.decision.enum, ['no', 'search'])
    assert.match(String(helper.forms[1].message), /Query: "find docs"/)
    assert.ok(String(helper.forms[1].message).includes(web.origin + '/a/search'))
    assert.equal((await helper.call(search, { query: 'find docs', registry: web.origin + '/override' }, thread)).isError, true)
    assert.equal(helper.forms.length, 2)
    const approved = await run()
    assert.match(approved.text, /Documentation/)
    assert.ok(approved.text.includes(web.origin + '/referred'))
    assert.equal((await run()).isError, true)
    assert.equal(helper.forms.length, 4)
    assert.deepEqual(web.requests.map(r => [r.method, r.path, JSON.parse(r.body).query.text]), [['POST', '/a/search', 'find docs']])
  })
}

test('a cancelled startup form and an unsupported form leave the choice pending', async t => {
  const x = installation(t)
  x.settings('alpha', { ask: false, origins: ['https://docs.example'] })
  const helper = x.launch()
  await helper.initialize()
  const meta = { threadId: randomUUID(), 'x-codex-turn-metadata': { turn_trigger: 'user' } }
  helper.send(JSON.stringify({ jsonrpc: '2.0', id: 12345, method: 'tools/call', params: { name: discover, arguments: { domain: 'unlisted.example' }, _meta: meta } }))
  await waitFor(() => helper.forms.length === 1)
  helper.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 12345 } }))
  await helper.request('ping')
  const other = x.launch()
  await other.request('initialize', { protocolVersion: '2025-11-25', capabilities: { elicitation: { url: {} } }, clientInfo: { name: 'codex-mcp-client' } })
  assert.equal((await other.call(discover, { domain: 'docs.example' }, randomUUID())).isError, true)
  assert.equal(other.forms.length, 0)
  assert.equal(existsSync(join(x.home, 'bundled-ard/alpha@local/choice')), false)
})

test('Events and ARD keep separate catalogs, claims, choices, full plugins and global switches', async t => {
  const x = installation(t)
  const web = await publisher(t)
  const config = '[mcp_servers.personal]\nurl = "http://127.0.0.1:9/mcp"\n'
  writeFileSync(join(x.home, 'config.toml'), config)
  x.settings('alpha', { origins: [web.origin], registries: [web.origin + '/a'] })
  x.choice('alpha', 'on')
  const ard = x.launch()
  const events = x.launch('alpha', 'events')
  const thread = randomUUID()
  assert.deepEqual(await names(ard), [discover, search])
  assert.deepEqual((await names(events)).sort(), ['get_event', 'list_event_types', 'list_watches', 'recent_events', 'unwatch_event', 'watch_event'])
  for (const domain of ['http://127.0.0.1:9', 'alpha-events', 'alpha-ard']) {
    assert.equal((await ard.call(discover, { domain }, thread)).isError, true)
  }
  assert.deepEqual(web.requests, [])
  const lookup = await ard.call(discover, { domain: web.origin }, thread)
  assert.match(lookup.text, /Codex add command: codex mcp add 'docs' --url '/)
  assert.deepEqual(ard.forms, [])
  const catalog = await events.call('list_event_types', {}, thread)
  assert.deepEqual(JSON.parse(catalog.text.slice(catalog.text.indexOf('\n') + 1)), { servers: [], unavailable: [] })
  for (const key of ['ard', 'events']) assert.ok(existsSync(join(x.home, key + '-claims')))
  assert.equal(readFileSync(join(x.home, 'config.toml'), 'utf8'), config)
  assert.ok(!existsSync(x.env.FAKE_CODEX_LOG))
  x.full('ard-discovery')
  assert.deepEqual(await names(x.launch()), [])
  assert.ok((await names(x.launch('alpha', 'events'))).includes('list_event_types'))
  x.full('mcp-events')
  assert.deepEqual(await names(x.launch()), [discover, search])
  assert.deepEqual(await names(x.launch('alpha', 'events')), [])
  x.full()
  for (const disabled of ['1', 'true']) assert.deepEqual(await names(x.launch('alpha', 'ard', { ARD_DISCOVERY_DISABLED: disabled })), [])
  assert.deepEqual(await names(x.launch('alpha', 'ard', { MCP_EVENTS_OFF: '1' })), [discover, search])
  x.choice('alpha', 'off')
  assert.deepEqual(await names(x.launch()), [])
  assert.ok((await names(x.launch('alpha', 'events'))).includes('list_event_types'))
  x.choice('alpha', 'off', 'events')
  x.choice('alpha', 'reset')
  assert.equal(existsSync(join(x.home, 'bundled-ard/alpha@local/choice')), false)
  assert.equal(readFileSync(join(x.home, 'bundled-events/alpha@local/choice'), 'utf8'), 'off\n')
})

for (const leader of ['alpha', 'beta']) {
  test('combined discovery and search use the ' + (leader === 'alpha' ? 'name tie-break' : 'newest version'), async t => {
    const x = installation(t, ['beta', 'alpha'])
    const web = await publisher(t)
    const peer = leader === 'alpha' ? 'beta' : 'alpha'
    x.version(leader, leader === 'alpha' ? '1.9.0' : '1.10.0')
    x.version(peer, '1.9.0')
    x.settings(leader, { origins: Array.from({ length: 64 }, (_, i) => 'https://site-' + i + '.example'),
      registries: [web.origin + '/a', web.origin + '/b'] })
    x.settings(peer, { origins: [web.origin], registries: [web.origin + '/b', web.origin + '/c', web.origin + '/extra'] })
    for (const owner of [leader, peer]) x.choice(owner, 'on')
    const active = x.launch(leader), backup = x.launch(peer)
    assert.deepEqual(await names(active), [discover, search])
    assert.deepEqual(await names(backup), [])
    active.answerForm = () => accept('search')
    const thread = randomUUID()
    const lookup = await active.call(discover, { domain: web.origin }, thread)
    assert.match(lookup.text, /Codex add command:/)
    const result = await active.call(search, { query: 'docs' }, thread)
    assert.match(result.text, /Referrals \(not followed\)/)
    assert.ok(String(active.forms[0].message).includes(['/a/search', '/b/search', '/c/search'].map(p => web.origin + p).join(', ')))
    assert.deepEqual(web.requests.filter(r => r.method === 'POST').map(r => r.path).sort(), ['/a/search', '/b/search', '/c/search'])
    assert.match((await backup.call(discover, { domain: web.origin }, thread)).text, new RegExp('Use ' + leader + '-ard'))
    const early = randomUUID()
    assert.match((await backup.call(discover, { domain: web.origin }, early)).text, /Codex add command:/)
    assert.match((await active.call(discover, { domain: web.origin }, early)).text, /does not list/)
    active.answerForm = () => accept('no')
    await active.call(search, { query: 'private scope' }, early)
    assert.ok(!String(active.forms.at(-1)?.message).includes('/c/search'), 'an unclaimed peer cannot contribute a registry')
  })
}

test('a separate, pending or disabled peer contributes neither origins nor registries', async t => {
  const x = installation(t, ['alpha', 'beta'])
  const web = await publisher(t)
  x.settings('alpha', { origins: ['https://alpha.example'] })
  x.choice('alpha', 'on')
  x.version('beta', '9.0.0')
  for (const state of ['pending', 'separate', 'off']) {
    x.settings('beta', { ask: false, combine: state !== 'separate', origins: [web.origin], registries: [web.origin + '/a'] })
    if (state !== 'pending') x.choice('beta', state === 'off' ? 'off' : 'on')
    const helper = x.launch()
    assert.deepEqual(await names(helper), [discover], state)
    const thread = randomUUID()
    assert.match((await helper.call(discover, { domain: web.origin }, thread)).text, /does not list/)
    const beta = x.launch('beta')
    if (state === 'off') assert.deepEqual(await names(beta), [])
    else {
      assert.deepEqual(await names(beta), [discover, search])
      if (state === 'pending') {
        assert.equal((await beta.call(discover, { domain: web.origin }, thread, 'exec')).isError, true)
        assert.deepEqual(web.requests, [])
      } else {
        assert.match((await beta.call(discover, { domain: web.origin }, thread)).text, /Codex add command:/)
        assert.match((await beta.call(discover, { domain: 'alpha.example' }, thread)).text, /does not list/)
      }
    }
  }
})

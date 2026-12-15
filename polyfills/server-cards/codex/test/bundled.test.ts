import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Helper, waitFor } from '../../../events/codex/test/harness'
import { localWeb } from './harness'

const root = fileURLToPath(new URL('../..', import.meta.url))
const events = resolve(root, '../../events/codex')
const discover = 'cards_discover_mcp_servers'
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file: string, data: unknown) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data))
}

function installation(t: TestContext, owners = ['alpha']) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'codex-cards-')))
  const home = join(dir, 'home')
  const inventory = join(dir, 'inventory')
  const bin = join(dir, 'codex.js')
  write(join(dir, 'package.json'), { type: 'module' })
  copyFileSync(join(events, 'test/fake-codex.mjs'), bin)
  chmodSync(bin, 0o700)
  const env = { PATH: process.env.PATH!, HOME: dir, CODEX_HOME: home, CODEX_CLI_PATH: bin, MCP_EVENTS_CODEX_BIN: bin,
    FAKE_CODEX_INVENTORY: inventory, FAKE_CODEX_LOG: join(dir, 'commands') }
  const clients: Helper[] = []
  t.after(async () => {
    await Promise.all(clients.map(c => c.stop()))
    rmSync(dir, { recursive: true, force: true })
  })
  const installed = (name: string) => join(home, 'plugins/cache/local', name, '1.0.0')
  const folder = (name: string, family = 'server-cards') => join(installed(name), 'lib', family)
  const plugins = owners.map(name => ({ name, marketplaceName: 'local', installed: true, enabled: true, version: '1.0.0' }))
  const rows = []
  for (const name of owners) {
    const servers: Record<string, unknown> = {}
    write(join(installed(name), '.codex-plugin/plugin.json'), { name, version: '1.0.0' })
    for (const adapter of [events, root]) {
      const manifest = read(join(adapter, 'bundle-manifest.json'))
      const target = join(installed(name), manifest.folder)
      mkdirSync(target, { recursive: true })
      for (const { from, to } of manifest.files) copyFileSync(join(adapter, from), join(target, to))
      const entries = JSON.parse(JSON.stringify(manifest.entry.codexServers).replaceAll('{owner}', name)
        .replaceAll('{ownerEnv}', name.toUpperCase()).replaceAll('{folder}', manifest.folder))
      Object.assign(servers, entries)
      for (const [key, launch] of Object.entries<any>(entries)) {
        rows.push({ name: key, enabled: true, auth_status: 'unsupported', transport: { ...launch, type: 'stdio', cwd: installed(name) } })
      }
    }
    write(join(installed(name), '.mcp.json'), { mcpServers: servers })
  }
  write(inventory + '.mcp', rows)
  const listPlugins = (full?: string) => write(inventory + '.plugin', {
    installed: full ? [...plugins, { ...plugins[0], name: full }] : plugins,
  })
  listPlugins()
  function start(name = owners[0], family = 'server-cards', extra = {}, flags = ['--bundled']) {
    const client = new Helper({ ...env, ...extra }, join(folder(name, family), 'helper.js'), flags)
    clients.push(client)
    return client
  }
  const settings = (name: string, value: unknown) => write(join(folder(name), 'bundle.json'), value)
  const version = (name: string, version: string) => {
    const file = join(folder(name), 'package.json')
    write(file, { ...read(file), version })
  }
  function choice(name: string, value: string, family = 'server-cards') {
    return execFileSync(process.execPath, [join(folder(name, family), 'helper.js'), '--choice', value], { env, encoding: 'utf8' })
  }
  return { home, folder, env, listPlugins, start, settings, version, choice }
}

const names = async (helper: Helper) => {
  const { result } = await helper.request('tools/list')
  return (result as { tools: {name: string}[] }).tools.map(t => t.name)
}
async function site(t: TestContext) {
  const web = await localWeb({ '/.well-known/ai-catalog.json': { body: { specVersion: '1.0', entries: [
    { identifier: 'docs', type: 'application/mcp-server-card+json', data: {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: 'example/docs', version: '1', description: 'Docs', remotes: [
        { type: 'streamable-http', url: "{origin}/reader's/mcp?q=a&b=2" },
        { type: 'streamable-http', url: '{origin}/mcp', headers: [
          { name: 'Authorization', value: 'Bearer {token}', variables: { token: { isSecret: true } } },
        ] },
        { type: 'sse', url: '{origin}/sse' },
        { type: 'streamable-http', url: '{origin}/mcp', headers: [{ name: 'X-Docs', value: 'docs' }] },
      ],
    } },
  ] } } })
  t.after(web.close)
  return web
}

test('only a verified Codex copy with a valid declared origin lists the describe tool', async t => {
  const x = installation(t)
  assert.deepEqual(await names(x.start()), [])
  for (const origins of [[], ['https://docs.example/path'], ['https://docs.example', 'https://docs.example']]) {
    x.settings('alpha', { origins })
    assert.deepEqual(await names(x.start()), [])
  }
  x.settings('alpha', { origins: ['https://docs.example'] })
  const other = x.start()
  await other.request('initialize', { clientInfo: { name: 'other-client' } })
  assert.deepEqual(await names(other), [])
  const verified = x.start('alpha', 'server-cards', {}, [])
  assert.deepEqual(await names(verified), [discover])
  assert.match((await verified.call(discover, { domain: 'docs.example' }, 'invalid')).text, /thread ID/)
  assert.deepEqual(await names(x.start('alpha', 'server-cards', { CODEX_HOME: join(x.home, 'unverified') })), [])
  x.listPlugins('mcp-server-cards')
  assert.deepEqual(await names(x.start()), [])
  x.listPlugins('mcp-events')
  assert.deepEqual(await names(x.start()), [discover])
  assert.deepEqual(await names(x.start('alpha', 'server-cards', { MCP_SERVER_CARDS_DISABLED: '1' })), [])
})

test('Events and Cards in one plugin use independent catalogs, choices and claims', async t => {
  const x = installation(t)
  const web = await site(t)
  x.settings('alpha', { origins: [web.origin] })
  const personal = join(x.home, 'config.toml')
  const config = '[mcp_servers.personal]\nurl = "http://127.0.0.1:9/mcp"\n'
  writeFileSync(personal, config)
  const cards = x.start()
  const thread = randomUUID()
  assert.deepEqual(await names(cards), [discover])
  for (const target of ['http://127.0.0.1:9', 'alpha-events', 'alpha-cards']) {
    assert.equal((await cards.call(discover, { domain: target }, thread)).isError, true, target)
  }
  assert.equal(web.requests.length, 0)
  const reply = await cards.call(discover, { domain: web.origin }, thread)
  assert.equal(reply.isError, false)
  const quotedPath = process.platform === 'win32' ? "reader''s" : "reader'\\''s"
  assert.ok(reply.text.includes("codex mcp add 'docs' --url '" + web.origin + '/' + quotedPath + "/mcp?q=a&b=2'"), reply.text)
  assert.match(reply.text, /--bearer-token-env-var '[A-Z0-9_]+'/)
  assert.match(reply.text, /No Codex add command for remote #2/)
  assert.match(reply.text, /No Codex add command for remote #3/)
  assert.equal(cards.forms.length, 0)
  assert.equal(readFileSync(personal, 'utf8'), config)
  const event = x.start('alpha', 'events')
  assert.ok((await names(event)).includes('list_event_types'))
  assert.ok(!(await names(event)).includes(discover))
  const catalog = await event.call('list_event_types', {}, thread)
  assert.equal(catalog.isError, false, catalog.text)
  assert.deepEqual(JSON.parse(catalog.text.slice(catalog.text.indexOf('\n') + 1)), { servers: [], unavailable: [] })
  for (const key of ['events', 'cards']) assert.ok(existsSync(join(x.home, key + '-claims')))
  assert.match(x.choice('alpha', 'off'), /Server Cards is off for alpha/)
  assert.deepEqual(await names(x.start()), [])
  assert.ok((await names(x.start('alpha', 'events'))).includes('list_event_types'))
  x.choice('alpha', 'off', 'events')
  x.choice('alpha', 'reset')
  assert.deepEqual(await names(x.start()), [discover])
  assert.equal(readFileSync(join(x.home, 'bundled-events/alpha@local/choice'), 'utf8'), 'off\n')
  assert.ok(!existsSync(x.env.FAKE_CODEX_LOG), 'only read-only inventory commands ran')
})

for (const decision of ['no', 'on']) {
  test('ask waits for an interactive turn and saves ' + decision, async t => {
    const x = installation(t)
    const web = await site(t)
    x.settings('alpha', { ask: true, origins: [web.origin] })
    const helper = x.start()
    helper.answerForm = () => ({ action: 'accept', content: { decision } })
    const thread = randomUUID()
    const run = (trigger: string) => helper.call(discover, { domain: web.origin }, thread, trigger)
    assert.equal((await run('exec')).isError, true)
    assert.equal(helper.forms.length, 0)
    assert.equal(web.requests.length, 0)
    const result = await run('composer')
    assert.equal(result.isError, decision === 'no')
    assert.match(String(helper.forms[0].message), /Turn on Server Cards for alpha\?/)
    assert.deepEqual((helper.forms[0].requestedSchema as any).properties.decision.enumNames, ['Not now', 'Turn on'])
    assert.match(result.notice ?? result.text, /--choice (off|on)/)
    assert.equal((await run('user')).isError, decision === 'no')
    assert.equal(helper.forms.length, 1)
    assert.equal(readFileSync(join(x.home, 'bundled-cards/alpha@local/choice'), 'utf8'), decision === 'no' ? 'off\n' : 'on\n')
    assert.equal(web.requests.length > 0, decision === 'on')
    assert.deepEqual(await names(x.start()), decision === 'on' ? [discover] : [])
  })
}

test('a refreshable Cards backup returns when the combined leader exits', async t => {
  const x = installation(t, ['alpha', 'beta'])
  writeFileSync(join(x.home, 'config.toml'), '[features]\nmcp_tool_list_changed = true\n')
  for (const name of ['alpha', 'beta']) x.settings(name, { origins: ['https://' + name + '.example'] })
  const leader = x.start('alpha')
  const backup = x.start('beta', 'server-cards', { FAKE_REFRESH: 'true' })
  assert.deepEqual(await names(leader), [discover])
  await waitFor(async () => (await names(backup)).length === 0)
  await leader.stop()
  await waitFor(async () => (await names(backup)).includes(discover))
})

for (const newest of ['beta', 'alpha']) {
  test('combined origins are served by ' + (newest === 'beta' ? 'the newer version' : 'name on a version tie'), async t => {
    const x = installation(t, ['beta', 'alpha'])
    const web = await site(t)
    const follower = newest === 'beta' ? 'alpha' : 'beta'
    x.version(newest, newest === 'beta' ? '1.10.0' : '1.9.0')
    x.version(follower, '1.9.0')
    x.settings(newest, { origins: Array.from({ length: 64 }, (_, i) => 'https://site-' + i + '.example') })
    x.settings(follower, { origins: [web.origin] })
    const leader = x.start(newest)
    const backup = x.start(follower)
    const thread = randomUUID()
    assert.match((await backup.initialize()).result.instructions, new RegExp('Use ' + newest + '-cards first'))
    const result = await leader.call(discover, { domain: web.origin }, thread)
    assert.equal(result.isError, false, result.text)
    assert.ok(result.notice?.startsWith(`Server Cards is on for ${newest}, ${follower}. `), result.notice)
    assert.match(result.notice!, /--choice off/)
    const count = web.requests.length
    assert.ok(count > 0)
    assert.match((await backup.call(discover, { domain: web.origin }, thread)).text, new RegExp('Use ' + newest + '-cards'))
    assert.equal(web.requests.length, count)
    const early = randomUUID()
    assert.equal((await backup.call(discover, { domain: web.origin }, early)).isError, false)
    assert.match((await leader.call(discover, { domain: web.origin }, early)).text, /does not list/)
    assert.equal(web.requests.length, count * 2)
  })
}

test('a separate, pending or disabled peer contributes no origins to the leader', async t => {
  const x = installation(t, ['alpha', 'beta'])
  const web = await site(t)
  x.settings('alpha', { origins: ['https://alpha.example'] })
  for (const settings of [{ combine: false }, { ask: true }, {}]) {
    x.settings('beta', { ...settings, origins: [web.origin] })
    if (!Object.keys(settings).length) x.choice('beta', 'off')
    const leader = x.start('alpha')
    const thread = randomUUID()
    assert.match((await leader.call(discover, { domain: web.origin }, thread)).text, /does not list/)
    const beta = x.start('beta')
    if ('combine' in settings) {
      assert.equal((await beta.call(discover, { domain: web.origin }, thread)).isError, false)
      assert.match((await beta.call(discover, { domain: 'alpha.example' }, thread)).text, /does not list/)
    } else if ('ask' in settings) {
      assert.equal((await beta.call(discover, { domain: web.origin }, thread, 'exec')).isError, true)
    } else {
      assert.deepEqual(await names(beta), [])
    }
  }
})

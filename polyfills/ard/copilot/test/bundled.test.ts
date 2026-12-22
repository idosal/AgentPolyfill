// Run the installed copy over stdio with the same plugin inventory response as Copilot's headless RPC.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { localWeb, startServer, type Answer } from '../../../server-cards/copilot/test/harness'
import { declaredServers } from '../../../events/copilot/src/bundle-kit/servers.ts'

const adapter = fileURLToPath(new URL('../..', import.meta.url))
const repo = join(adapter, '../../..')
const { ard } = await import(new URL('../../bundle/server.mjs', import.meta.url).href)
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data))
const discover = 'ard_copy_discover', search = 'ard_copy_search'
const listed = async (s: ReturnType<typeof startServer>) => {
  await s.ready
  return (await s.request('tools/list', {})).result.tools.map((tool: { name: string }) => tool.name)
}
const origin = 'https://docs.example'
const registry = 'https://registry.example/api'
type Row = { name: string; version: string; rootPath: string; marketplace: string; enabled: boolean }
type Settings = Record<string, unknown>

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'copilot-ard-')))
  const rows: Row[] = []
  const clients: ReturnType<typeof startServer>[] = []
  t.after(() => {
    for (const client of clients) client.stop()
    rmSync(home, { recursive: true, force: true })
  })
  const session = randomUUID()
  const listing = join(home, 'rows.json')
  const cli = join(home, 'copilot')
  writeFileSync(cli, '#!' + process.execPath + `
const fs = require('node:fs')
const req = JSON.parse(fs.readFileSync(0, 'utf8').split('\\r\\n\\r\\n')[1])
if (req.method !== 'plugins.list') throw Error('Unexpected Copilot request')
const body = JSON.stringify({ id: req.id, result: { plugins: JSON.parse(fs.readFileSync(process.env.TEST_ROWS)) } })
process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
`, { mode: 0o700 })
  const env = { HOME: home, COPILOT_HOME: home, COPILOT_CLI_PATH: cli,
    PATH: home + delimiter + process.env.PATH, COPILOT_AGENT_SESSION_ID: session, TEST_ROWS: listing,
    ARD_DISCOVERY_REGISTRY: 'https://personal.invalid',
    ...(process.platform === 'win32' && { NODE_OPTIONS: '--require=' + JSON.stringify(join(repo, 'polyfills/events/copilot/test/fake-sdk/installed.cjs')) }) }
  const terminal = () => {
    const state = join(home, 'session-state', session)
    mkdirSync(state, { recursive: true })
    const lock = join(state, 'inuse.' + process.pid + '.lock')
    writeFileSync(lock, String(process.pid))
    write(join(home, 'open-sessions-state.json'), { [session]: { schemaVersion: 1,
      openedAt: new Date(Math.ceil(statSync(lock).birthtimeMs) + 1).toISOString() } })
  }
  const owner = (name: string, settings: Settings = {}, release?: string, events = false) => {
    const rootPath = join(home, name)
    mkdirSync(rootPath)
    const row = { rootPath, name, version: '1.0.0', marketplace: 'local', enabled: true }
    rows.push(row)
    write(listing, rows)
    write(join(rootPath, 'plugin.json'), { name, version: row.version, description: name })
    const setup = (family: string) => execFileSync(process.execPath, [join(repo, 'examples/plugin-with-polyfill/add-polyfill.cjs'),
      '--from', repo, '--plugin', rootPath, '--host', 'copilot', family], { env })
    if (events) setup('events')
    setup('ard')
    const folder = join(rootPath, 'lib/ard')
    const set = (data: Settings) => write(join(folder, 'bundle.json'), data)
    set(settings)
    const marker = join(folder, 'release.json')
    if (release) write(marker, { ...json(marker), version: release })
    const module = join(folder, 'server.mjs')
    const wrapper = join(rootPath, 'start.mjs')
    writeFileSync(wrapper, 'process.argv = [process.execPath, ' + JSON.stringify(module) +
      ', "--bundled"]; await import(' + JSON.stringify(pathToFileURL(module).href) + ')')
    const launch = (answer?: Answer, elicitation = true, extra: Record<string, string> = {}) => {
      const client = startServer(wrapper, { env: { ...env, ...extra }, protocol: '2025-11-25', elicitation, answer })
      clients.push(client)
      return client
    }
    const choose = (answer: string) => execFileSync(process.execPath, [join(folder, 'choice.mjs'), answer], { env, encoding: 'utf8' })
    return { folder, row, set, launch, choose }
  }
  // Run the plugin's sessionStart hook as Copilot does: its command, with the plugin root in its environment.
  const context = (o: { row: Row }, extra: Record<string, string> = {}) => {
    const [hook, ...others] = json(join(o.row.rootPath, 'hooks.json')).hooks.sessionStart
    assert.equal(others.length, 0)
    const vars = Object.fromEntries(Object.entries(hook.env as Record<string, string>).map(([k, v]) => [k, v.replace('${PLUGIN_ROOT}', o.row.rootPath)]))
    const [shell, args] = process.platform === 'win32' ? ['powershell', ['-NoProfile', '-Command', hook.powershell]] : ['bash', ['-c', hook.bash]]
    return JSON.parse(execFileSync(shell, args, { env: { ...env, ...vars, ...extra }, encoding: 'utf8' }))
  }
  return { home, owner, terminal, rows, listing, context }
}

test('manifest, tools, marker, commands and state use the ARD namespace', () => {
  const m = json(join(adapter, 'bundle-manifest.json'))
  assert.deepEqual([m.extension, m.host, m.folder], ['ard', 'copilot', 'lib/ard'])
  assert.deepEqual(m.entry, { copilotServers: { '{owner}-ard': {
    type: 'local', command: 'node', args: ['${PLUGIN_ROOT}/{folder}/server.mjs', '--bundled'], tools: ['*'],
  } }, copilotHooks: { sessionStart: [{ type: 'command',
    bash: 'node "$AGENTPOLYFILL_ARD_COPY/server.mjs" --session-context',
    powershell: "node (Join-Path $env:AGENTPOLYFILL_ARD_COPY 'server.mjs') --session-context",
    env: { AGENTPOLYFILL_ARD_COPY: '${PLUGIN_ROOT}/{folder}' }, timeoutSec: 15 }] } })
  assert.deepEqual(m.settings, { ask: true, fixed: ['ask'], lists: {
    origins: { max: 64, kind: 'origin' }, registries: { max: 3, kind: 'url' },
  }, requiredAny: ['origins', 'registries'] })
  assert.deepEqual([ard.id, ard.key, ard.label, ard.full, ard.off, ard.askDefault, ard.copyKind],
    ['ard', 'ard', 'ARD', 'ard-discovery', 'ARD_DISCOVERY_DISABLED', true, 'server'])
  assert.deepEqual(json(join(adapter, 'bundle/release.json')), { extension: 'mcp-ard-copilot', host: 'copilot', version: m.version })
  assert.equal(ard.marker, 'mcp-ard-copilot')
  assert.deepEqual(ard.names, { copy: 'lib/ard', state: 'bundled-ard', claims: 'ard-claims', locks: 'ard-locks',
    start: 'ard-start', choices: 'ard-choices', notices: 'ard-notices', mounts: 'ard-mounts' })
})

for (const decision of ['Turn on', 'Not now']) test('startup remembers ' + decision + ' even when the plugin sets ask false', async t => {
  const f = fixture(t), a = f.owner('alpha', { ask: false, origins: [origin], registries: [registry] })
  f.terminal()
  const s = a.launch({ action: 'accept', content: { decision } })
  const expected = decision === 'Turn on' ? [discover, search] : []
  assert.deepEqual(await Promise.all([listed(s), listed(s)]), [expected, expected])
  assert.equal(s.asked.length, 1)
  assert.match(s.asked[0].message, /Turn on ARD for alpha\?.*search/)
  assert.deepEqual(s.asked[0].requestedSchema.properties.decision.oneOf.map(o => o.title), ['Not now', 'Turn on'])
  const dir = join(f.home, 'ard-choices')
  assert.equal(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), decision === 'Turn on' ? 'on' : 'off')
})

for (const mode of ['unattended', 'no form']) test(mode + ' leaves fixed startup consent pending with one notice', async t => {
  const f = fixture(t), a = f.owner('alpha', { registries: [registry] })
  if (mode === 'no form') f.terminal()
  for (let i = 0; i < 2; i++) {
    const s = a.launch(undefined, mode !== 'no form')
    assert.deepEqual(await listed(s), [])
    assert.deepEqual(s.asked, [])
    assert.equal(existsSync(join(f.home, 'ard-choices')), false)
    assert.equal(readdirSync(join(f.home, 'ard-notices')).length, 1)
  }
})

test('the same connection keeps search approval after startup, rejects overrides and never follows referrals', async t => {
  const web = await localWeb({ '/api/search': { body: { results: [{ identifier: 'example', type: 'application/mcp-server-card+json',
    url: '{origin}/result-card' }], referrals: [{ url: '{origin}/next' }] } } })
  t.after(() => web.close())
  const f = fixture(t), a = f.owner('alpha', { registries: [web.origin + '/api'] })
  f.terminal()
  const answer = { action: 'accept' as const, content: { decision: 'Turn on' } }
  const s = a.launch(answer)
  assert.deepEqual(await listed(s), [search])
  assert.match((await s.call(search, { query: 'docs', registry: web.origin })).text, /Omit the registry/)
  assert.equal(s.asked.length, 1)
  answer.content.decision = 'no'
  assert.match((await s.call(search, { query: 'find docs' })).text, /Nothing was sent/)
  assert.equal(web.requests.length, 0)
  answer.content.decision = 'search'
  const result = await s.call(search, { query: 'find docs' })
  const question = 'Send this search to ' + web.origin + '/api/search?\nQuery: "find docs"\nReferrals are listed and never followed.'
  assert.deepEqual(s.asked.slice(1).map(form => form.message), [question, question])
  assert.equal(result.isError, false, result.text)
  assert.match(result.text, /result-card/)
  assert.match(result.text, /Referrals \(not followed\):/)
  assert.deepEqual(web.requests.map(r => [r.method, r.path, JSON.parse(r.body).query.text]), [['POST', '/api/search', 'find docs']])
})

for (const [version, first] of [['2.0.0', 'beta'], ['1.0.0', 'alpha']]) test('election serves scopes in version and name order, led by ' + first, async t => {
  const f = fixture(t), a = f.owner('alpha', { registries: [registry], origins: [origin] }, '1.0.0')
  const b = f.owner('beta', { registries: ['https://b1.example', 'https://b2.example', 'https://b3.example'] }, version)
  const pending = f.owner('pending', { ask: false, registries: ['https://pending.invalid'] }, '99.0.0')
  const off = f.owner('opted-out', { ask: false, registries: ['https://off.invalid'] }, '99.0.0')
  off.choose('off')
  a.choose('on')
  b.choose('on')
  const leader = first === 'alpha' ? a : b, follower = leader === a ? b : a
  const s = leader.launch()
  assert.deepEqual(await listed(s), [discover, search])
  assert.deepEqual(await listed(follower.launch()), [])
  assert.deepEqual(await listed(pending.launch()), [])
  assert.deepEqual(await listed(off.launch()), [])
  assert.match((await s.call(search, { query: 'q' })).text, /Nothing was sent/)
  const endpoints = ['https://b1.example/search', 'https://b2.example/search', 'https://b3.example/search']
  if (first === 'alpha') endpoints.splice(0, 0, registry + '/search')
  assert.equal(s.asked[0].message.split('?')[0], 'Send this search to ' + endpoints.slice(0, 3).join(', '))
  follower.choose('off')
  await s.call(search, { query: 'q' })
  assert.ok(!s.asked[1].message.includes(first === 'alpha' ? 'b1.example' : registry))
})

test('separate copies offer only their own tools and an unlisted domain makes no request', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [origin] })
  const b = f.owner('beta', { combine: false, registries: [registry] })
  a.choose('on')
  b.choose('on')
  const s = a.launch()
  assert.deepEqual(await listed(s), [discover])
  assert.deepEqual(await listed(b.launch()), [search])
  assert.match((await s.call(discover, { domain: 'https://personal.invalid' })).text, /does not list/)
})

test('oversized or empty author lists contribute no tool, despite the personal registry setting', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [], registries: [1, 2, 3, 4].map(n => 'https://r' + n + '.example') })
  a.choose('on')
  assert.deepEqual(await listed(a.launch()), [])
})

test('a search whose owner switches off while its form is open sends nothing', async t => {
  const web = await localWeb({ '/search': { body: [] } })
  t.after(() => web.close())
  const f = fixture(t), a = f.owner('alpha', { registries: [web.origin] })
  a.choose('on')
  const s = a.launch({ action: 'accept', get content() {
    a.choose('off')
    return { decision: 'search' }
  } })
  assert.deepEqual(await listed(s), [search])
  assert.match((await s.call(search, { query: 'docs' })).text, /Nothing was sent/)
  assert.equal(s.asked.length, 1)
  assert.deepEqual(web.requests, [])
})

test('removing the installation while its startup question is open discards the grant', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [origin] })
  f.terminal()
  const s = a.launch({ action: 'accept', get content() {
    write(f.listing, [])
    return { decision: 'Turn on' }
  } })
  assert.deepEqual(await listed(s), [])
  assert.equal(s.asked.length, 1)
  assert.equal(existsSync(join(f.home, 'ard-choices')), false)
})

test('global off and the enabled full plugin suppress even a saved-on owner', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [origin] })
  a.choose('on')
  for (const value of ['1', 'on', 'TRUE', 'yes']) assert.deepEqual(await listed(a.launch(undefined, true, { ARD_DISCOVERY_DISABLED: value })), [])
  write(f.listing, [...f.rows, { name: 'ard-discovery', enabled: true }])
  assert.deepEqual(await listed(a.launch()), [])
  write(f.listing, [...f.rows, { name: 'ard-discovery', enabled: false }])
  assert.deepEqual(await listed(a.launch()), [discover])
})

test('Events skips the ARD launcher, and ARD ignores Events declarations and personal servers', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [origin] }, undefined, true)
  const map = join(a.row.rootPath, '.mcp.json')
  const data = json(map)
  data.mcpServers.upstream = { type: 'http', url: 'https://upstream.example/mcp' }
  write(map, data)
  write(join(a.row.rootPath, 'lib/events/bundle.json'), { origins: ['https://events.example'], registries: [registry] })
  write(join(f.home, 'mcp-config.json'), { mcpServers: { personal: { url: 'https://personal.invalid' } } })
  const before = readFileSync(join(f.home, 'mcp-config.json'))
  const servers = Object.keys(data.mcpServers).map(name => ({ name, enabled: true, source: 'plugin', sourcePlugin: 'alpha', sourcePluginVersion: a.row.version }))
  const rpc = { plugins: { list: async () => ({ plugins: f.rows }) }, mcp: { listConfigured: async () => ({ servers }) } }
  assert.deepEqual(Object.keys(await declaredServers('Events', 'mcp-events', rpc, a.row, f.home, {})), ['upstream'])
  a.choose('on')
  const s = a.launch()
  assert.deepEqual(await listed(s), [discover])
  for (const domain of ['events.example', 'personal.invalid', 'upstream.example']) {
    assert.match((await s.call(discover, { domain })).text, /does not list/)
  }
  assert.deepEqual(before, readFileSync(join(f.home, 'mcp-config.json')))
})

test('a copy that Claude Code starts lists no tools and does not look for Copilot', async t => {
  const f = fixture(t), owner = f.owner('alpha', { origins: [origin], registries: [registry] })
  owner.choose('on')
  assert.ok((await listed(owner.launch())).length)
  write(f.listing, { unexpected: true })
  const client = owner.launch(undefined, true, { CLAUDE_PLUGIN_DATA: f.home })
  assert.deepEqual(await listed(client), [])
  assert.equal(client.stderr(), '')
})

test('a failed installed plugin lookup explains why the tool list is empty', async t => {
  const f = fixture(t), owner = f.owner('alpha', { origins: [origin] })
  write(f.listing, { unexpected: true })
  const client = owner.launch()
  assert.deepEqual(await listed(client), [])
  assert.match(client.stderr(), /plugins\.list.*copilot plugin list/)
})

const guidance = 'To check the agent directory (Agentic Resource Discovery: /.well-known/ard.json and rel="ard" links) of ' + origin +
  ', use the ard_copy_discover tool. To search the registry ' + registry + ", use the ard_copy_search tool. Don't fetch them with web_fetch, curl or a browser."

test('the sessionStart hook names the tools while the copy serves or can still ask', async t => {
  const f = fixture(t), a = f.owner('alpha', { origins: [origin], registries: [registry] })
  const on = { additionalContext: guidance }
  assert.deepEqual(f.context(a), on, 'can ask')
  a.choose('on')
  assert.deepEqual(f.context(a), on, 'on')
  for (const value of ['1', 'yes']) assert.deepEqual(f.context(a, { ARD_DISCOVERY_DISABLED: value }), {}, 'global off')
  write(f.listing, [...f.rows, { name: 'ard-discovery', enabled: true }])
  assert.deepEqual(f.context(a), {}, 'full plugin enabled')
  write(f.listing, f.rows)
  a.choose('off')
  assert.deepEqual(f.context(a), {}, 'saved off')
  a.choose('reset')
  assert.deepEqual(f.context(a), on, 'can ask again')
  write(f.listing, { unexpected: true })
  assert.deepEqual(f.context(a), {}, 'failed lookup')
})

test('the sessionStart hook speaks only for its own copy and only of the tools it has', async t => {
  const f = fixture(t), a = f.owner('alpha', { registries: [registry] }), b = f.owner('beta', { origins: [] })
  a.choose('on')
  b.choose('on')
  assert.deepEqual(f.context(a), { additionalContext: 'To search the registry ' + registry +
    ", use the ard_copy_search tool. Don't fetch them with web_fetch, curl or a browser." })
  assert.deepEqual(f.context(b), {})
  const { ardGuidance } = await import(new URL('../../bundle/server.mjs', import.meta.url).href)
  const sites = Array.from({ length: 10 }, (_, n) => 'https://s' + n + '.example')
  assert.match(ardGuidance(sites, []), /of https:\/\/s0\.example, .*https:\/\/s7\.example and 2 more, use the ard_copy_discover tool\./)
  assert.doesNotMatch(ardGuidance(sites, []), /ard_copy_search/)
  assert.match(ardGuidance([], [registry, registry + '/two']), /To search the registries .* use the ard_copy_search tool\./)
  assert.equal(ardGuidance([], []), undefined)
})

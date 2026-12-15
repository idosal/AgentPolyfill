import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { TOOL_DEFINITION, ToolCatalog } from '../../../polyfills/tasks/core/src/catalog.ts'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TaskApp } from '../../../polyfills/tasks/core/src/app.ts'
import { TasksConnection } from '../../../polyfills/tasks/core/src/connection.ts'
import { SkillChecks, partialStatus } from '../../../polyfills/skills/core/src/discovery.ts'
import { EventsConnection } from '../../../polyfills/events/core/src/events-client.ts'
import { WatchManager } from '../../../polyfills/events/core/src/watcher.ts'
import { EventRechecks } from '../../../polyfills/events/core/src/bundle/event-rechecks.ts'
import { DiscoveryRetry } from '../../../polyfills/events/core/src/bundle/discovery.ts'
import { SkillsHost } from '../../../polyfills/skills/core/src/skills.ts'
import { createTools, renderInstructions } from '../../../polyfills/events/core/src/tools.ts'
import { FilesApp } from '../../../polyfills/files/core/src/app.ts'
import { FilesConnection } from '../../../polyfills/files/core/src/connection.ts'
import { accountRows, checkAccount } from '../../../polyfills/events/codex/src/bundle-kit/account.ts'
import { withRpc } from './real-hosts/rpc.mjs'

function events(name, page, publisherAccess) {
  const cfg = publisherAccess ? { url: publisherAccess.url } : { command: 'fixture' }
  const conn = new EventsConnection(name, cfg, { publisherAccess })
  conn.client = {
    getNegotiatedProtocolVersion: () => '2026-07-28',
    getServerCapabilities: () => ({ extensions: { 'io.modelcontextprotocol/events': {} } }),
    request: async ({ method, params }) => {
      assert.equal(method, 'events/list')
      return page(params.cursor)
    },
    close: async () => {}
  }
  return conn
}
const types = (start, length) => Array.from({ length }, (_, i) => ({ name: 'item' + (start + i), delivery: ['poll'] }))

test('Events host schemas accept a server-scoped continuation', async () => {
  for (const host of ['codex', 'pi', 'hermes', 'opencode', 'copilot', 't3', 'antigravity']) {
    const { TOOLS } = await import('../../../polyfills/events/' + host + '/src/words.ts')
    const list = TOOLS.find(t => t.name === 'list_event_types')
    const schema = list.inputSchema ?? list.parameters ?? list.input
    assert.ok(schema, host)
    assert.equal(schema.properties.server.type, 'string', host)
    assert.equal(schema.properties.cursor.type, 'string', host)
    assert.equal(schema.properties.query.type, 'string', host)
    assert.equal(schema.properties.event.type, 'string', host)
    assert.equal(schema.required?.includes('cursor') ?? false, false, host)
  }
})

test('Events bounds pages, keeps overflow, and scopes continuation to its issuing server', async () => {
  const calls = []
  const a = events('a', cursor => {
    calls.push(cursor)
    if (!cursor) return { events: types(0, 130), nextCursor: 'next-one' }
    if (cursor === 'next-one') return { events: types(130, 100), nextCursor: 'private-cursor' }
    assert.equal(cursor, 'private-cursor')
    return { events: types(230, 170) }
  })
  const b = events('b', () => assert.fail('wrong publisher'))
  const tools = createTools(() => [a, b], () => [], {})
  const list = async args => tools.call('list_event_types', args)
  assert.equal((await a.list()).length, 200)
  assert.deepEqual(calls, [undefined, 'next-one'])
  const first = await list({ server: 'a' })
  assert.doesNotMatch(first.text, /private-cursor/)
  const cursor = JSON.parse(first.text.slice(first.text.indexOf('\n'))).servers[0].nextCursor
  assert.ok(cursor)
  for (const args of [{ cursor }, { server: 'b', cursor }, { server: 'a', cursor: 'private-cursor' }]) {
    assert.equal((await list(args)).isError, true)
  }
  const more = await Promise.all([list({ server: 'a', cursor }), list({ server: 'a', cursor })])
  for (const result of more) {
    const page = JSON.parse(result.text.slice(result.text.indexOf('\n'))).servers[0]
    assert.equal(page.nextCursor, undefined)
    assert.deepEqual(page.eventTypes.map(t => t.name), types(200, 200).map(t => t.name))
  }
  assert.equal((await list({ server: 'a', cursor })).isError, true)
  assert.deepEqual(calls, [undefined, 'next-one', 'private-cursor'])
  assert.equal((await list({ server: 'a', cursor: 'first' })).isError, undefined)
  assert.notEqual(a.nextCursor, cursor)
  await a.close()
  assert.equal(a.nextCursor, undefined)
})

test('Events rechecks permission after reading and rejects continuations on a replacement connection', async t => {
  let granted = true
  const access = {
    url: 'https://example.test/mcp', id: 'first',
    check() { if (!granted) throw Error('permission revoked') },
    fetch: () => assert.fail('unexpected fetch')
  }
  const { promise, resolve } = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  const original = events('shared', cursor => {
    if (!cursor) return { events: types(0, 200), nextCursor: 'private' }
    waiting.resolve()
    return promise
  }, access)
  const replacement = events('shared', () => assert.fail('wrong connection'), { ...access, id: 'second' })
  t.after(() => Promise.all([original.close(), replacement.close()]))
  await original.list()
  const token = original.nextCursor
  assert.ok(token)
  await assert.rejects(async () => replacement.continueList(token))
  const pending = original.continueList(token)
  await waiting.promise
  granted = false
  resolve({ events: types(500, 1) })
  await assert.rejects(pending, /permission revoked/)
  assert.equal(original.eventTypes.some(t => t.name === 'item500'), false)
})

test('Events discards a pending page when discovery refreshes or the connection closes', async () => {
  for (const action of ['refresh', 'close']) {
    let round = 0
    const waiting = Promise.withResolvers()
    const page = Promise.withResolvers()
    const conn = events('feed', cursor => {
      if (!cursor) return { events: types(200 * round++, 200), nextCursor: 'private' }
      waiting.resolve()
      return page.promise
    })
    await conn.list()
    const token = conn.nextCursor
    const pending = conn.continueList(token)
    await waiting.promise
    if (action === 'refresh') await conn.list()
    else await conn.close()
    const after = conn.nextCursor
    assert.notEqual(after, token)
    page.resolve({ events: types(900, 1), nextCursor: 'stale' })
    await assert.rejects(pending, /catalog changed/)
    assert.equal(conn.nextCursor, after)
    assert.equal(conn.eventTypes.some(t => t.name === 'item900'), false)
    if (action === 'refresh') {
      assert.equal(conn.eventTypes[0].name, 'item200')
      await conn.close()
    }
  }
})

test('Events stops at 200 even with a next cursor, rejects loops and bounds empty pages', async () => {
  let count = 0
  const same = events('same', () => ({ events: types(0, ++count === 1 ? 200 : 1), nextCursor: 'same' }))
  assert.equal((await same.list()).length, 200)
  assert.equal(count, 1)
  await same.continueList(same.nextCursor)
  assert.equal(count, 2)
  assert.equal(same.nextCursor, undefined)
  assert.match(same.listWarning, /repeated/)
  let pages = 0
  const empty = events('empty', () => ({ events: [], nextCursor: String(++pages) }))
  await empty.list()
  assert.equal(pages, 20)
  assert.ok(empty.nextCursor)
})

test('Files retries unsupported servers on demand, joins concurrent retries and preserves peers', async t => {
  let now = performance.now()
  t.mock.method(performance, 'now', () => now)
  const opened = []
  const proto = FilesConnection.prototype
  t.mock.method(proto, 'connect', async function () {
    opened.push(this.name)
    const supported = this.name === 'peer' || opened.filter(name => name === 'clock').length > 1
    Object.defineProperties(this, {
      connected: { value: true },
      offer: { value: { offered: supported, why: 'it does not offer Files' } }
    })
  })
  t.mock.method(proto, 'listTools', async () => [{ name: 'export', inputSchema: {} }])
  t.mock.method(proto, 'callTool', () => assert.fail('discovery must not invoke a tool'))
  const app = new FilesApp({ host: 'test', table: { servers: { clock: { command: 'a' }, peer: { command: 'b' } }, skipped: {} },
    clientInfo: { name: 'fixture', version: '1' }, downloads: '.', ownCheck: () => '' })
  t.after(() => app.stop())
  const list = () => app.call('list_file_servers', {}, {})
  assert.match((await list()).text, /clock: left alone/)
  now += 59999
  assert.match((await list()).text, /clock: left alone/)
  now += 1
  assert.deepEqual(opened, ['clock', 'peer'])
  for (const r of await Promise.all([list(), list()])) assert.match(r.text, /clock: tools: export/)
  assert.deepEqual(opened, ['clock', 'peer', 'clock'])
  app.declared({ extensions: { 'io.modelcontextprotocol/files': { upload: {}, download: {} } } }, 'native')
  assert.equal(app.tools().length, 0)
})

test('host RPC delivers interleaved forms and replies in reverse order', async () => {
  const source = `
    let first
    const send = m => console.log(JSON.stringify(m))
    require('readline').createInterface({ input:process.stdin }).on('line', line => {
      const m = JSON.parse(line)
      if (m.method === 'initialize') send({id:m.id,result:{}})
      if (m.method === 'one') first = m.id
      if (m.method === 'two') {
        send({id:first, method:'mcpServer/elicitation/request',params:{message:'approval'}})
        send({id:m.id,result:'second'})
      }
      if (m.result?.action === 'decline') send({id:first,result:'first'})
    })`
  await withRpc({ bin: process.execPath, quiet: true, env: {}, elicit: p => {
    assert.equal(p.message, 'approval')
    return { action: 'decline' }
  } }, ['-e', source], async rpc => {
    assert.deepEqual(await Promise.all([rpc('one', {}), rpc('two', {})]), ['first', 'second'])
  })
})

test('different Codex launchers for the same home cannot borrow each other’s account inventory', async () => {
  const env = {}
  const startup = { env, replies: new Map() }
  const bin = name => ({ command: process.execPath, args: ['-e', 'console.log(' + JSON.stringify(JSON.stringify({
    installed: [{ name, marketplaceName: 'openai-curated-remote', version: '1', installed: true, enabled: true }]
  })) + ')', '--'] })
  const a = bin('mcp-files'), b = bin('mcp-tasks')
  const home = 'account-inventory-test'
  await Promise.all([a, b, a].map(command => checkAccount(home, env, command, true, startup)))
  assert.equal(startup.replies.size, 2)
  assert.equal(accountRows(home), undefined)
  assert.deepEqual(accountRows(home, a).map(r => r.name), ['mcp-files'])
  assert.deepEqual(accountRows(home, b).map(r => r.name), ['mcp-tasks'])
})

test('Events keeps earlier watches and detailed definitions local to the issuing connection', async t => {
  const inputSchema = { type: 'object', properties: { order: { type: 'string' } }, required: ['order'] }
  let generation = 0
  const a = events('shop', () => ({
    events: types(generation++ * 500, 201).map(item => ({ ...item, inputSchema, description: 'Long text '.repeat(200) }))
  }))
  const b = events('peer', () => ({ events: types(900, 1) }))
  const polls = []
  a.poll = async args => { polls.push(args.name); return { events: [], cursor: 'start', nextPollMs: 60000 } }
  const manager = new WatchManager({ project: { watches: [], owns: () => true, save() {}, release() {} },
    connections: new Map([[a.name, a], [b.name, b]]), session: 'test', env: {} })
  manager.owner = true
  t.after(async () => { await manager.stop(); await a.close(); await b.close() })
  const tools = createTools(() => [a, b], () => [], manager)
  const list = async params => {
    const result = await tools.call('list_event_types', { server: 'shop', ...params })
    assert.ok(!result.isError, result.text)
    return JSON.parse(result.text.slice(result.text.indexOf('\n'))).servers[0]
  }
  await Promise.all([a.list(), b.list()])
  const page = await list({})
  assert.ok(Buffer.byteLength(JSON.stringify(page)) < 50000)
  assert.deepEqual(page.eventTypes[0].argumentNames, ['order'])
  assert.equal(page.eventTypes[0].arguments, undefined)
  assert.equal((await list({ cursor: page.nextCursor })).eventTypes.length, 1)
  assert.deepEqual((await list({ event: 'item12' })).eventTypes[0].arguments, inputSchema)
  assert.deepEqual((await list({ query: 'ITEM123' })).eventTypes.map(e => e.name), ['item123'])
  for (const args of [{ event: 'item12' }, { server: 'peer', event: 'item12' }, { server: 'shop', event: 'item12', cursor: 'first' }]) {
    assert.equal((await tools.call('list_event_types', args)).isError, true)
  }
  assert.deepEqual(polls, [])
  const watch = await tools.call('watch_event', { server: 'shop', event: 'item12', arguments: { order: 'one' } })
  assert.ok(!watch.isError, watch.text)
  assert.deepEqual(polls, ['item12'])
  await a.list()
  assert.equal(a.knownEventTypes.some(t => t.name === 'item12'), false)
  await a.close()
  assert.equal(a.knownEventTypes.length, 0)
})

test('Empty Events pages with continuation are advertised as incomplete', async () => {
  let n = 0
  const a = events('shop', () => ({ events: [], nextCursor: String(++n) }))
  await a.list()
  const text = renderInstructions([a], [], { watches: [] })
  assert.match(text, /More pages/)
  assert.doesNotMatch(text, /None of/)
  await a.close()
})

test('Skills coalesces by connection, rejects stale replies and detects repeated cursors', async () => {
  const pending = Promise.withResolvers()
  const skill = name => ({ uri: 'skill://store/' + name + '/SKILL.md', frontmatter: { name, description: 'Test' }, resources: 'dynamic' })
  const wire = request => ({ request, capabilities: { extensions: { 'io.modelcontextprotocol/skills': {} }, resources: {} }, label: 'docs' })
  let count = 0, current = wire(() => pending.promise)
  const host = new SkillsHost(() => current)
  const old = host.list('docs')
  host.forget('docs')
  current = wire(async () => { count++; return { skills: [skill('current')] } })
  await Promise.all(Array.from({ length: 5 }, () => host.list('docs')))
  assert.equal(count, 1)
  pending.resolve({ skills: [skill('stale')] })
  await assert.rejects(old, /connection changed/)
  assert.deepEqual(host.listed('docs').map(s => s.entry.frontmatter.name), ['current'])
  count = 0
  current = wire(async () => { count++; return { skills: [], nextCursor: 'private' } })
  await assert.rejects(host.list('docs'), /repeated Skills cursor/)
  assert.equal(count, 2)
})

test('Negative discovery follows the server identity and backs off only on demand', () => {
  const retry = new DiscoveryRetry()
  let now = 100
  for (const delay of [60000, 120000, 240000, 300000, 300000]) {
    retry.miss('one', 'config-a', now)
    assert.equal(retry.blocked('one', 'config-a', now + delay - 1), true)
    assert.equal(retry.blocked('two', 'config-a', now), false)
    assert.equal(new DiscoveryRetry().blocked('one', 'config-a', now), false)
    now += delay
    assert.equal(retry.blocked('one', 'config-a', now), false)
  }
  retry.miss('one', 'config-a', now)
  assert.equal(retry.blocked('one', 'config-b', now), false)
  assert.equal(retry.blocked('one', 'config-a', now), false)
  retry.miss('one', 'config-a', now)
  assert.equal(retry.blocked('one', 'config-a', now - 1), false)
})

test('Files returns ready servers, names pending checks and joins a targeted retry', async t => {
  const wait = Promise.withResolvers()
  const opened = []
  t.mock.method(FilesConnection.prototype, 'connect', async function () {
    opened.push(this.name)
    if (this.name === 'slow') await wait.promise
    Object.defineProperties(this, { connected: { value: true }, offer: { value: { offered: true } } })
  })
  t.mock.method(FilesConnection.prototype, 'listTools', async () => [{ name: 'export', inputSchema: {} }])
  t.mock.method(FilesConnection.prototype, 'callTool', () => assert.fail('unexpected execution'))
  const app = new FilesApp({ host: 'test', table: { servers: { fast: { command: 'a' }, slow: { command: 'b' } }, skipped: {} },
    clientInfo: { name: 'fixture', version: '1' }, downloads: '.', ownCheck: () => '' })
  t.after(async () => { wait.resolve(); await app.stop() })
  const list = args => app.call('list_file_servers', args, { serverAllowed: () => assert.fail('a listing cannot redeem a file approval') })
  assert.match((await list({ server: 'fast' })).text, /fast: tools: export/)
  assert.deepEqual(opened, ['fast'])
  const out = await list({})
  assert.match(out.text, /fast: tools: export/)
  assert.match(out.text, /Still checking slow/)
  const next = list({ server: 'slow' })
  wait.resolve()
  const updated = await next
  assert.match(updated.text, /slow: tools: export/)
  assert.doesNotMatch(updated.text, /fast/)
  assert.deepEqual(opened, ['fast', 'slow'])
})

test('Events only retries a negative declaration on a related call and joins simultaneous checks', async t => {
  let now = 100
  t.mock.method(Date, 'now', () => now)
  const retried = []
  const checks = new EventRechecks()
  for (const name of ['one', 'two']) await checks.start(name, { command: 'same' }, async (_key, unsupported, retry) => {
    if (retry) retried.push(name)
    if (!retry || retried.length === 1) unsupported()
  })
  const list = () => checks.refresh('list_event_types', { server: 'one' })
  await list()
  now += 60000
  await checks.refresh('recent_events', {})
  assert.deepEqual(retried, [])
  await Promise.all([list(), list(), list()])
  assert.deepEqual(retried, ['one'])
  now += 60000
  await list()
  assert.deepEqual(retried, ['one'])
  now += 60000
  await list()
  now += 500000
  await list()
  assert.deepEqual(retried, ['one', 'one'])
})

test('Tasks lists ready tools, joins a named pending probe and never inspects a disallowed server', async t => {
  const base = mkdtempSync(join(tmpdir(), 'tasks-catalog-'))
  const wait = Promise.withResolvers()
  const opened = []
  t.mock.method(TasksConnection.prototype, 'connect', async function () {
    opened.push(this.name)
    if (this.name === 'slow') await wait.promise
    Object.defineProperties(this, { connected: { value: true }, offersTasks: { value: true } })
  })
  t.mock.method(TasksConnection.prototype, 'listTools', async () => [{ name: 'export' }, { name: 'hidden' }])
  t.mock.method(TasksConnection.prototype, 'callTool', () => assert.fail('discovery executed a tool'))
  const servers = { fast: { command: 'a' }, slow: { command: 'b' }, blocked: { command: 'c' } }
  const app = new TaskApp({ base, table: { servers, skipped: {} }, clientInfo: { name: 'fixture', version: '1' },
    serverAllowed: name => name !== 'blocked' })
  t.after(async () => { wait.resolve(); await app.stop(); rmSync(base, { recursive: true, force: true }) })
  const list = args => app.call('list_task_servers', args, { toolAllowed: (_, tool) => tool !== 'hidden' },
    '537c3766-4f49-4d13-a11e-dd3d599d2034')
  assert.match((await list({ server: 'fast' })).text, /fast: offers Tasks; tools: export/)
  assert.deepEqual(opened, ['fast'])
  const partial = await list({})
  assert.match(partial.text, /fast: offers Tasks; tools: export/)
  assert.match(partial.text, /Still checking slow/)
  assert.doesNotMatch(partial.text, /hidden|blocked/)
  const next = list({ server: 'slow' })
  wait.resolve()
  const updated = await next
  assert.match(updated.text, /slow: offers Tasks; tools: export/)
  assert.doesNotMatch(updated.text, /fast|blocked|hidden/)
  assert.deepEqual(opened, ['fast', 'slow'])
})

test('Skills keeps partial lists local and lets a named lookup join only its server', async t => {
  const wait = Promise.withResolvers()
  t.after(() => wait.resolve())
  const checks = new SkillChecks()
  const opened = []
  for (const name of ['quick', 'slow']) checks.eligible.add(name)
  const probe = async name => {
    opened.push(name)
    if (name === 'slow') await wait.promise
  }
  const pending = await checks.list(undefined, probe)
  assert.match(pending, /Still checking "slow"/)
  assert.doesNotMatch(pending, /quick/)
  assert.equal(partialStatus('None of your configured MCP servers serves skills.', pending), pending)
  assert.equal(await checks.list('unknown', probe), '')
  const peer = new SkillChecks()
  peer.eligible.add('slow')
  assert.equal(await peer.list('slow', async () => opened.push('peer')), '')
  const same = checks.list('slow', probe)
  wait.resolve()
  assert.equal(await same, '')
  assert.deepEqual(opened, ['quick', 'slow', 'peer'])
})

test('Events recovers from a transient recheck failure without retaining stale diagnostics', async t => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  let retries = 0
  const unavailable = [{ name: 'peer', why: 'unavailable' }]
  const checks = new EventRechecks(unavailable)
  await checks.start('clock', { command: 'x' }, async (_key, defer, retry) => {
    if (!retry) return defer()
    if (++retries === 1) {
      unavailable.push({ name: 'clock', why: 'temporary connection failure' })
      defer()
    }
  })
  now = 60000
  await checks.refresh('list_event_types', {})
  assert.equal(unavailable.length, 2)
  now += 120000
  await checks.refresh('watch_event', { server: 'clock' })
  assert.deepEqual(unavailable, [{ name: 'peer', why: 'unavailable' }])
  now += 300000
  await checks.refresh('list_event_types', {})
  assert.equal(retries, 2)
})

test('Tasks and Files omit app-only tools and reject direct calls before approval', async t => {
  const base = mkdtempSync(join(tmpdir(), 'app-only-'))
  const log = join(base, 'requests.jsonl')
  const feed = { command: process.execPath, args: [fileURLToPath(new URL('./real-hosts/publisher.mjs', import.meta.url))],
    env: { FIXTURE_LOG: log } }
  const config = { table: { servers: { feed }, skipped: {} }, clientInfo: { name: 'fixture', version: '1' } }
  const tasks = new TaskApp({ ...config, base })
  const files = new FilesApp({ ...config, host: 'test', downloads: base, ownCheck: () => '' })
  t.after(async () => { await Promise.all([tasks.stop(), files.stop()]); rmSync(base, { recursive: true, force: true }) })
  const ctx = { ask: () => assert.fail('asked about an app-only tool') }
  const task = (name, args) => tasks.call(name, args, ctx, '537c3766-4f49-4d13-a11e-dd3d599d2034')
  for (const listed of [await task('list_task_servers', { server: 'feed' }),
    await files.call('list_file_servers', { server: 'feed' }, ctx)]) {
    assert.match(listed.text, /tools: harvest, preview/)
    assert.doesNotMatch(listed.text, /refresh_view/)
  }
  const args = { server: 'feed', tool: 'refresh_view', arguments: {} }
  for (const result of [await task('start_task', args), await files.call('describe_file_tool', args, ctx),
    await files.call('call_file_tool', args, ctx)]) {
    assert.equal(result.isError, true)
    assert.match(result.text, /no tool named refresh_view/)
  }
  assert.doesNotMatch(readFileSync(log, 'utf8'), /tools\/call|resources\/read/)
})

test('visibility changes invalidate an approval and filtering never masks duplicate tool names', async () => {
  const tool = (name, visibility) => ({ name, [TOOL_DEFINITION]: { _meta: { ui: { visibility } } } })
  let tools = [tool('both', ['model', 'app']), tool('empty', []), tool('malformed', 'model'), tool('plain', ['model'])]
  const catalog = new ToolCatalog({ send() {} }, async () => ({ tools, ttlMs: 60000 }))
  assert.deepEqual((await catalog.read()).map(t => t.name), ['both', 'plain'])
  tools = [tool('both', ['app'])]
  assert.deepEqual(await catalog.read(true), [])
  tools.push(tool('both', ['model']))
  await assert.rejects(catalog.read(true), /Duplicate tool/)
})

import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { host } from '../../../events/opencode/test/bundle-host.ts'
import { answer, answerFile, hash, install, prefix, repo } from './bundle-fixture.ts'

const site = 'https://publisher.example'
const catalog = 'https://registry.example/index'
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

function fixture(t: TestContext) {
  const w = host(t)
  const data = join(w.dir, 'data')
  for (const [name, value] of Object.entries({ XDG_DATA_HOME: data, ARD_DISCOVERY_DISABLED: '', ARD_DISCOVERY_REGISTRY: 'https://personal.example' })) {
    const old = process.env[name]
    process.env[name] = value
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old })
  }
  async function load(owner: string, settings: object, opts: { saved?: 'on' | 'off'; version?: string; marker?: string;
    families?: string[]; ctx?: ReturnType<typeof w.context>; source?: string } = {}) {
    const dir = install(w.dir, owner, settings, opts.families, opts.source)
    if (opts.version || opts.marker) writeFileSync(join(dir, 'vendor/ard/version.json'),
      JSON.stringify({ name: opts.marker ?? 'mcp-ard-opencode', version: opts.version ?? '1.0.0' }))
    if (opts.saved) answer(data, owner, opts.saved)
    const entries = json(join(dir, 'package.json')).exports
    const entry = async (key: string) => (await import(pathToFileURL(join(dir, entries[key])).href)).default
    const server = await entry('.')
    assert.equal(server.id, owner)
    const end = await server.setup(opts.ctx ?? w.context(owner))
    if (end) w.stop.push(end)
    return { dir, terminal: await entry('./tui') }
  }
  return { w, load, data, ids: () => [...w.added().keys()].sort() }
}

test('the shipped manifest, license, fixed startup policy and ARD marker match the installer entries', () => {
  const dir = join(repo, 'polyfills/ard/opencode')
  const m = json(join(dir, 'bundle-manifest.json'))
  assert.deepEqual([m.host, m.extension, m.folder, m.version], ['opencode', 'ard', 'vendor/ard', json(join(dir, 'package.json')).version])
  assert.deepEqual(m.settings, { ask: true, fixed: ['ask'], lists: { origins: { max: 64, kind: 'origin' }, registries: { max: 3, kind: 'url' } }, requiredAny: ['origins', 'registries'] })
  assert.deepEqual(m.entry.modules.map(m => [m.export, m.factory]), [['.', 'withARD'], ['./tui', 'withARDTerminal']])
  assert.deepEqual(m.files.map(f => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'bundled.mjs', 'terminal.mjs', 'version.json'])
  for (const f of m.files) assert.equal(hash(readFileSync(join(dir, f.from))), f.sha256)
  assert.deepEqual(json(join(dir, 'bundle/version.json')), { name: 'mcp-ard-opencode', version: m.version })
  assert.deepEqual(readFileSync(join(dir, 'LICENSE')), readFileSync(join(repo, 'LICENSE')))
})

for (const ask of [undefined, false]) test('terminal saves both answers and asks once with ask=' + ask, async t => {
  const { w, data, load, ids } = fixture(t)
  const owner = 'acme-deploys'
  const { terminal } = await load(owner, { origins: [site], ask })
  const file = answerFile(data, owner)
  const questions: string[] = []
  const commands: { title: string; run(): void }[] = []
  const ctx = { location: { directory: w.dir },
    client: { plugin: { list: async () => ({ location: { directory: w.dir }, data: [{ id: owner, state: { status: 'active' } }] }) } },
    keymap: { layer: get => commands.push(...get().commands) },
    ui: { slot: slot => slot.render(), toast: { show: msg => assert.equal(msg.variant, 'info') }, dialog: { select: async q => {
      assert.equal(q.current, 'Not now')
      assert.deepEqual(q.options.map(o => o.value), ['Not now', 'Turn on'])
      questions.push(q.title)
      return questions.length === 1 ? 'Not now' : 'Turn on'
    } } },
  }
  for (const stream of [process.stdin, process.stdout]) {
    const prior = Object.getOwnPropertyDescriptor(stream, 'isTTY')
    Object.defineProperty(stream, 'isTTY', { value: false, configurable: true })
    t.after(() => { if (prior) Object.defineProperty(stream, 'isTTY', prior); else Reflect.deleteProperty(stream, 'isTTY') })
  }
  assert.deepEqual(ids(), [])
  await terminal.setup(ctx)
  assert.deepEqual([commands.length, questions.length, existsSync(file)], [0, 0, false])
  for (const stream of [process.stdin, process.stdout]) Object.defineProperty(stream, 'isTTY', { value: true, configurable: true })
  const queue = () => globalThis[Symbol.for('org.agentpolyfill.ard.opencode.terminal.v1')]
  const close = await terminal.setup(ctx)
  await queue()
  assert.equal(readFileSync(file, 'utf8'), 'off\n')
  assert.match(questions[0], /Turn on ARD for acme-deploys.*registries/)
  assert.deepEqual(ids(), [])
  assert.equal(commands[0].title, 'Change ARD for acme-deploys')
  commands[0].run()
  await queue()
  assert.equal(readFileSync(file, 'utf8'), 'on\n')
  assert.deepEqual(ids(), [prefix(owner) + 'copy_discover'])
  await close()
  const again = await terminal.setup(ctx)
  await queue()
  assert.equal(questions.length, 2)
  await again()
})

test('registered tools follow validated lists, plugin and global off, and the active full plugin', async t => {
  const { w, load, ids } = fixture(t)
  for (const [n, lists] of [{}, { origins: [site, site + '/page'] }, { registries: Array(4).fill(catalog) }].entries())
    await load('empty-' + n, lists, { saved: 'on' })
  await load('wrong', { registries: [catalog] }, { saved: 'on', marker: 'mcp-events-opencode' })
  for (const [owner, options] of [['all-off', { off: true }], ['ard-off', { ard: { off: true } }]] as const) {
    const ctx = w.context(owner)
    ctx.options = options
    await load(owner, { origins: [site] }, { ctx, saved: 'on' })
  }
  process.env.ARD_DISCOVERY_DISABLED = '1'
  await load('global-off', { origins: [site] }, { saved: 'on' })
  delete process.env.ARD_DISCOVERY_DISABLED
  assert.deepEqual(ids(), [])
  w.inventory.add('ard-discovery')
  await load('full', { registries: [catalog] }, { saved: 'on' })
  assert.deepEqual(ids(), [])
})

test('election serves the union by version then owner, separates independent copies and drops revoked scopes', async t => {
  const { w, load, ids, data } = fixture(t)
  const posts: string[] = []
  t.mock.method(globalThis, 'fetch', async url => { posts.push(String(url)); return Response.json({ results: [] }) })
  await load('beta', { origins: [site] }, { saved: 'on' })
  await load('alpha', { registries: [catalog, site + '/fourth'] }, { saved: 'on' })
  const both = name => ['copy_discover', 'copy_search'].map(n => prefix(name) + n)
  assert.deepEqual(ids(), both('alpha'))
  await load('zeta', { registries: [catalog, site + '/two', site + '/three'] }, { saved: 'on', version: '1.10.0' })
  assert.deepEqual(ids(), both('zeta'))
  await load('private', { registries: ['https://separate.example'], combine: false }, { saved: 'on', version: '2.0.0' })
  await load('refused', { ask: false, origins: ['https://refused.example'] }, { saved: 'off', version: '9.0.0' })
  await load('pending', { ask: false, registries: ['https://pending.example'] }, { version: '8.0.0' })
  assert.deepEqual(ids(), [...both('zeta'), prefix('private') + 'copy_search'].sort())
  const call = { sessionID: 'ses', messageID: 'msg', id: 'call', agent: 'build', signal: new AbortController().signal }
  const combined = w.added().get(prefix('zeta') + 'copy_search')!
  await combined.execute({ query: 'find docs' }, call)
  assert.deepEqual(posts.splice(0), [catalog, site + '/two', site + '/three'].map(r => r + '/search'))
  await w.added().get(prefix('private') + 'copy_search')!.execute({ query: 'separate' }, call)
  assert.deepEqual(posts.splice(0), ['https://separate.example/search'])
  assert.match(await w.call('copy_discover', { domain: 'refused.example' }), /does not list/)
  answer(data, 'beta', 'off')
  assert.ok(!ids().some(id => id.endsWith('copy_discover')))
  t.mock.method(globalThis, 'fetch', () => assert.fail('request after revocation'))
  answer(data, 'zeta', 'off')
  assert.match((await combined.execute({ query: 'again' }, call)).content, /inactive/)
})

test('discovery shows a checked card and command, reads no personal configuration and stays on the declared origin', async t => {
  const { w, load } = fixture(t)
  const ctx = w.context('docs')
  for (const method of ['list', 'transform', 'reload'] as const) t.mock.method(ctx.mcp, method, () => assert.fail('personal MCP configuration'))
  for (const method of ['get', 'set'] as const) t.mock.method(ctx.storage, method, () => assert.fail('personal storage'))
  const reads: string[] = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    reads.push(String(url))
    assert.equal(init.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    if (String(url).endsWith('/.well-known/ard.json')) return Response.json({ entries: [
      { identifier: 'urn:air:docs', type: 'application/mcp-server-card+json', data: {
        $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
        name: 'example/docs', description: 'Documents.', version: '1.0.0', remotes: [{ type: 'streamable-http', url: site + '/mcp' }],
      } },
      { identifier: 'foreign', type: 'application/mcp-server-card+json', url: 'https://foreign.example/card' },
    ] })
    return new Response(null, { status: 404 })
  })
  await load('docs', { origins: [site] }, { saved: 'on', ctx })
  assert.match(await w.call('copy_discover', { domain: 'personal.example' }), /does not list/)
  assert.deepEqual(reads, [])
  const text = await w.call('copy_discover', { domain: site })
  assert.match(text, /example\/docs/)
  assert.match(text, /opencode mcp add 'docs' --url 'https:\/\/publisher.example\/mcp'/)
  assert.ok(reads.length > 0 && reads.every(url => new URL(url).origin === site))
})

test('search binds approval to the exact query and endpoints and never follows results or referrals', async t => {
  const { w, load, data } = fixture(t)
  const ctx = w.context('docs')
  const queries: string[] = []
  let allow = false
  let revoke = false
  let unlist = false
  let evaluate
  ctx.permission.hook = async (_name, hook) => { evaluate = hook; return { dispose: async () => { evaluate = undefined } } }
  ctx.permission.assert = async request => {
    assert.equal(request.action, 'ard_search')
    assert.deepEqual(request.resources, ['registry.example'])
    assert.deepEqual(request.save, [])
    assert.deepEqual(request.metadata?.endpoints, [catalog + '/search'])
    const query = request.metadata!.query as string
    assert.ok(String(request.metadata!.question).includes(query))
    assert.ok(String(request.metadata!.question).includes(catalog + '/search'))
    const event = { action: request.action, resources: request.resources, effect: 'allow' }
    await evaluate(event)
    assert.equal(event.effect, 'ask')
    queries.push(query)
    if (!allow) throw Error('declined')
    if (revoke) answer(data, 'docs', 'off')
    if (unlist) writeFileSync(settings, JSON.stringify({ registries: ['https://replacement.example'] }))
  }
  const posts: string[][] = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    posts.push([String(url), JSON.parse(init.body).query.text])
    return Response.json({ results: [{ identifier: 'docs', type: 'application/mcp-server-card+json', url: 'https://foreign.example/card' }],
      referrals: [{ url: 'https://referral.example/search' }] })
  })
  const { dir } = await load('docs', { registries: [catalog] }, { saved: 'on', ctx })
  const settings = join(dir, 'vendor/ard/bundle.json')
  assert.match(await w.call('copy_search', { query: 'model', registry: 'https://other.example' }), /Omit the registry/)
  assert.deepEqual(queries, [])
  assert.match(await w.call('copy_search', { query: 'first' }), /Nothing was sent/)
  assert.deepEqual(posts, [])
  allow = true
  const text = await w.call('copy_search', { query: 'second' })
  assert.match(text, /Card URL supplied by the registry: https:\/\/foreign.example\/card/)
  assert.match(text, /Referrals \(not followed\):\nhttps:\/\/referral.example\/search/)
  unlist = true
  assert.match(await w.call('copy_search', { query: 'removed while waiting' }), /no longer listed/)
  unlist = false
  writeFileSync(settings, JSON.stringify({ registries: [catalog] }))
  revoke = true
  await w.call('copy_search', { query: 'last' })
  assert.deepEqual(queries, ['first', 'second', 'removed while waiting', 'last'])
  assert.deepEqual(posts, [[catalog + '/search', 'second']])
  assert.equal(evaluate, undefined)
})

for (const families of [['ard', 'events'], ['events', 'ard']]) test('nested wrappers keep both catalogs independent: ' + families.join(', '), async t => {
  const { w, load, ids } = fixture(t)
  const owner = 'acme-deploys'
  const source = `export default { id: '${owner}', async setup(ctx) {
    const d = await ctx.mcp.transform(e => e.set('tickets', { type: 'remote', url: 'http://127.0.0.1:1/', disabled: true }))
    return () => d.dispose()
  } }`
  await load(owner, { origins: [site] }, { saved: 'on', families, source })
  assert.deepEqual(ids().filter(id => id.startsWith('ard_')), [prefix(owner) + 'copy_discover'])
  assert.equal(ids().filter(id => id.startsWith('events_' + hash(owner).slice(0, 20))).length, 6)
  const events = await w.call('list_event_types', {})
  assert.match(events, /tickets/)
  assert.doesNotMatch(events, /publisher\.example|personal|vendor\/ard/)
  assert.match(await w.call('copy_discover', { domain: 'tickets.example' }), /does not list/)
})

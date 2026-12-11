import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { host } from '../../../events/opencode/test/bundle-host.ts'
import { digest, install, repo, setup, toolId } from './bundle-fixture.ts'

const call = { sessionID: 'ses_one', agent: 'build', messageID: 'msg', id: 'call', signal: new AbortController().signal }
const site = 'https://docs.example'
const schema = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'
const catalog = (entries: unknown[]) => ({ specVersion: '1.0', entries })
const entry = (id: string, content: object) => ({ identifier: id, type: 'application/mcp-server-card+json', ...content })
const card = (remotes: object[]) => ({ $schema: schema, name: 'com.example/docs', version: '1.0.0', description: 'Docs.', remotes })
const remote = (url: string, headers: object[] = []) => ({ type: 'streamable-http', url, headers })

function fixture(t: TestContext) {
  const w = host(t)
  const data = join(w.dir, 'data')
  const old = { XDG_DATA_HOME: process.env.XDG_DATA_HOME, MCP_SERVER_CARDS_DISABLED: process.env.MCP_SERVER_CARDS_DISABLED }
  process.env.XDG_DATA_HOME = data
  delete process.env.MCP_SERVER_CARDS_DISABLED
  t.after(() => {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  const choice = (owner: string) => join(data, 'opencode/mcp-cards/bundled/choices', digest(owner), 'answer')
  function answer(owner: string, value: string) {
    mkdirSync(dirname(choice(owner)), { recursive: true })
    writeFileSync(choice(owner), value + '\n')
  }
  const ids = () => [...w.added().keys()].filter(id => id.startsWith('cards_')).sort()
  async function load(owner: string, settings?: object, options = {}, marker?: object, ctx = w.context(owner)) {
    const dir = install(w.dir, owner)
    const folder = join(dir, 'vendor/server-cards')
    if (settings) writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings))
    if (marker) writeFileSync(join(folder, 'version.json'), JSON.stringify(marker))
    const plugin = (await import(pathToFileURL(join(folder, 'owner-server.mjs')).href)).default
    ctx.options = options
    const stop = await plugin.setup(ctx)
    if (stop) w.stop.push(stop)
    return folder
  }
  const lookup = async (owner: string, domain: string) => {
    const tool = w.added().get(toolId(owner))
    assert.ok(tool, 'expected the elected discovery tool for ' + owner)
    return (await tool.execute({ domain }, call)).content
  }
  return { w, choice, answer, ids, lookup, load }
}

function publisher(t: TestContext, remotes: object[] = []) {
  const requests: URL[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const request = new URL(url)
    requests.push(request)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'manual')
    return request.pathname === '/.well-known/ai-catalog.json'
      ? Response.json(catalog([entry('docs', { data: card(remotes) })]))
      : new Response(null, { status: 404 })
  })
  return requests
}

test('the manifest registers the server and terminal wrappers and ships six checked files', () => {
  const adapter = join(repo, 'polyfills/server-cards/opencode')
  const json = (file: string) => JSON.parse(readFileSync(join(adapter, file), 'utf8'))
  const manifest = json('bundle-manifest.json')
  assert.deepEqual([manifest.extension, manifest.host, manifest.folder, manifest.version],
    ['server-cards', 'opencode', 'vendor/server-cards', json('package.json').version])
  assert.deepEqual(manifest.entry, { package: 'package.json', argument: '{owner}', modules: [
    { export: '.', fallback: 'main', file: '{folder}/owner-server.mjs', module: '{folder}/bundled.mjs', factory: 'withCards' },
    { export: './tui', file: '{folder}/owner-terminal.mjs', module: '{folder}/terminal.mjs', factory: 'withCardsTerminal' },
  ] })
  assert.deepEqual(manifest.settings, { ask: false, lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] })
  assert.deepEqual(json('bundle/version.json'), { name: 'mcp-cards-opencode', version: manifest.version })
  assert.deepEqual(manifest.files.map(f => f.to).sort(), ['LICENSE', 'README.md', 'THIRD_PARTY_LICENSES.txt', 'bundled.mjs', 'terminal.mjs', 'version.json'])
  for (const file of manifest.files) assert.equal(digest(readFileSync(join(adapter, file.from))), file.sha256)
  assert.deepEqual(readFileSync(join(adapter, 'LICENSE')), readFileSync(join(repo, 'LICENSE')))
})

test('setup wraps both existing entries, repeats without changes and restores the original plugin', async t => {
  const { w } = fixture(t)
  const dir = install(w.dir, 'owner', undefined, [])
  const pkg = join(dir, 'package.json')
  writeFileSync(pkg, JSON.stringify({ name: 'owner', version: '1.0.0', exports: { '.': './own.mjs', './tui': './ui.mjs' } }, null, 2) + '\n')
  writeFileSync(join(dir, 'ui.mjs'), "export default { id: 'original-ui', setup() {} }\n")
  const snapshot = () => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
    .map(entry => [join(entry.parentPath, entry.name), entry.isDirectory() ? null : readFileSync(join(entry.parentPath, entry.name))]))
  const original = snapshot()
  const args = ['server-cards', '--origin', 'http://127.0.0.1:1']
  setup(dir, ...args)
  const installed = snapshot()
  const entries = JSON.parse(readFileSync(pkg, 'utf8')).exports
  assert.deepEqual(entries, { '.': './vendor/server-cards/owner-server.mjs', './tui': './vendor/server-cards/owner-terminal.mjs' })
  assert.equal((await import(pathToFileURL(join(dir, entries['./tui'])).href)).default.id, 'original-ui')
  assert.match(setup(dir, ...args), /Nothing changed\./)
  assert.deepEqual(snapshot(), installed)
  setup(dir, '--remove', 'server-cards')
  assert.deepEqual(snapshot(), original)
})

test('only listed origins can be described, with quoted add commands and no server configuration access', async t => {
  const { w, ids, load, lookup, choice } = fixture(t)
  const ctx = w.context('owner')
  for (const method of ['list', 'reload', 'transform'] as const) t.mock.method(ctx.mcp, method, () => assert.fail('MCP configuration access'))
  ctx.storage = { get: async () => assert.fail('storage read'), set: async () => assert.fail('storage write'), remove: async () => assert.fail('storage removal') }
  const requests = publisher(t, [
    remote(site + '/mcp', [{ name: 'X-Team', value: "R&D's docs" }]),
    { type: 'sse', url: site + '/sse' },
    remote(site + '/key', [{ name: 'X-Key', isSecret: true }]),
    remote(site + '/dupe', [{ name: 'Team', value: 'docs' }, { name: 'team', value: 'other' }]),
    remote(site + '/ref', [{ name: 'X-Team', value: '{env:TEAM}' }]),
    { type: 'streamable-http', url: site + '/future', supportedProtocolVersions: ['9999-01-01'] },
  ])
  await load('owner', { origins: [site + '/'] }, {}, undefined, ctx)
  assert.deepEqual(ids(), [toolId('owner')])
  for (const target of ['https://personal.example', 'https://foreign.example', site + ':444']) {
    assert.match(await lookup('owner', target), /does not list/)
  }
  assert.equal(requests.length, 0)
  const text = await lookup('owner', site + '/page')
  const header = process.platform === 'win32' ? "'X-Team=R&D''s docs'" : "'X-Team=R&D'\\''s docs'"
  assert.ok(text.includes("opencode mcp add 'docs' --url '" + site + "/mcp' --header " + header), text)
  assert.match(text, /--header 'X-Key=\{env:MCP_DOCS__X_KEY_[A-Z2-7]+\}'/)
  assert.equal(text.match(/opencode mcp add/g)?.length, 2)
  assert.doesNotMatch(text, /--header 'X-Team=\{env:TEAM\}'/)
  assert.match(text, /none of which OpenCode speaks/)
  assert.deepEqual(requests.map(url => url.origin), [site, site])
  assert.deepEqual(w.asks, [])
  assert.equal(existsSync(choice('owner')), false)
})

test('absent, empty, oversized and partially invalid lists offer no tool and cannot displace an owner', async t => {
  const { load, ids } = fixture(t)
  const invalid = [undefined, { origins: [] }, { origins: [site, site + '/page'] }, { origins: Array(65).fill(site) }]
  for (const [i, settings] of invalid.entries()) await load('empty-' + i, settings)
  assert.deepEqual(ids(), [])
  await load('valid', { origins: [site] })
  await load('newer', { origins: [] }, {}, { name: 'mcp-cards-opencode', version: '9.1.0' })
  await load('wrong-marker', { origins: [site] }, {}, { name: 'mcp-events-opencode', version: '9.1.0' })
  assert.deepEqual(ids(), [toolId('valid')])
})

test("the copy passes through the owner's MCP declaration without inspecting existing server entries", async t => {
  const { w, ids } = fixture(t)
  const dir = install(w.dir, 'owner')
  const folder = join(dir, 'vendor/server-cards')
  writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ origins: [site] }))
  const { withCards } = await import(pathToFileURL(join(folder, 'bundled.mjs')).href)
  const ctx = w.context('owner')
  let writes = 0
  const inaccessible = () => assert.fail('read the MCP configuration')
  ctx.mcp.list = inaccessible
  ctx.mcp.transform = async callback => {
    callback({ list: inaccessible, get: inaccessible, update: inaccessible, remove: inaccessible,
      set: key => { assert.equal(key, 'owner-server'); writes++ } })
    return { dispose: async () => {} }
  }
  const owner = { id: 'owner', async setup(received: typeof ctx) {
    const registered = await received.mcp.transform(editor => editor.set('owner-server', w.cfg('owner')))
    return () => registered.dispose()
  } }
  w.stop.push(await withCards(owner, 'owner').setup(ctx))
  assert.equal(writes, 1)
  assert.deepEqual(ids(), [toolId('owner')])
})

test('full inventory, per-family and plugin off options, and the global off switch suppress the copy', async t => {
  const { w, load, ids } = fixture(t)
  await load('local-off', { origins: [site] }, { cards: { off: true } })
  await load('plugin-off', { origins: [site] }, { off: true })
  assert.deepEqual(ids(), [])
  process.env.MCP_SERVER_CARDS_DISABLED = '1'
  await load('global-off', { origins: [site] })
  delete process.env.MCP_SERVER_CARDS_DISABLED
  assert.deepEqual(ids(), [])
  await load('active', { origins: [site] }, { events: { off: true } })
  assert.deepEqual(ids(), [toolId('active')])
  w.inventory.add('mcp-server-cards')
  await load('full-active', { origins: [site] })
  assert.deepEqual(ids(), [])
})

test('asking requires a saved on, and a saved off excludes an automatic copy from the union', async t => {
  const { load, ids, lookup, answer, w } = fixture(t)
  const requests = publisher(t)
  await load('alpha', { origins: [site] })
  await load('beta', { origins: ['https://beta.example'], ask: true })
  answer('gamma', 'off')
  await load('gamma', { origins: ['https://gamma.example'] })
  assert.deepEqual(ids(), [toolId('alpha')])
  assert.match(await lookup('alpha', 'beta.example'), /does not list/)
  assert.match(await lookup('alpha', 'gamma.example'), /does not list/)
  answer('beta', 'on')
  assert.match(await lookup('alpha', 'beta.example'), /Discovery for https:\/\/beta.example/)
  const count = requests.length
  answer('beta', 'off')
  assert.match(await lookup('alpha', 'beta.example'), /does not list/)
  const stale = w.added().get(toolId('alpha'))!
  answer('alpha', 'off')
  assert.deepEqual(ids(), [])
  assert.match((await stale.execute({ domain: site }, call)).content, /inactive/)
  assert.equal(requests.length, count)
})

test('newest version then owner ID serves the union, while a separate copy serves only its origins', async t => {
  const { load, ids, lookup } = fixture(t)
  const reads = publisher(t)
  const older = Array.from({ length: 64 }, (_, i) => 'https://site-' + i + '.example')
  for (const [owner, version, origins] of [
    ['alpha', '1.9.0', older], ['zulu', '1.10.0', [site]], ['beta', '1.10.0', [site, 'https://b.example']],
  ] as const) {
    await load(owner, { origins }, {}, { name: 'mcp-cards-opencode', version })
    assert.deepEqual(ids(), [toolId(owner)])
  }
  await load('solo', { origins: ['https://solo.example'], combine: false })
  assert.deepEqual(ids(), [toolId('beta'), toolId('solo')].sort())
  for (const origin of [site, older[63], 'https://b.example']) {
    assert.ok((await lookup('beta', origin)).includes('Discovery for ' + origin))
    assert.equal(reads.filter(u => u.origin === origin && u.pathname === '/.well-known/ai-catalog.json').length, 1)
  }
  assert.match(await lookup('beta', 'solo.example'), /does not list/)
  assert.match(await lookup('solo', site), /does not list/)
  assert.match(await lookup('solo', 'solo.example'), /Discovery for https:\/\/solo.example/)
})

for (const outer of ['cards', 'events']) test('the same plugin serves Cards and Events with outer wrapper ' + outer, async t => {
  const { w, ids, lookup } = fixture(t)
  const owner = 'tickets'
  const dir = install(w.dir, owner, undefined, ['events', 'server-cards'])
  writeFileSync(join(dir, 'vendor/server-cards/bundle.json'), JSON.stringify({ origins: [site] }))
  const original = { id: owner, async setup(ctx: ReturnType<typeof w.context>) {
    const registration = await ctx.mcp.transform(editor => editor.set(owner, w.cfg(owner)))
    return () => registration.dispose()
  } }
  const { withEvents } = await import(pathToFileURL(join(dir, 'vendor/events/bundled.mjs')).href)
  const { withCards } = await import(pathToFileURL(join(dir, 'vendor/server-cards/bundled.mjs')).href)
  const plugin = outer === 'cards' ? withCards(withEvents(original, owner), owner) : withEvents(withCards(original, owner), owner)
  w.stop.push(await plugin.setup(w.context(owner)))
  assert.deepEqual(ids(), [toolId(owner)])
  assert.equal([...w.added().keys()].filter(id => id.startsWith('events_')).length, 6)
  const events = await w.call('list_event_types', {})
  assert.deepEqual([...events.matchAll(/"server":\s*"([^"]+)"/g)].map(m => m[1]), [owner])
  assert.doesNotMatch(events, /docs\.example|server-cards/)
  const requests = publisher(t)
  assert.match(await lookup(owner, 'tickets.example'), /does not list/)
  assert.match(await lookup(owner, site), /Discovery for https:\/\/docs.example/)
  assert.ok(requests.every(url => url.origin === site))
})

async function web(t: TestContext, handler: RequestListener) {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }))
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

test('native Fetch keeps linked cards on the selected origin and refuses even a same-origin redirect', async t => {
  const { load, lookup } = fixture(t)
  let outside = 0
  const other = await web(t, (_req, res) => { outside++; res.end() })
  const paths: string[] = []
  const origin = await web(t, (req, res) => {
    paths.push(req.url!)
    if (req.url === '/.well-known/ai-catalog.json') res.end(JSON.stringify(catalog([
      entry('elsewhere', { url: other + '/card' }), entry('moved', { url: '/redirect' }), entry('docs', { url: '/docs' }),
    ])))
    else if (req.url === '/redirect') { res.writeHead(302, { location: '/destination' }); res.end() }
    else if (req.url === '/docs') res.end(JSON.stringify(card([remote(origin + '/mcp')])))
    else { res.writeHead(404); res.end() }
  })
  await load('owner', { origins: [origin, other] })
  const text = await lookup('owner', origin)
  assert.ok(text.includes("opencode mcp add 'docs' --url '" + origin + "/mcp'"), text)
  assert.match(text, /does not follow redirects/)
  assert.equal(outside, 0)
  assert.deepEqual(paths.sort(), ['/', '/.well-known/ai-catalog.json', '/docs', '/redirect'])
})

function localTerminal(t: TestContext) {
  for (const stream of [process.stdin, process.stdout]) {
    const old = Object.getOwnPropertyDescriptor(stream, 'isTTY')
    Object.defineProperty(stream, 'isTTY', { value: true, configurable: true })
    t.after(() => old ? Object.defineProperty(stream, 'isTTY', old) : Reflect.deleteProperty(stream, 'isTTY'))
  }
}

test('a terminal with no usable origin or a disabled family runs only the previous plugin', async t => {
  const { w, choice } = fixture(t)
  localTerminal(t)
  const owner = 'stand-aside'
  const folder = join(install(w.dir, owner), 'vendor/server-cards')
  const { withCardsTerminal } = await import(pathToFileURL(join(folder, 'terminal.mjs')).href)
  const ctx = new Proxy({}, { get: () => assert.fail('unexpected terminal context access') })
  const cleanup = () => {}
  const setup = t.mock.fn(received => { assert.equal(received, ctx); return cleanup })
  const terminal = withCardsTerminal({ id: 'original', setup }, owner)
  assert.equal(terminal.id, 'original')
  const cases = [
    { origins: [] }, { origins: [site, site + '/page'] }, { origins: ['http://public.example'] },
    ...['1', 'TRUE', 'on', 'yes'].map(off => ({ origins: [site], off })),
  ]
  for (const [i, { origins, off }] of cases.entries()) {
    writeFileSync(join(folder, 'bundle.json'), JSON.stringify({ origins, ask: true }))
    if (off) process.env.MCP_SERVER_CARDS_DISABLED = off
    assert.equal(await terminal.setup(ctx), cleanup)
    assert.equal(setup.mock.callCount(), i + 1)
    assert.equal(existsSync(choice(owner)), false)
  }
})

test('the installed terminal can decline once and later turn on the asking copy', async t => {
  const { w, load, choice, ids } = fixture(t)
  const owner = 'kit'
  const folder = await load(owner, { origins: [site], ask: true })
  const terminal = (await import(pathToFileURL(join(folder, 'owner-terminal.mjs')).href)).default
  assert.deepEqual(ids(), [])
  localTerminal(t)
  const location = { directory: w.dir }
  const questions: string[] = []
  let commands: { id: string; title: string; run(): void }[] = []
  let decided: () => void
  const ctx = {
    location, client: { plugin: { list: async () => ({ location, data: [{ id: owner, state: { status: 'active' } }] }) } },
    ui: {
      slot: slot => slot.render(), toast: { show() {} },
      dialog: { select: async question => {
        questions.push(question.title)
        assert.equal(question.current, 'Not now')
        assert.deepEqual(question.options.map(option => option.value), ['Not now', 'Turn on'])
        setImmediate(() => decided())
        return questions.length === 1 ? 'Not now' : 'Turn on'
      } },
    },
    keymap: { layer: get => { commands = get().commands } },
  }
  const asked = new Promise<void>(resolve => { decided = resolve })
  const stop = await terminal.setup(ctx)
  t.after(() => stop())
  await asked
  assert.deepEqual(ids(), [])
  assert.equal(readFileSync(choice(owner), 'utf8'), 'off\n')
  assert.equal(commands[0].id, 'cards.' + digest(owner))
  assert.equal(commands[0].title, 'Change Server Cards for kit')
  const changed = new Promise<void>(resolve => { decided = resolve })
  commands[0].run()
  await changed
  assert.equal(readFileSync(choice(owner), 'utf8'), 'on\n')
  assert.deepEqual(ids(), [toolId(owner)])
  assert.equal(questions.length, 2)
  assert.match(questions[0], /Turn on Server Cards for kit/)
})

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs, { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deferred, runtime, setEnv, setup } from '../../../events/pi/test/bundle-fixture.ts'
import { card, localWeb, TYPE } from './harness'

const root = fileURLToPath(new URL('../..', import.meta.url))
const events = join(root, '../../events/pi')
type Runtime = ReturnType<typeof runtime>

async function copy(r: Runtime, home: string, name: string, settings: object, version?: string, source = root) {
  const owner = join(home, name)
  const manifest = JSON.parse(readFileSync(join(source, 'bundle-manifest.json'), 'utf8'))
  const file = join(owner, 'package.json')
  const pkg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) :
    { name, type: 'module', pi: { extensions: ['./own.js'] } }
  const folder = join(owner, manifest.folder)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(owner, 'own.js'), '')
  for (const { from, to } of manifest.files) copyFileSync(join(source, from), join(folder, to))
  const [entry] = manifest.entry.json
  pkg.pi.extensions.push(entry.append.replace('{folder}', manifest.folder))
  writeFileSync(file, JSON.stringify(pkg))
  writeFileSync(join(folder, 'bundle.json'), JSON.stringify(settings))
  if (version) writeFileSync(join(folder, 'version.json'), JSON.stringify({ name: 'mcp-cards-pi', version }))
  const path = join(folder, 'bundled.js')
  const extension = await import(pathToFileURL(path).href)
  extension.default(r.api(manifest.extension + '/' + name))
  return path
}

const tools = (r: Runtime, name: string, family = 'server-cards') =>
  r.registrations.get(family + '/' + name)!.filter(tool => tool.exposure !== 'hidden')

async function lookup(r: Runtime, name: string, domain: string) {
  const [tool] = tools(r, name)
  assert.equal(tool?.name, 'cards_' + name + '_discover_mcp_servers')
  return tool.execute('id', { domain }, undefined, undefined, r.ctx)
}

function publisher(t: TestContext, remotes = card().remotes) {
  const calls: URL[] = []
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init: RequestInit) => {
    assert.equal(init.redirect, 'manual')
    assert.equal(init.credentials, 'omit')
    calls.push(new URL(input))
    return String(input).endsWith('/ai-catalog.json')
      ? Response.json({ specVersion: '1.0', entries: [{ identifier: 'docs', type: TYPE, data: card({ remotes }) }] })
      : new Response(null, { status: 404 })
  })
  return calls
}

test('the installed files, version marker and origin settings match a fresh build', t => {
  const out = setup(t)
  execFileSync(process.execPath, [join(root, 'build.mjs'), '--out', out])
  const manifest = JSON.parse(readFileSync(join(root, 'bundle-manifest.json'), 'utf8'))
  const pkg = JSON.parse(readFileSync(join(root, 'extension/package.json'), 'utf8'))
  assert.deepEqual([manifest.extension, manifest.host, manifest.folder, manifest.version], ['server-cards', 'pi', 'vendor/server-cards', pkg.version])
  assert.deepEqual(manifest.settings, { ask: false, lists: { origins: { max: 64, kind: 'origin' } }, required: ['origins'] })
  assert.deepEqual(manifest.entry.json, [{ file: 'package.json', path: ['pi', 'extensions'], append: './{folder}/bundled.js' }])
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'version.json'), 'utf8')), { name: 'mcp-cards-pi', version: pkg.version })
  for (const name of ['bundled.js', 'version.json']) assert.deepEqual(readFileSync(join(root, 'bundle', name)), readFileSync(join(out, name)))
  for (const file of manifest.files) assert.equal(createHash('sha256').update(readFileSync(join(root, file.from))).digest('hex'), file.sha256)
})

test('only listed origins are read and usable Pi add commands are displayed as text', async t => {
  const home = setup(t), r = runtime(home)
  t.after(() => r.stop())
  const site = 'https://publisher.example'
  const calls = publisher(t, [
    { type: 'streamable-http', url: site + '/mcp', headers: [{ name: 'X-Note', value: "a'b" }] },
    { type: 'sse', url: site + '/sse' },
    { type: 'streamable-http', url: site + '/other', headers: [{ name: 'X-Note', value: '!literal' }] },
    { type: 'streamable-http', url: site + '/later', supportedProtocolVersions: ['2026-07-28'] },
  ])
  await copy(r, home, 'alpha', { origins: [site] })
  const personal = join(home, 'mcp.json')
  const config = JSON.stringify({ mcpServers: { outside: { url: 'https://outside.example/mcp' } } })
  writeFileSync(personal, config)
  mkdirSync(join(home, '.pi'))
  writeFileSync(join(home, '.pi/mcp.json'), config)
  const reads = t.mock.method(fs, 'readFileSync')
  syncBuiltinESMExports()
  t.after(() => { reads.mock.restore(); syncBuiltinESMExports() })
  await r.start()
  assert.deepEqual(r.questions, [])
  assert.equal(tools(r, 'alpha').length, 1)
  assert.equal((await lookup(r, 'alpha', 'outside.example')).isError, true)
  assert.equal(calls.length, 0)
  const result = await lookup(r, 'alpha', site)
  assert.ok(!result.isError)
  assert.match(result.content[0].text, /1 with a valid Server Card/)
  assert.ok(result.content[0].text.includes("pi mcp add 'example-docs' --url 'https://publisher.example/mcp' --header " +
    (process.platform === 'win32' ? "'X-Note=a''b'" : "'X-Note=a'\\''b'")))
  assert.equal(result.content[0].text.match(/pi mcp add/g)?.length, 1)
  assert.deepEqual(calls.map(u => u.origin), [site, site])
  assert.ok(reads.mock.calls.every(call => !String(call.arguments[0]).endsWith('mcp.json')))
  assert.equal(readFileSync(personal, 'utf8'), config)
})

test('native Fetch reads loopback cards and stops at redirects even to another listed origin', async t => {
  const home = setup(t), r = runtime(home)
  t.after(() => r.stop())
  const site = await localWeb()
  t.after(() => site.close())
  const redirect = createServer((_req, res) => { res.writeHead(302, { location: site.origin }); res.end() })
  await new Promise<void>(resolve => redirect.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => { redirect.closeAllConnections(); redirect.close(() => resolve()) }))
  const origin = 'http://127.0.0.1:' + (redirect.address() as AddressInfo).port
  await copy(r, home, 'alpha', { origins: [origin, site.origin] })
  await r.start()
  const stopped = await lookup(r, 'alpha', origin)
  assert.match(stopped.content[0].text, /does not follow redirects/)
  assert.equal(site.requests.length, 0)
  const direct = await lookup(r, 'alpha', site.origin)
  assert.ok(direct.content[0].text.includes("pi mcp add 'example-docs' --url '" + site.origin + "/mcp'"))
  assert.deepEqual(site.requests.map(req => req.path).sort(), ['/.well-known/ai-catalog.json', '/', '/docs.json'].sort())
  assert.equal(existsSync(join(home, 'mcp.json')), false)
})

test('empty, malformed and oversized origin lists offer no tools', async t => {
  const home = setup(t), r = runtime(home)
  t.after(() => r.stop())
  for (const [index, origins] of [undefined, [], ['https://valid.example', 'https://bad.example/path'], Array.from({ length: 65 }, (_, i) => 'https://o' + i + '.example')].entries())
    await copy(r, home, 'plugin' + index, { origins, combine: false })
  await r.start()
  for (const list of r.registrations.values()) assert.deepEqual(list, [])
})

for (const [alpha, beta, leader] of [['1.1.0', '1.10.0', 'beta'], ['2.0.0', '2.0.0', 'alpha']]) {
  test('the ' + leader + ' copy serves the union at versions ' + alpha + ' and ' + beta + ', with a separate owner', async t => {
    const home = setup(t), r = runtime(home)
    t.after(() => r.stop())
    const calls = publisher(t)
    for (const [name, version] of [['beta', beta], ['gamma', '3.0.0'], ['alpha', alpha]]) {
      await copy(r, home, name, { combine: name !== 'gamma', origins: ['https://' + name + '.example', 'https://shared.example'] }, version)
    }
    await r.start()
    assert.deepEqual(tools(r, leader === 'alpha' ? 'beta' : 'alpha'), [])
    for (const domain of ['alpha.example', 'beta.example', 'shared.example'])
      assert.ok(!(await lookup(r, leader, domain)).isError)
    assert.ok(!(await lookup(r, 'gamma', 'gamma.example')).isError)
    assert.equal((await lookup(r, leader, 'gamma.example')).isError, true)
    assert.equal((await lookup(r, 'gamma', 'alpha.example')).isError, true)
    assert.equal(calls.filter(u => u.hostname === 'shared.example' && u.pathname.endsWith('ai-catalog.json')).length, 1)
  })
}

for (const answer of ['Not now', 'Turn on']) {
  test('ask remembers ' + answer + ' and applies it inside a combined group', async t => {
    const home = setup(t)
    publisher(t)
    for (const ask of [true, false]) {
      const r = runtime(home, true, answer)
      try {
        await copy(r, home, 'alpha', { origins: ['https://alpha.example'] })
        await copy(r, home, 'beta', { ask, origins: ['https://beta.example'] })
        await r.start()
        assert.equal(r.questions.length, ask ? 1 : 0)
        if (ask) {
          assert.deepEqual(r.questions[0].options, ['Not now', 'Turn on'])
          assert.match(r.questions[0].title, /Turn on Server Cards for beta/)
        }
        assert.equal(!!(await lookup(r, 'alpha', 'beta.example')).isError, answer === 'Not now')
        assert.ok(!(await lookup(r, 'alpha', 'alpha.example')).isError)
      } finally { await r.stop() }
    }
  })
}

test('the preference withdraws a live lookup and cancels its outstanding fetch', async t => {
  const home = setup(t), r = runtime(home, true, 'Not now')
  t.after(() => r.stop())
  const started = deferred<void>()
  let requests = 0
  t.mock.method(globalThis, 'fetch', (_url: unknown, init: RequestInit) => {
    requests++
    init.signal!.throwIfAborted()
    started.resolve()
    return new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true }))
  })
  await copy(r, home, 'alpha', { origins: ['https://alpha.example'] })
  await r.start()
  const [stale] = tools(r, 'alpha')
  const pending = lookup(r, 'alpha', 'alpha.example')
  await started.promise
  assert.deepEqual(await r.fire('input', { source: 'rpc', text: 'cards preference alpha' }), { action: 'handled' })
  assert.equal((await pending).isError, true)
  const count = requests
  assert.deepEqual(tools(r, 'alpha'), [])
  assert.equal((await stale.execute('id', { domain: 'alpha.example' }, undefined, undefined, r.ctx)).isError, true)
  assert.equal(requests, count)
  const id = createHash('sha256').update('alpha\0' + realpathSync(join(home, 'alpha'))).digest('hex')
  assert.equal(readFileSync(join(home, 'mcp-server-cards-pi-choices', id, 'choice'), 'utf8'), 'off\n')
})

test('unattended consent and the global switch leave the copy off', async t => {
  const home = setup(t)
  setEnv(t, 'MCP_SERVER_CARDS_DISABLED', '')
  for (const off of ['', '1', 'true', 'On', 'YES']) {
    process.env.MCP_SERVER_CARDS_DISABLED = off
    const r = runtime(home, !!off)
    try {
      await copy(r, home, 'alpha', { ask: true, origins: ['https://alpha.example'] })
      await r.start()
      assert.deepEqual(tools(r, 'alpha'), [])
      assert.deepEqual(r.questions, [])
    } finally { await r.stop() }
  }
})

test('Events and Cards exclude both copy entries and keep independent preferences', async t => {
  const home = setup(t), r = runtime(home, true, 'Not now')
  t.after(() => r.stop())
  const calls = publisher(t)
  const eventEntry = await copy(r, home, 'alpha', { origins: ['https://events.example'] }, undefined, events)
  const cardEntry = await copy(r, home, 'alpha', { origins: ['https://cards.example'] })
  const rows = [['own', join(home, 'alpha/own.js')], ['events_copy', eventEntry], ['cards_copy', cardEntry]].map(([name, extensionPath]) =>
    ({ name, extensionPath, config: { command: 'unused', enabled: false } }))
  for (const label of ['events/alpha', 'server-cards/alpha']) r.seen.set(label, rows)
  await r.start()
  const catalog = tools(r, 'alpha', 'events').find(tool => tool.name === 'events_alpha_list_event_types')!
  const result = await catalog.execute('id', {}, undefined, undefined, r.ctx)
  assert.match(result.content[0].text, /\bown\b/)
  assert.doesNotMatch(result.content[0].text, /events_copy|cards_copy|cards\.example/)
  assert.equal((await lookup(r, 'alpha', 'events.example')).isError, true)
  assert.deepEqual(calls, [])
  await r.fire('input', { source: 'rpc', text: 'events preference alpha' })
  assert.equal(tools(r, 'alpha', 'events').length, 0)
  assert.ok(!(await lookup(r, 'alpha', 'cards.example')).isError)
})

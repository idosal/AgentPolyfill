import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { deferred, runtime, setup, setEnv } from '../../../events/pi/test/bundle-fixture'
import { localWeb } from '../../../server-cards/pi/test/harness'
import { adapter, pack } from './bundled-fixture'

type Runtime = ReturnType<typeof runtime>
async function load(r: Runtime, dir: string, label: string, family = 'ard') {
  const entry = join(dir, 'vendor', family, 'bundled.js')
  const mod = await import(pathToFileURL(entry).href)
  mod.default(r.api(label))
}
const visible = (r: Runtime, label: string) => r.registrations.get(label)!.filter(t => t.exposure !== 'hidden')
const toolNames = (r: Runtime, label: string) => visible(r, label).map(t => t.name)
const choice = (root: string, name: string) => join(root, 'ard-discovery-pi-choices',
  createHash('sha256').update(name + '\0' + realpathSync(join(root, name))).digest('hex'), 'choice')

test('the copy and its version match a clean build and the manifest files match their hashes', t => {
  const out = setup(t)
  execFileSync(process.execPath, [join(adapter, 'build.mjs'), '--out', out], { cwd: adapter })
  for (const file of ['bundled.js', 'version.json']) assert.deepEqual(readFileSync(join(adapter, 'bundle', file)), readFileSync(join(out, file)))
  const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'))
  assert.deepEqual([manifest.extension, manifest.host, manifest.folder], ['ard', 'pi', 'vendor/ard'])
  assert.deepEqual(manifest.settings, { ask: true, fixed: ['ask'], lists: {
    origins: { max: 64, kind: 'origin' }, registries: { max: 3, kind: 'url' } }, requiredAny: ['origins', 'registries'] })
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'version.json'), 'utf8')), { name: 'mcp-ard-pi', version: manifest.version })
  for (const file of manifest.files) {
    assert.equal(createHash('sha256').update(readFileSync(join(adapter, file.from))).digest('hex'), file.sha256, file.to)
  }
})

for (const settings of [{}, { ask: false }]) {
  test('ARD requires a saved interactive grant with settings ' + JSON.stringify(settings), async t => {
    const root = setup(t), dir = pack(root, 'alpha', { ...settings, origins: ['https://alpha.example'] })
    const boot = async (hasUI: boolean, answer: string) => {
      const r = runtime(root, hasUI, answer)
      await load(r, dir, 'alpha')
      await r.start()
      return r
    }
    const headless = await boot(false, 'Turn on')
    assert.deepEqual(toolNames(headless, 'alpha'), [])
    assert.deepEqual(headless.questions, [])
    assert.equal(existsSync(choice(root, 'alpha')), false)
    await headless.stop()
    const declined = await boot(true, 'Not now')
    assert.deepEqual(declined.questions[0]?.options, ['Not now', 'Turn on'])
    assert.match(declined.questions[0]!.title, /Turn on ARD for alpha.*registries/)
    assert.deepEqual(toolNames(declined, 'alpha'), [])
    assert.equal(readFileSync(choice(root, 'alpha'), 'utf8'), 'off\n')
    await declined.stop()
    const changed = await boot(true, 'Turn on')
    assert.deepEqual(changed.questions, [])
    assert.deepEqual(toolNames(changed, 'alpha'), [])
    assert.deepEqual(await changed.fire('input', { source: 'rpc', text: 'ard preference alpha' }), { action: 'handled' })
    assert.deepEqual(toolNames(changed, 'alpha'), ['ard_alpha_copy_discover'])
    assert.equal(readFileSync(choice(root, 'alpha'), 'utf8'), 'on\n')
    await changed.stop()
    const unattended = await boot(false, 'Turn on')
    assert.deepEqual(toolNames(unattended, 'alpha'), [])
    await unattended.stop()
    const saved = await boot(true, 'Not now')
    assert.deepEqual(saved.questions, [])
    assert.deepEqual(toolNames(saved, 'alpha'), ['ard_alpha_copy_discover'])
    await saved.stop()
  })
}

test('the global off switch and an Events version marker suppress ARD', async t => {
  const root = setup(t), dir = pack(root, 'alpha', { registries: ['https://alpha.example'] })
  setEnv(t, 'ARD_DISCOVERY_DISABLED', '')
  for (const value of ['1', 'TRUE', 'on', 'yes', '']) {
    if (!value) writeFileSync(join(dir, 'vendor/ard/version.json'), '{"name":"mcp-events-pi","version":"9.0.0"}')
    process.env.ARD_DISCOVERY_DISABLED = value
    const r = runtime(root)
    await load(r, dir, 'alpha')
    await r.start()
    assert.deepEqual(toolNames(r, 'alpha'), [])
    assert.deepEqual(r.questions, [])
    assert.equal(existsSync(choice(root, 'alpha')), false)
    await r.stop()
  }
})

for (const [alpha, beta, winner] of [['1.2.0', '1.10.0', 'beta'], ['2.0.0', '2.0.0', 'alpha']]) {
  test('the elected ' + winner + ' copy merges only permitted lists and honours separate service', async t => {
    const root = setup(t), r = runtime(root)
    setEnv(t, 'ARD_DISCOVERY_REGISTRY', 'https://personal.example')
    const origins = ['alpha', 'beta', 'separate', 'off'].map(n => 'https://' + n + '.example')
    for (const [name, version, i] of [['beta', beta, 1], ['separate', '4.0.0', 2], ['off', '5.0.0', 3], ['alpha', alpha, 0]] as const) {
      await load(r, pack(root, name, {
        origins: [origins[i]], registries: [origins[i], 'https://shared.example', ...(name === winner ? [] : [origins[i] + '/extra'])],
        combine: name !== 'separate',
      }, { version }), name)
    }
    let answer = "Don't send it"
    const questions: string[] = []
    r.ctx.ui.select = async (title, options) => {
      if (options.includes('Turn on')) return title.includes('for off?') ? 'Not now' : 'Turn on'
      assert.deepEqual(options, ["Don't send it", 'Send the search'])
      questions.push(title)
      return answer
    }
    const requests: { url: string; init?: RequestInit }[] = []
    t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
      requests.push({ url: String(input), init })
      return Response.json({ results: [], referrals: [{ url: 'https://referral.example/next' }] })
    })
    await r.start()
    t.after(() => r.stop())
    const combined = visible(r, winner), separate = visible(r, 'separate')
    assert.deepEqual(combined.map(t => t.name), ['ard_' + winner + '_copy_discover', 'ard_' + winner + '_copy_search'])
    assert.deepEqual(toolNames(r, winner === 'beta' ? 'alpha' : 'beta'), [])
    assert.deepEqual(toolNames(r, 'off'), [])
    assert.equal(separate.length, 2)
    for (const domain of [...origins.slice(2), 'https://personal.example']) {
      assert.equal((await combined[0]!.execute('id', { domain }, undefined, undefined, r.ctx)).isError, true)
    }
    assert.equal((await separate[0]!.execute('id', { domain: origins[0] }, undefined, undefined, r.ctx)).isError, true)
    for (const domain of origins.slice(0, 2)) {
      const result = await combined[0]!.execute('id', { domain }, undefined, undefined, r.ctx)
      assert.match(result.content[0].text, /ARD discovery for/)
      assert.ok(requests.some(req => req.url === domain + '/.well-known/ard.json'))
    }
    assert.ok(requests.every(req => origins.slice(0, 2).includes(new URL(req.url).origin)))
    requests.length = 0
    const search = (args: object) => combined[1]!.execute('id', args, undefined, undefined, r.ctx)
    assert.equal((await search({ query: 'find docs', registry: 'https://model.example' })).isError, true)
    assert.equal(questions.length, 0)
    assert.equal((await search({ query: 'find docs' })).isError, true)
    assert.equal(requests.length, 0)
    answer = 'Send the search'
    const result = await search({ query: 'find docs' })
    assert.equal(questions.length, 2)
    assert.equal(questions[0], questions[1])
    const endpoints = [`https://${winner}.example/search`, 'https://shared.example/search', `https://${winner === 'alpha' ? 'beta' : 'alpha'}.example/search`]
    assert.ok(questions[0]!.includes(endpoints.join(', ')))
    assert.ok(questions[0]!.includes('Query: "find docs"'))
    assert.deepEqual(requests.map(req => req.url), endpoints)
    assert.ok(requests.every(req => req.init?.method === 'POST' && JSON.parse(String(req.init.body)).query.text === 'find docs'))
    assert.match(result.content[0].text, /Referrals \(not followed\):\nhttps:\/\/referral.example\/next/)
  })
}

test('discovery returns a checked card and Pi add command without an add tool or configuration write', async t => {
  const web = await localWeb()
  t.after(() => web.close())
  const root = setup(t), r = runtime(root)
  const config = join(root, 'mcp.json')
  writeFileSync(config, 'unreadable as JSON')
  await load(r, pack(root, 'alpha', { origins: [web.origin] }), 'alpha')
  await r.start()
  t.after(() => r.stop())
  assert.deepEqual(toolNames(r, 'alpha'), ['ard_alpha_copy_discover'])
  const result = await visible(r, 'alpha')[0]!.execute('id', { domain: web.origin }, undefined, undefined, r.ctx)
  assert.equal(result.isError, undefined, result.content[0].text)
  assert.ok(result.content[0].text.includes("Pi add command: pi mcp add 'example-docs' --url '" + web.origin + "/mcp'"))
  assert.equal(readFileSync(config, 'utf8'), 'unreadable as JSON')
  assert.ok(web.requests.every(req => req.method === 'GET'))
})

test('only an approved query reaches the loopback registry and its result URL stays text', async t => {
  const web = await localWeb()
  t.after(() => web.close())
  const root = setup(t), r = runtime(root)
  await load(r, pack(root, 'alpha', { registries: [web.origin] }), 'alpha')
  await r.start()
  t.after(() => r.stop())
  assert.deepEqual(toolNames(r, 'alpha'), ['ard_alpha_copy_search'])
  const search = (query: string) => visible(r, 'alpha')[0]!.execute('id', { query }, undefined, undefined, r.ctx)
  const questions: string[] = []
  let answer = "Don't send it"
  r.ctx.ui.select = async (title, options) => {
    questions.push(title)
    assert.deepEqual(options, ["Don't send it", 'Send the search'])
    return answer
  }
  assert.equal((await search('private draft')).isError, true)
  assert.equal(web.requests.length, 0)
  answer = 'Send the search'
  const result = await search('find docs')
  assert.deepEqual(questions, ['private draft', 'find docs'].map(query =>
    `Send this search to ${web.origin}/search?\nQuery: "${query}"\nReferrals are listed and never followed.`))
  assert.equal(result.isError, undefined)
  assert.ok(result.content[0].text.includes('Card URL supplied by the registry: ' + web.origin + '/docs.json'))
  assert.deepEqual(web.requests.map(r => [r.method, r.path, JSON.parse(r.body).query.text]), [['POST', '/search', 'find docs']])
  assert.equal(existsSync(join(root, 'mcp.json')), false)
})

test('revoking a plugin during its search question prevents a late approval from sending', async t => {
  const root = setup(t), r = runtime(root)
  await load(r, pack(root, 'alpha', { registries: ['https://registry.example'] }), 'alpha')
  await r.start()
  t.after(() => r.stop())
  const asked = deferred<AbortSignal>(), response = deferred<string>()
  r.ctx.ui.select = async (_title, options, opts) => {
    if (options.includes('Turn on')) return 'Not now'
    asked.resolve(opts!.signal!)
    return response.promise
  }
  const fetches = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [] }))
  const old = visible(r, 'alpha')[0]!
  const run = () => old.execute('id', { query: 'private question' }, undefined, undefined, r.ctx)
  const pending = run(), signal = await asked.promise
  await r.fire('input', { source: 'rpc', text: 'ard preference alpha' })
  assert.ok(signal.aborted)
  response.resolve('Send the search')
  assert.equal((await pending).isError, true)
  assert.equal((await run()).isError, true)
  assert.deepEqual(toolNames(r, 'alpha'), [])
  assert.equal(fetches.mock.callCount(), 0)
})

test('invalid or empty declarations cannot borrow the registry from the environment', async t => {
  const root = setup(t), r = runtime(root)
  setEnv(t, 'ARD_DISCOVERY_REGISTRY', 'https://personal.example')
  await load(r, pack(root, 'alpha', { origins: ['https://bad.example/path'], registries: Array.from({ length: 4 }, (_, i) => 'https://r' + i + '.example') }), 'alpha')
  await load(r, pack(root, 'beta', {}), 'beta')
  await r.start()
  assert.deepEqual(toolNames(r, 'alpha'), [])
  assert.deepEqual(toolNames(r, 'beta'), [])
  await r.stop()
})

test('Events and ARD in the same package each use only their own declarations', async t => {
  const root = setup(t), r = runtime(root)
  const dir = pack(root, 'alpha', { origins: ['https://ard.example'] }, { events: true })
  writeFileSync(join(dir, 'vendor/events/bundle.json'), JSON.stringify({ registries: ['https://events.example'] }))
  await load(r, dir, 'events', 'events')
  await load(r, dir, 'ard')
  r.seen.set('events', [
    { name: 'ownserver', config: { enabled: false, command: 'unavailable' }, extensionPath: join(dir, 'own.js') },
    { name: 'ard_entry', config: { enabled: false, command: 'unavailable' }, extensionPath: join(dir, 'vendor/ard/bundled.js') },
  ])
  await r.start()
  t.after(() => r.stop())
  assert.deepEqual(toolNames(r, 'ard'), ['ard_alpha_copy_discover'])
  assert.equal(toolNames(r, 'events').length, 6)
  assert.ok(toolNames(r, 'events').every(n => n.startsWith('events_alpha_')))
  const discover = visible(r, 'ard')[0]!
  assert.equal((await discover.execute('id', { domain: 'https://events.example' }, undefined, undefined, r.ctx)).isError, true)
  const list = visible(r, 'events').find(t => t.name.endsWith('_list_event_types'))!
  const catalog = await list.execute('id', {}, undefined, undefined, r.ctx)
  assert.match(catalog.content[0].text, /ownserver/)
  assert.doesNotMatch(catalog.content[0].text, /ard_entry|ard\.example/)
  assert.equal(existsSync(join(root, 'mcp-events-choices')), false)
  assert.equal(readFileSync(choice(root, 'alpha'), 'utf8'), 'on\n')
})

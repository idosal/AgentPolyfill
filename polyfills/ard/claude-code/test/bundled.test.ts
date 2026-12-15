import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { consentHost } from '../../../events/claude-code/test/consent-host'
import { waitFor } from '../../../events/claude-code/test/harness'

const adapter = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json'), 'utf8'))
const discover = 'ard_copy_discover'
const search = 'ard_copy_search'
// Fetch refuses these reserved ports before opening a socket. An allowed lookup still reports its sources.
const airSite = 'http://127.0.0.1:7'
const windSite = 'http://127.0.0.1:9'

function put(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data))
}

function world(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'ard-claude-test-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

function install(home: string, name: string, settings: object, version = manifest.version) {
  const root = join(home, name)
  const folder = join(root, manifest.folder)
  put(join(root, '.claude-plugin/plugin.json'), { name, version })
  for (const { from, to } of manifest.files) {
    const target = join(folder, to)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(join(adapter, from), target)
  }
  put(join(folder, 'dist/package.json'), { type: 'module', name: 'mcp-ard-claude-code', version })
  put(join(folder, 'bundle.json'), settings)
  return folder
}

type Event = Record<string, unknown>
type Next = (e: Event) => Promise<Event>
type Handler = (host: object, e: Event, next: Next) => Promise<Event>

async function load(home: string, owner: string, options: {
  interactive?: boolean; plugins?: string[]; env?: Record<string, string>; saved?: boolean
} = {}) {
  const root = join(home, owner)
  const folder = join(root, manifest.folder)
  const entry = await import(pathToFileURL(join(folder, 'hooks/ard-bundled.ts')).href)
  const store = new Map<string, unknown>()
  const key = 'ard-discovery/bundle/' + owner
  if (options.saved !== undefined) store.set(key, options.saved)
  const fake = consentHost(owner, undefined, store)
  const data = join(home, 'plugins/data', owner + '-local')
  mkdirSync(data, { recursive: true })
  const id = owner + '@local'
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 12)
  const save = () => put(join(home, 'plugins/store', owner + '_local-' + hash + '.json'), Object.fromEntries(store))
  save()
  const env = { HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session', CLAUDE_PLUGIN_DATA: data }
  const host = {
    ...fake.host, plugin: { name: owner, root }, env: { get: async (k: string) => options.env?.[k] },
    fs: {
      stat: async (path: string) => ({ realPath: realpathSync(path) }),
      list: async (path: string) => readdirSync(path, { withFileTypes: true }).map(e => ({
        name: e.name, kind: e.isDirectory() ? 'dir' : 'file', isLink: e.isSymbolicLink(), size: statSync(join(path, e.name)).size,
      })),
      read: async (path: string) => readFileSync(path, 'utf8'),
    },
    store: { ...fake.host.store,
      set: async (k: string, v: unknown) => { store.set(k, v); save() },
      delete: async (k: string) => { store.delete(k); save() },
    },
    process: {
      hookEnv: async () => env,
      run: async (argv: string[], opts?: { cwd?: string; stdin?: string }) => {
        if (argv.join(' ') === 'claude plugin list --json') {
          const rows = readdirSync(home).filter(n => existsSync(join(home, n, '.claude-plugin/plugin.json')))
            .map(n => ({ id: n + '@local', enabled: true, installPath: join(home, n) }))
          return { exitCode: 0, stdout: JSON.stringify(rows) }
        }
        if (argv[0] === '/bin/mkdir') {
          mkdirSync(join(opts!.cwd!, argv[1]!))
          return { exitCode: 0, stdout: '' }
        }
        if (argv.join(' ') === 'node --version') return { exitCode: 0, stdout: 'v22.0.0' }
        assert.equal(argv[0], 'node')
        assert.equal(argv.length, 2)
        assert.ok(['claims.js', 'scoped.js'].some(file => realpathSync(argv[1]!) === join(folder, 'dist', file)), argv.join(' '))
        // Allow both claim processes to run while the follower waits for its leader.
        return await new Promise((resolve, reject) => {
          const child = execFile('node', argv.slice(1), { env: { ...process.env, ...env } }, (error, stdout) =>
            error ? reject(error) : resolve({ exitCode: 0, stdout }))
          child.stdin!.end(opts?.stdin)
        })
      },
    },
  }
  const fallbacks = new Map<string, Handler>()
  const handlers = new Map<string, Handler[]>()
  entry.register((name: string, matcher: object, handler: Handler) => {
    if (!['command.run', 'tool.run', 'tool.check'].includes(name)) assert.deepEqual(matcher, {})
    handlers.set(name, [...(handlers.get(name) ?? []), handler])
    return { catch(fallback: Handler) { fallbacks.set(name, fallback) } }
  })
  const dispatch = (name: string, event: Event, last: Next = async e => e) => {
    const chain = handlers.get(name)!.reduceRight<Next>((next, handler) => e =>
      handler(host, e, Object.assign(next, { event: name, is: (kind: string) => kind === 'engine.create' })), last)
    return chain(event)
  }
  await dispatch('engine.*', { plugins: options.plugins ?? [] })
  const command = (args: string) => dispatch('command.run', { command: owner + '-ard', args, origin: { kind: 'composer' } })
  const start = (next?: Next) => dispatch('session.start', { cwd: root, isInteractive: options.interactive ?? true }, next)
  const call = (tool: string, args: Event) => dispatch('tool.run', { tool: 'mcp__' + owner + '__' + tool, ...args })
  const end = () => dispatch('session.end', { reason: 'exit', sessionId: 'session' })
  const fallback = (name: string, event: Event, next: Next) => fallbacks.get(name)!(host, event, next)
  return { ...fake, start, command, call, end, key, store, data, dispatch, fallback }
}

test('a copy publishes only the tools its own lists support, independently of Events and personal settings', async t => {
  for (const [settings, names] of [
    [{}, []], [{ origins: [airSite], registries: ['bad'] }, [discover]],
    [{ origins: [airSite, 'bad'], registries: [windSite] }, [search]],
    [{ origins: [airSite], registries: [windSite] }, [discover, search]],
  ] as const) {
    const home = world(t)
    install(home, 'air', settings)
    put(join(home, 'air/vendor/events/bundle.json'), { origins: [windSite] })
    const personal = join(home, '.claude.json')
    put(personal, { mcpServers: { personal: { url: windSite } } })
    const before = readFileSync(personal)
    const copy = await load(home, 'air', { saved: true, plugins: ['mcp-events'],
      env: { MCP_EVENTS_OFF: '1', ARD_DISCOVERY_REGISTRY: windSite } })
    await copy.start()
    await copy.command('')
    assert.deepEqual(copy.registered, names)
    for (const name of copy.registered) assert.equal(copy.visibility.get(name), false)
    assert.deepEqual(copy.commands, ['air-ard'])
    assert.deepEqual(copy.questions, [])
    if (names.some(n => n === discover)) {
      assert.match(String((await copy.call(discover, { domain: airSite })).result), /ARD discovery for/)
      assert.match(String((await copy.call(discover, { domain: windSite })).deny), /does not list/)
    }
    assert.ok(readdirSync(join(home, 'plugins/ard-claims')).some(f => f.endsWith('.claim.json')))
    assert.ok(!existsSync(join(home, 'plugins/events-claims')))
    assert.ok(copy.store.has(copy.key + '/loaded/' + process.pid + '/session'))
    assert.deepEqual(readFileSync(personal), before)
    await copy.end()
  }
})

test('standalone ARD, the global switch, saved off and unattended sessions suppress service', async t => {
  for (const options of [
    { saved: true, plugins: ['ard-discovery'] }, { saved: true, env: { ARD_DISCOVERY_DISABLED: '1' } },
    { saved: false }, { interactive: false }, { interactive: false, saved: true },
  ]) {
    const home = world(t)
    install(home, 'air', { origins: [airSite], ask: false })
    const copy = await load(home, 'air', options)
    await copy.start()
    await copy.command('')
    assert.deepEqual(copy.registered, [])
    assert.deepEqual(copy.questions, [])
    await copy.end()
  }
})

test('the default and a hand-edited ask:false both ask first, save either answer and honor per-plugin off', async t => {
  for (const [flags, answer] of [[{}, 'Not now'], [{ ask: false }, 'Turn on'], [{ ask: false }, 'Not now']] as const) {
    const home = world(t)
    install(home, 'air', { ...flags, origins: [airSite] })
    const copy = await load(home, 'air')
    await copy.start()
    await waitFor(() => copy.questions.length === 1)
    assert.deepEqual(copy.questions[0]!.options, ['Not now', 'Turn on'])
    assert.match(copy.questions[0]!.text, /Turn on ARD for air\?.*registries.*\/air-ard/)
    assert.ok(existsSync(join(copy.data, '.ard-discovery-asked-air')))
    assert.deepEqual(copy.registered, [])
    copy.answer(answer)
    await waitFor(() => copy.notices.length > 0)
    assert.equal(copy.store.get(copy.key), answer === 'Turn on')
    assert.deepEqual(copy.registered, answer === 'Turn on' ? [discover] : [])
    if (answer === 'Turn on') {
      await copy.command('off')
      await waitFor(() => copy.store.get(copy.key) === false)
      const names = [{ name: 'mcp__air__' + discover }, { name: 'mcp__air__list_event_types' }]
      assert.deepEqual(await copy.dispatch('tool.list', {}, async () => ({ value: names })), { value: [names[1]] })
    }
    assert.ok(!copy.store.has('mcp-events/bundle/air'))
    await copy.end()
  }
})

test('claims elect by version then name, combine the lists and respect separate and saved-off peers', async t => {
  for (const [version, separate, off, winner] of [
    ['2.0.0', false, false, 'wind'], ['1.0.0', false, false, 'air'],
    ['2.0.0', true, false, 'both'], ['2.0.0', false, true, 'air'],
  ] as const) {
    const home = world(t)
    install(home, 'air', { origins: [airSite], registries: [airSite] }, '1.0.0')
    install(home, 'wind', { origins: [windSite], registries: [windSite], ask: false, combine: !separate }, version)
    const air = await load(home, 'air', { saved: true })
    const wind = await load(home, 'wind', { saved: !off })
    await air.start(() => wind.start())
    await Promise.all([air.command(''), wind.command('')])
    for (const [name, copy] of [['air', air], ['wind', wind]] as const) {
      if (winner !== 'both' && winner !== name) {
        assert.deepEqual(copy.registered, [])
        continue
      }
      assert.deepEqual(copy.registered, [discover, search])
      const names = [discover, search].map(tool => ({ name: 'mcp__' + name + '__' + tool, description: 'stale' }))
      const listed = await copy.dispatch('tool.list', {}, async () => ({ value: names }))
      const request = copy.call(search, { query: 'test' })
      await waitFor(() => copy.questions.length === 1)
      for (const [origin, owner] of [[airSite, 'air'], [windSite, 'wind']] as const) {
        const allowed = separate ? owner === name : owner !== 'wind' || !off
        assert.equal(copy.questions[0]!.text.includes(origin + '/search'), allowed)
        for (const spec of listed.value) assert.equal(spec.description.includes(origin), allowed)
        const reply = await copy.call(discover, { domain: origin })
        if (allowed) assert.ok(String(reply.result).includes('ARD discovery for ' + origin))
        else assert.match(String(reply.deny), /does not list/)
      }
      copy.answer("Don't send")
      assert.match(String((await request).deny), /Nothing was sent/)
    }
    await Promise.all([air.end(), wind.end()])
  }
})

test('combined search advertises exactly the three destinations in the approval', async t => {
  const home = world(t)
  const sites = ['a1', 'a2', 'b1', 'b2'].map(id => 'https://' + id + '.example')
  install(home, 'air', { registries: sites.slice(0, 2) })
  install(home, 'wind', { registries: sites.slice(2) })
  const air = await load(home, 'air', { saved: true })
  const wind = await load(home, 'wind', { saved: true })
  await air.start(() => wind.start())
  await Promise.all([air.command(''), wind.command('')])
  const names = [{ name: 'mcp__air__' + search, description: 'stale' }]
  const listed = await air.dispatch('tool.list', {}, async () => ({ value: names }))
  const request = air.call(search, { query: 'sample' })
  await waitFor(() => air.questions.length === 1)
  const description = listed.value[0].description
  const question = air.questions[0]!.text
  air.answer("Don't send")
  assert.match(String((await request).deny), /Nothing was sent/)
  assert.match(description, /excludes 1 additional registry/)
  assert.equal(sites.filter(site => question.includes(site)).length, 3)
  for (const site of sites) assert.equal(description.includes(site), question.includes(site))
  await Promise.all([air.end(), wind.end()])
})

test('a pending search cannot send to a changed registry or survive withdrawal of a member', async t => {
  const home = world(t)
  install(home, 'air', { origins: [airSite] })
  const folder = install(home, 'wind', { registries: [windSite] })
  const air = await load(home, 'air', { saved: true }), wind = await load(home, 'wind', { saved: true })
  await air.start(() => wind.start())
  await Promise.all([air.command(''), wind.command('')])
  assert.deepEqual(air.registered, [discover, search])
  const tool = 'mcp__air__' + search
  const allow = async () => ({ decision: 'allow' })
  const block = { decision: 'deny', reason: 'Blocked by Claude Code.' }
  assert.equal((await air.dispatch('tool.check', { tool }, allow)).decision, 'deny')
  assert.deepEqual(await air.dispatch('tool.check', { tool, approver: 'person' }, async () => block), block)
  assert.deepEqual(await air.dispatch('tool.check', { tool: 'mcp__other__' + search }, allow), { decision: 'allow' })
  assert.equal((await air.fallback('tool.check', { tool, approver: 'person' }, allow)).decision, 'deny')
  assert.deepEqual(await air.fallback('tool.check', { tool: 'mcp__other__' + search }, allow), { decision: 'allow' })
  const injected = await air.call(search, { query: 'test', registry: airSite })
  assert.match(String(injected.deny), /Omit the registry/)
  assert.deepEqual(air.questions, [])

  const changed = air.call(search, { query: 'first query', approvedQuestion: 'fake' })
  await waitFor(() => air.questions.length === 1)
  assert.ok(air.questions[0]!.text.includes(windSite + '/search'))
  put(join(folder, 'bundle.json'), { registries: [airSite] })
  air.answer('Send search')
  assert.match(String((await changed).deny), /Nothing was sent/)

  const withdrawn = air.call(search, { query: 'second query' })
  await waitFor(() => air.questions.length === 2)
  assert.ok(air.questions[1]!.text.includes(airSite + '/search'))
  const release = await air.dispatch('command.run', {
    command: 'air-ard', args: 'release wind', origin: { kind: 'plugin', name: 'wind' },
  })
  assert.equal(release.text, 'Released.')
  air.answer('Send search')
  assert.match(String((await withdrawn).deny), /enabled ARD copies changed/)
  const names = [discover, search, 'list_event_types'].map(n => ({ name: 'mcp__air__' + n }))
  assert.deepEqual(await air.dispatch('tool.list', {}, async () => ({ value: names })), { value: [names[0], names[2]] })
  assert.match(String((await air.call(search, { query: 'again' })).deny), /no search registries/)
  await Promise.all([air.end(), wind.end()])
})

test('the coordinator requires a saved yes for a peer whose file says ask:false', async t => {
  const home = world(t)
  install(home, 'air', { origins: [airSite] }, '2.0.0')
  const folder = install(home, 'wind', { origins: [windSite], ask: false }, '1.0.0')
  const air = await load(home, 'air', { saved: true })
  await air.start(async e => {
    const suffix = createHash('sha256').update('wind@local').digest('hex').slice(0, 12)
    // A loaded marker identifies the peer's folder. Its saved answer is a separate requirement.
    put(join(home, 'plugins/store', 'wind_local-' + suffix + '.json'), {
      ['ard-discovery/bundle/wind/loaded/' + process.pid + '/session']: { folder, at: Date.now() },
    })
    return e
  })
  await air.command('')
  assert.match(String((await air.call(discover, { domain: windSite })).deny), /does not list/)
  assert.match(String((await air.call(discover, { domain: airSite })).result), /ARD discovery for/)
  await air.end()
})

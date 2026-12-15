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
const discover = 'cards_discover_mcp_servers'
// Fetch refuses these reserved ports before opening a socket. An allowed lookup still reports its sources.
const airSite = 'http://127.0.0.1:7'
const windSite = 'http://127.0.0.1:9'

function put(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data))
}

function world(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'cards-claude-test-')))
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
  put(join(folder, 'dist/package.json'), { type: 'module', name: 'mcp-cards-claude-code', version })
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
  const entry = await import(pathToFileURL(join(folder, 'hooks/cards-bundled.ts')).href)
  const store = new Map<string, unknown>()
  const key = 'mcp-server-cards/bundle/' + owner
  if (options.saved !== undefined) store.set(key, options.saved)
  const fake = consentHost(owner, undefined, store)
  const data = join(home, 'plugins/data', owner + '-local')
  mkdirSync(data, { recursive: true })
  const id = owner + '@local'
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 12)
  const save = () => put(join(home, 'plugins/store', owner + '_local-' + hash + '.json'), Object.fromEntries(store))
  save()
  const env = { HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session', CLAUDE_PLUGIN_DATA: data }
  let listings = 0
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
        assert.ok(['claims.js', 'describe.js'].some(file => realpathSync(argv[1]!) === join(folder, 'dist', file)), argv.join(' '))
        if (argv[1]!.endsWith('/describe.js') && JSON.parse(opts!.stdin!).domain === undefined) listings++
        // Allow both claim processes to run while the follower waits for its leader.
        return await new Promise((resolve, reject) => {
          const child = execFile('node', argv.slice(1), { env: { ...process.env, ...env } }, (error, stdout) =>
            error ? reject(error) : resolve({ exitCode: 0, stdout }))
          child.stdin!.end(opts?.stdin)
        })
      },
    },
  }
  const handlers = new Map<string, Handler>()
  entry.register((event: string, matcher: object, handler: Handler) => {
    assert.ok(!handlers.has(event), 'duplicate handler for ' + event)
    if (!['command.run', 'tool.run'].includes(event)) assert.deepEqual(matcher, {})
    handlers.set(event, handler)
    return { catch() {} }
  })
  const dispatch = (name: string, event: Event, next: Next = async e => e) =>
    handlers.get(name)!(host, event, Object.assign(next, { event: name, is: (kind: string) => kind === 'engine.create' }))
  await dispatch('engine.*', { plugins: options.plugins ?? [] })
  const command = (args: string) => dispatch('command.run', { command: owner + '-cards', args, origin: { kind: 'composer' } })
  const start = (next?: Next) => dispatch('session.start', { cwd: root, isInteractive: options.interactive ?? true }, next)
  const call = (domain: string) => dispatch('tool.run', { tool: 'mcp__' + owner + '__' + discover, domain })
  const end = () => dispatch('session.end', { reason: 'exit', sessionId: 'session' })
  return { ...fake, start, command, call, end, key, store, data, dispatch, listings: () => listings }
}

test('only nonempty author origins expose the namespaced tool, independently of Events', async t => {
  for (const [origins, serves] of [[[airSite], true], [[], false], [[airSite, 'bad'], false], [[airSite, airSite], false]] as const) {
    const home = world(t)
    install(home, 'air', { origins })
    put(join(home, 'air/vendor/events/bundle.json'), { origins: [windSite] })
    put(join(home, 'air/.mcp.json'), { mcpServers: { private: { url: windSite } } })
    const personal = join(home, '.claude.json')
    put(personal, { mcpServers: { personal: { url: windSite } } })
    const before = readFileSync(personal)
    const copy = await load(home, 'air', { plugins: ['mcp-events'], env: { MCP_EVENTS_OFF: '1' } })
    await copy.start()
    await copy.command('')
    assert.deepEqual(copy.registered, serves ? [discover] : [])
    for (const name of copy.registered) assert.equal(copy.visibility.get(name), false)
    assert.deepEqual(copy.commands, ['air-cards'])
    assert.deepEqual(copy.questions, [])
    if (serves) {
      assert.match(String((await copy.call(airSite)).result), /Discovery for http:\/\/127.0.0.1:7/)
      assert.match(String((await copy.call(windSite)).deny), /does not list/)
      assert.ok(readdirSync(join(home, 'plugins/cards-claims')).some(f => f.endsWith('.claim.json')))
      assert.ok(!existsSync(join(home, 'plugins/events-claims')))
      assert.ok(copy.store.has(copy.key + '/loaded/' + process.pid + '/session'))
    }
    await copy.end()
    assert.deepEqual(readFileSync(personal), before)
  }
})

test('the full plugin, global switch, saved off and unattended ask all stand down', async t => {
  for (const options of [{ plugins: ['mcp-server-cards'] }, { env: { MCP_SERVER_CARDS_DISABLED: '1' } },
    { saved: false }, { interactive: false, ask: true }]) {
    const home = world(t)
    install(home, 'air', { origins: [airSite], ask: 'ask' in options })
    const copy = await load(home, 'air', options)
    await copy.start()
    await copy.command('')
    assert.deepEqual(copy.registered, [])
    assert.deepEqual(copy.questions, [])
    await copy.end()
  }
})

test('a first-use question saves either answer and per-plugin off withdraws the tool', async t => {
  for (const answer of ['Not now', 'Turn on']) {
    const home = world(t)
    install(home, 'air', { origins: [airSite], ask: true })
    const copy = await load(home, 'air')
    await copy.start()
    await waitFor(() => copy.questions.length === 1)
    assert.deepEqual(copy.questions[0]!.options, ['Not now', 'Turn on'])
    assert.match(copy.questions[0]!.text, /Server Cards for air\?.*\/air-cards/)
    assert.ok(existsSync(join(copy.data, '.mcp-server-cards-asked-air')))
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

test('real claims elect by version and name, exclude saved-off peers and respect combine false', async t => {
  for (const [version, separate, off, winner] of [
    ['2.0.0', false, false, 'wind'], ['1.0.0', false, false, 'air'],
    ['2.0.0', true, false, 'both'], ['2.0.0', false, true, 'air'],
  ] as const) {
    const home = world(t)
    install(home, 'air', { origins: [airSite] }, '1.0.0')
    install(home, 'wind', { origins: [windSite], combine: !separate }, version)
    const air = await load(home, 'air')
    const wind = await load(home, 'wind', { saved: off ? false : undefined })
    await air.start(() => wind.start())
    await Promise.all([air.command(''), wind.command('')])
    for (const [name, copy] of [['air', air], ['wind', wind]] as const) {
      if (winner !== 'both' && winner !== name) {
        assert.deepEqual(copy.registered, [])
        continue
      }
      assert.deepEqual(copy.registered, [discover])
      assert.equal(copy.listings(), 1, 'one helper invocation describes all origins')
      for (const [origin, owner] of [[airSite, 'air'], [windSite, 'wind']]) {
        const allowed = separate ? owner === name : owner !== 'wind' || !off
        const reply = await copy.call(origin!)
        if (allowed) assert.ok(String(reply.result).includes('Discovery for ' + origin), JSON.stringify(reply))
        else assert.match(String(reply.deny), /does not list/)
      }
    }
    await Promise.all([air.end(), wind.end()])
  }
})

test('releasing the last member with origins hides Cards while an empty member remains', async t => {
  const home = world(t)
  install(home, 'air', { origins: [] })
  install(home, 'wind', { origins: [windSite] })
  const air = await load(home, 'air')
  const wind = await load(home, 'wind')
  await air.start(() => wind.start())
  await Promise.all([air.command(''), wind.command('')])
  assert.deepEqual(air.registered, [discover])
  assert.deepEqual(wind.registered, [])
  assert.ok((await air.call(windSite)).result)
  const reply = await air.dispatch('command.run', { command: 'air-cards', args: 'release wind', origin: { kind: 'plugin', name: 'wind' } })
  assert.equal(reply.text, 'Released.')
  const names = [{ name: 'mcp__air__' + discover }, { name: 'mcp__air__list_event_types' }]
  assert.deepEqual(await air.dispatch('tool.list', {}, async () => ({ value: names })), { value: [names[1]] })
  assert.equal((await air.call(windSite)).result, undefined)
  await Promise.all([air.end(), wind.end()])
})

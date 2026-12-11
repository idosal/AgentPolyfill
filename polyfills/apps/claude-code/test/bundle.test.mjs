import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const adapter = dirname(dirname(fileURLToPath(import.meta.url)))
const { build } = createRequire(resolve(adapter, '../../events/claude-code/package.json'))('esbuild')
const manifest = JSON.parse(readFileSync(join(adapter, 'bundle-manifest.json')))
const tick = () => new Promise(resolve => setTimeout(resolve, 5))
async function until(check) {
  for (let i = 0; i < 300 && !check(); i++) await tick()
  assert.ok(check(), 'the expected hook operation completed')
}
function put(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
}
const toolName = owner => 'mcp__plugin_' + owner + '_charts__draw'
const uri = 'ui://charts/view'
const servers = { charts: { type: 'http', url: 'http://127.0.0.1:1/mcp' } }

async function session(t, specs, { full = false, off = false, binary = true, answer, interactive = true } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'apps-claims-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const rows = specs.map(({ name }) => ({ id: name + '@local', enabled: true, installPath: join(home, name), mcpServers: servers }))
  rows.push({ id: 'other@local', enabled: true, installPath: join(home, 'other'), mcpServers: servers })
  for (const row of rows) put(join(row.installPath, '.claude-plugin/plugin.json'), { name: row.id.split('@')[0], mcpServers: servers })
  const peers = []
  for (const { name, options, saved, version } of specs) {
    const root = join(home, name), folder = join(root, manifest.folder)
    for (const file of manifest.files.filter(f => f.from)) {
      const dest = join(folder, file.to)
      mkdirSync(dirname(dest), { recursive: true })
      cpSync(join(adapter, file.from), dest)
    }
    if (version) put(join(folder, 'dist/package.json'), { name: 'mcp-apps-claude-code', version, type: 'module' })
    if (options) put(join(folder, 'bundle.json'), options)
    const entry = join(folder, 'hooks/apps-bundled.tsx')
    const compiled = await build({ entryPoints: [entry], write: false, bundle: true, format: 'esm',
      define: { 'import.meta.dir': JSON.stringify(dirname(entry)) } })
    const mod = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64') + '#' + Math.random())
    const store = {}, savedKey = 'mcp-apps-cli/bundle/' + name
    const storeFile = join(home, 'plugins/store', name + '_local-' + createHash('sha256').update(name + '@local').digest('hex').slice(0, 12) + '.json')
    if (saved !== undefined) store[savedKey] = saved
    put(storeFile, store)
    const data = join(home, 'plugins/data', name + '-local')
    mkdirSync(data, { recursive: true })
    const env = { CLAUDE_PLUGIN_DATA: data, CLAUDE_CONFIG_DIR: home, CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session' }
    const spawns = [], sent = [], connects = [], notices = [], asks = [], registered = [], logs = [], hooks = new Map()
    let signal, nextMessage
    const messages = []
    function emit(message) { messages.push(message); nextMessage?.(); nextMessage = undefined }
    const host = {
      plugin: { name, root }, env: { get: async key => key === 'MCP_APPS_OFF' && off ? '1' : undefined },
      store: { get: async k => store[k], set: async (k, v) => { store[k] = v; put(storeFile, store) },
        delete: async k => { delete store[k]; put(storeFile, store) } },
      session: { id: async () => 'session', info: async () => ({ platform: 'macos' }), version: async () => ({ version: 'fixture' }) },
      mcp: { connect: async server => { connects.push(server); return { server, isConnected: true } } },
      command: { register: async () => {}, run: async () => ({}) },
      ui: { toast: text => notices.push(text), log: text => logs.push(text), invalidate() {},
        resolve: () => Object.fromEntries(['Box', 'Text', 'Raster', 'Image', 'Button', 'Client'].map(type => [type, props => ({ type, props })])),
        ask: async (q, opts) => { asks.push({ q, opts }); return typeof answer === 'function' ? answer(q, opts) : answer } },
      config: { list: async () => [] }, tool: { register: async spec => registered.push(spec), check: async () => ({ decision: 'ask' }) },
      clock: { sleep: () => new Promise(() => {}), after: (_, fn) => setTimeout(fn, 0) },
      fs: {
        list: async path => readdirSync(path, { withFileTypes: true }).map(d => ({ name: d.name, kind: d.isDirectory() ? 'dir' : 'file', size: statSync(join(path, d.name)).size })),
        exists: async path => path.includes('/helper/bin/') ? binary : existsSync(path),
        stat: async path => ({ kind: statSync(path).isDirectory() ? 'dir' : 'file', realPath: realpathSync(path) }),
        read: async path => readFileSync(path, 'utf8'),
      },
      process: {
        hookEnv: async () => ({ ...env, MCP_APPS_CLI_STORAGE_DIR: '/ambient' }),
        run: async (argv, opts) => {
          let stdout = '', exitCode = 0
          if (argv.includes('--version')) stdout = process.version
          else if (argv.includes('--json')) stdout = JSON.stringify(rows)
          else if (argv[0] === 'uname') stdout = 'Darwin arm64'
          else if (argv[0] === '/usr/sbin/lsof') stdout = 'ftxt\nn/opt/bin/claude'
          else if (argv[0] === '/bin/ps') stdout = 'claude'
          else if (argv.at(-1).endsWith('/dist/claims.js')) {
            stdout = await new Promise((resolve, reject) => {
              const child = execFile(process.execPath, [argv.at(-1)], { env: { ...process.env, ...env } },
                (error, out) => error ? reject(error) : resolve(out))
              child.stdin.end(opts.stdin)
            })
          }
          return { stdout, exitCode }
        },
        spawn: init => {
          spawns.push(init)
          emit({ type: 'ready', url: 'http://127.0.0.1:1', token: 'fixture' })
          return { [Symbol.asyncIterator]() { return this },
            async next() {
              if (!messages.length && !signal) await new Promise(resolve => { nextMessage = resolve })
              return signal ? { done: true } : { done: false, value: { stream: 'stdout', text: JSON.stringify(messages.shift()) + '\n' } }
            },
            async return() { signal = true; nextMessage?.(); return { done: true } },
          }
        },
      },
      http: { fetch: async (url, init) => {
        const route = new URL(url).pathname, body = JSON.parse(init.body)
        sent.push({ route, body })
        const result = route === '/discover' ? { ok: true, tools: { draw: { resourceUri: uri } }, definitions: { draw: {} } } : { ok: true }
        return { text: JSON.stringify(result) }
      } },
    }
    mod.register((event, matcher, handler) => {
      const list = hooks.get(event) ?? []
      list.push(typeof matcher === 'function' ? { matcher: {}, handler: matcher } : { matcher, handler })
      hooks.set(event, list)
      return { catch() {} }
    })
    function dispatch(event, input, last = e => e) {
      const handlers = (hooks.get(event) ?? []).filter(({ matcher }) => Object.entries(matcher).every(([k, v]) =>
        v instanceof RegExp ? v.test(input[k]) : input[k] === v))
      return handlers.reduceRight((next, { handler }) => e => handler(host, e,
        Object.assign(v => next(v), { event, origin: { plugin: 'engine' }, is: () => true })), last)(input)
    }
    const command = args => dispatch('command.run', { command: name + '-apps', args, origin: { kind: 'composer' } })
    peers.push({ name, folder, data, store, asks, connects, sent, spawns, notices, emit, registered, dispatch, command, logs })
    dispatch('engine.*', { plugins: full ? ['mcp-apps-cli'] : [] })
  }
  // All plugins publish their loaded markers before the kit starts the claims processes.
  await peers.reduceRight((next, p) => () => p.dispatch('session.start', { cwd: home, isInteractive: interactive, surface: 'terminal' }, next), () => ({}))()
  for (const p of peers) await p.command('')
  return peers
}

async function runTool(peer, tool, id) {
  const input = { tool, tool_use_id: id, x: 1 }, result = { result: { content: [{ type: 'text', text: 'fixture' }] } }
  const response = await peer.dispatch('tool.call', input, e => peer.dispatch('tool.run', e, e => { assert.strictEqual(e, input); return result }))
  return { response, result }
}
const opened = p => p.sent.filter(r => r.route === '/open').map(r => r.body.server)
test('all hooks pass unrelated calls and UI events through, and only open a verified publisher view', async t => {
  const [p] = await session(t, [{ name: 'owner' }])
  for (const tool of ['mcp__personal__draw', toolName('other'), 'mcp__owner__watch_event']) {
    const { result, response } = await runTool(p, tool, 'outside')
    assert.strictEqual(response, result)
    const chunks = [{ kind: 'tool', name: tool, id: 'outside', index: 0 }, { kind: 'input', index: 0, json: '{"private":1}' }]
    const stream = p.dispatch('turn.step', {}, async function* () { yield* chunks })
    assert.deepEqual(await Array.fromAsync(stream), chunks)
    const search = { result: { matches: [tool] } }
    assert.strictEqual(await p.dispatch('tool.run', { tool: 'ToolSearch' }, () => search), search)
  }
  for (const [event, input] of [['ui.message', { element: 'app-outside', data: { id: 'outside' } }],
    ['ui.render', { component: 'ToolUse', props: { tool_use_id: 'outside' } }],
    ['prompt.submit', { text: 'hello' }], ['turn.complete', {}]]) {
    assert.strictEqual(await p.dispatch(event, input), input)
  }
  assert.deepEqual([p.spawns, p.connects, p.sent, p.asks, p.registered], [[], [], [], [], []])
  const { response } = await runTool(p, toolName('owner'), 'mine')
  await until(() => opened(p).length)
  assert.ok(response.context?.length)
  assert.deepEqual(opened(p), ['plugin:owner:charts'])
  assert.equal(p.sent.find(r => r.route === '/open').body.structuredFromText, false)
  assert.deepEqual(p.spawns[0].argv.map(s => resolve(s)), [join(p.folder, 'helper/bin/darwin-arm64/mcp-apps-cli-helper')])
  assert.equal(p.spawns[0].env.MCP_APPS_CLI_STORAGE_DIR, join(p.data, 'mcp-apps-cli/owner/views'))
  assert.ok(Object.keys(p.store).every(k => k.startsWith('mcp-apps-cli/bundle/owner/')))
  assert.ok(p.store['mcp-apps-cli/bundle/owner/sessions/session/views'].views.some(v => v.id === 'mine'))
  const body = p.sent.find(r => r.route === '/open').body
  p.emit({ type: 'frame', viewId: body.viewId, gen: body.gen, v: 1, frame: { cols: 1, rows: 1, cells: 'AAAA' } })
  await tick()
  const tree = await p.dispatch('ui.render', { component: 'ToolUse', props: { tool_use_id: 'mine' }, surface: 'terminal', requestId: 'row' })
  assert.match(JSON.stringify(tree), /"type":"Raster"/)
  assert.match(JSON.stringify(tree), /apps-owner-app-mine/)
})

for (const [label, spec, opts] of [['full plugin', {}, { full: true }], ['global off', {}, { off: true }],
  ['saved off', { saved: false }, {}], ['unattended opt-in', { options: { ask: true } }, { interactive: false }]]) {
  test(label + ' leaves the copy idle', async t => {
    const [p] = await session(t, [{ name: 'owner', ...spec }], opts)
    const { response, result } = await runTool(p, toolName('owner'), 'mine')
    assert.strictEqual(response, result)
    assert.deepEqual([p.spawns, p.connects, p.sent, p.asks], [[], [], [], []])
  })
}
for (const answer of ['Turn on', 'Not now']) test('opt-in answered ' + answer, async t => {
  const [p] = await session(t, [{ name: 'owner', options: { ask: true } }], { answer })
  await until(() => p.notices.length)
  assert.deepEqual(p.asks.map(q => q.opts.options), [['Not now', 'Turn on']])
  assert.equal(p.store['mcp-apps-cli/bundle/owner'], answer === 'Turn on')
  await runTool(p, toolName('owner'), 'mine')
  assert.equal(p.spawns.length, answer === 'Turn on' ? 1 : 0)
})

for (const [label, second, leader] of [['version', { version: '9.0.0' }, 'zulu'], ['name', {}, 'alpha'],
  ['separate', { options: { combine: false } }, undefined]]) test('two publishers choose their renderer by ' + label, async t => {
  const peers = await session(t, [{ name: 'alpha' }, { name: 'zulu', ...second }])
  for (const p of peers) {
    for (const owner of ['alpha', 'zulu']) await runTool(p, toolName(owner), owner + '-call')
    const expected = leader ? (p.name === leader ? ['alpha', 'zulu'] : []) : [p.name]
    if (expected.length) await until(() => opened(p).length === expected.length)
    assert.deepEqual(opened(p), expected.map(n => 'plugin:' + n + ':charts'), JSON.stringify(p.logs))
    assert.equal(p.spawns.length, expected.length ? 1 : 0)
    if (expected.length) assert.equal(resolve(p.spawns[0].argv[0]), join(p.folder, 'helper/bin/darwin-arm64/mcp-apps-cli-helper'))
  }
})

test('an unsupported platform reports one reason and opens nothing', async t => {
  const [p] = await session(t, [{ name: 'owner' }], { binary: false })
  for (const id of ['one', 'two']) await runTool(p, toolName('owner'), id)
  assert.deepEqual(p.notices, ["MCP App views can't open: this plugin has no helper for this machine (darwin-arm64)"])
  assert.deepEqual([p.spawns, p.sent], [[], []])
})

test('a named session grant stays with its publisher and switching off the renderer owner leaves the peer served', async t => {
  const [leader] = await session(t, [{ name: 'alpha' }, { name: 'zulu' }], {
    answer: (_, opts) => opts.options[1],
  })
  for (const owner of ['alpha', 'zulu']) await runTool(leader, toolName(owner), owner)
  await until(() => opened(leader).length === 2)
  let id = 0
  for (const owner of ['alpha', 'alpha', 'zulu']) {
    const view = leader.sent.find(r => r.route === '/open' && r.body.viewId === owner).body
    leader.emit({ type: 'request', id: ++id, gen: view.gen, viewId: owner, method: 'ui/open-link', params: { url: 'https://example.org/' } })
    await until(() => leader.sent.some(r => r.route === '/reply' && r.body.id === id))
  }
  assert.deepEqual(leader.asks.map(q => q.opts.options[1]), [
    'Open plugin:alpha:charts links this session', 'Open plugin:zulu:charts links this session',
  ])
  await leader.command('off')
  await until(() => leader.store['mcp-apps-cli/bundle/alpha'] === false)
  assert.ok(leader.sent.some(r => r.route === '/revoke' && r.body.server === 'plugin:alpha:charts'))
  assert.ok(leader.sent.some(r => r.route === '/close' && r.body.viewId === 'alpha'))
  assert.equal(leader.store['mcp-apps-cli/bundle/alpha/sessions/session/views'], undefined)
  const { result, response } = await runTool(leader, toolName('alpha'), 'off')
  assert.strictEqual(response, result)
  await runTool(leader, toolName('zulu'), 'still-on')
  await until(() => opened(leader).length === 3)
  assert.equal(leader.spawns.length, 1)
  await leader.dispatch('session.end', { reason: 'exit', sessionId: 'session' })
  assert.equal(leader.store['mcp-apps-cli/bundle/zulu/sessions/session/views'], undefined)
})

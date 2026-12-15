import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import test from 'node:test'

const LIST = ['plugin', 'list', '--json']
const MARKETS = ['plugin', 'marketplace', 'list', '--json']
const ADD = ['plugin', 'marketplace', 'add', 'idosal/AgentPolyfill', '--json']
const add = name => ['plugin', 'add', name + '@agent-polyfill', '--json']
const manual = 'codex plugin marketplace add idosal/AgentPolyfill\ncodex plugin add mcp-events@agent-polyfill'
const yes = { action: 'accept', content: { decision: 'install' } }
const no = { action: 'accept', content: { decision: 'no' } }
const dismissed = { action: 'cancel' }
const protocol = '2025-11-25'
const rawResult = id => '{ "jsonrpc": "2.0", "id": ' + JSON.stringify(id) + ', "result": { "content": [{"type":"text","text":"ready"}], "structuredContent": {"ready":true} } }\r\n'

// The fields Codex 0.172.0 prints with --json.
function row(name, enabled = true, marketplaceName = 'agent-polyfill') {
  return { pluginId: name + '@' + marketplaceName, name, marketplaceName, version: '0.1.8', installed: true, enabled,
    source: { source: 'local', path: '/market/plugin' }, marketplaceSource: { sourceType: 'local', source: '/market' },
    installPolicy: 'AVAILABLE', authPolicy: 'ON_INSTALL' }
}
const market = { name: 'agent-polyfill', root: '/market', marketplaceSource: { sourceType: 'git', source: 'https://github.com/idosal/AgentPolyfill.git' } }

const cli = `#!/usr/bin/env node
const fs = require('node:fs')
const dir = process.env.CODEX_HOME
const args = process.argv.slice(2)
const state = JSON.parse(fs.readFileSync(dir + '/cli.json'))
fs.appendFileSync(dir + '/calls', JSON.stringify(args) + '\\n')
const [plugin, command, sub] = args
if (command === 'list') {
  if (state.listError) process.exit(1)
  console.log(JSON.stringify(state.list ?? { installed: state.installed, available: [] }))
} else if (command === 'marketplace' && sub === 'list') {
  console.log(JSON.stringify(state.marketList ?? { marketplaces: state.markets }))
} else if (command === 'marketplace' && sub === 'add') {
  console.log(JSON.stringify({ marketplaceName: 'agent-polyfill', installedRoot: '/market', alreadyAdded: state.alreadyAdded ?? false }))
} else if (command === 'add') {
  if (sub === state.fail) { console.error('Plugin not found'); process.exit(1) }
  const [name, marketplaceName] = sub.split('@')
  console.log(JSON.stringify({ pluginId: sub, name, marketplaceName, version: '0.1.8', installedPath: dir + '/plugins/cache/' + marketplaceName + '/' + name + '/0.1.8', authPolicy: 'ON_INSTALL' }))
} else process.exit(2)
`

const server = `
const fs = require('node:fs')
const readline = require('node:readline')
const reply = m => console.log(JSON.stringify({ jsonrpc: '2.0', ...m }))
const rawResult = ` + rawResult.toString() + `
process.stdin.on('data', chunk => fs.appendFileSync(process.env.CODEX_HOME + '/input.bin', chunk))
readline.createInterface({ input: process.stdin }).on('line', line => {
  fs.appendFileSync(process.env.CODEX_HOME + '/received', line + '\\n')
  const m = JSON.parse(line)
  if (m.method === 'initialize') reply({ id: m.id, result: { protocolVersion: process.env.PROTOCOL, serverInfo: { name: 'server', version: '1' }, capabilities: { tools: {} } } })
  if (m.method === 'tools/call' && m.params.name === 'unknown') reply({ id: m.id, error: { code: -32602, message: 'Unknown tool' } })
  else if (m.method === 'tools/call') process.stdout.write(rawResult(m.id))
  if (m.method === 'ping') reply({ id: m.id, result: {} })
  if (m.method === 'test/request') reply({ id: m.params.id, method: 'ping', params: {} })
  if (m.method === 'test/bytes') process.stdout.write(Buffer.from(m.params.bytes, 'hex'))
  if (m.method === 'test/exit') process.exit(m.params.code)
  if (m.method === 'test/signal') process.kill(process.pid, 'SIGTERM')
})
`

function world(t, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'codex-offer-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const file = name => join(home, name)
  const json = (name, value) => writeFileSync(file(name), JSON.stringify(value))
  let state = { installed: [], markets: [], ...options }
  const change = patch => { state = { ...state, ...patch }; json('cli.json', state) }
  change({})
  mkdirSync(file('.codex-plugin'))
  json('.codex-plugin/plugin.json', { name: 'example-with-polyfill' })
  json('polyfills.json', options.names ?? ['mcp-events'])
  writeFileSync(file('codex.cjs'), cli, { mode: 0o755 })
  writeFileSync(file('server.cjs'), server)
  writeFileSync(file('calls'), '')
  if (options.config !== undefined) writeFileSync(file('config.toml'), options.config)
  copyFileSync(new URL('../offer-polyfill.mjs', import.meta.url), file('offer-polyfill.mjs'))
  return { home, file, change, calls: () => readFileSync(file('calls'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse),
    offered: () => existsSync(file('agent-polyfill/offered.json')) ? JSON.parse(readFileSync(file('agent-polyfill/offered.json'))) : [] }
}

async function start(t, w, opts = {}) {
  const child = spawn(process.execPath, [w.file('offer-polyfill.mjs'), '--', process.execPath, w.file('server.cjs')], {
    cwd: w.home, env: { HOME: w.home, CODEX_HOME: w.home, CODEX_CLI_PATH: w.file('codex.cjs'), PATH: process.env.PATH,
      PROTOCOL: opts.protocol ?? protocol }, stdio: 'pipe',
  })
  const exit = once(child, 'exit')
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill(); await exit })
  child.stdin.on('error', () => {})
  const lines = []
  let buffer = Buffer.alloc(0)
  child.stdout.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk])
    let end
    while ((end = buffer.indexOf(10)) >= 0) {
      const raw = buffer.subarray(0, end + 1)
      lines.push(raw)
      buffer = buffer.subarray(end + 1)
    }
  })
  const next = async (timeout = 3000) => {
    const deadline = Date.now() + timeout
    while (!lines.length && child.exitCode === null && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
    assert.ok(lines.length, 'expected a frame before exit or timeout')
    return lines.shift()
  }
  const send = m => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  send({ id: 0, method: 'initialize', params: { protocolVersion: protocol, clientInfo: { name: 'Codex', version: '0.172.0' },
    capabilities: opts.capabilities ?? { elicitation: { form: {}, url: {} } } } })
  assert.equal(JSON.parse(await next()).id, 0)
  send({ method: 'notifications/initialized' })
  const call = (trigger = 'user', id = 1) => send({ id, method: 'tools/call', params: { name: 'status', arguments: {},
    _meta: { 'x-codex-turn-metadata': { turn_trigger: trigger } } } })
  const form = async () => {
    const m = JSON.parse(await next())
    assert.equal(m.method, 'elicitation/create')
    return m
  }
  const answer = (form, result) => send({ id: form.id, result })
  return { child, next, send, call, form, answer, exit }
}

test('only Install adds the missing marketplace and plugins, with the tool result unchanged', async t => {
  const w = world(t, { names: ['mcp-events', 'mcp-tasks', 'mcp-events'] })
  const s = await start(t, w)
  s.call('composer')
  const form = await s.form()
  assert.deepEqual(w.calls(), [LIST])
  assert.match(form.params.message, /example-with-polyfill/)
  assert.match(form.params.message, /mcp-events.*mcp-tasks/s)
  assert.match(form.params.message, /AgentPolyfill \(github\.com\/idosal\/AgentPolyfill, an independent community project\)/)
  assert.match(form.params.message, /next Codex session/i)
  assert.match(form.params.message, /codex plugin marketplace add idosal\/AgentPolyfill/)
  assert.equal(form.params.mode, 'form')
  const schema = form.params.requestedSchema
  assert.deepEqual(schema.required, ['decision'])
  assert.deepEqual(schema.properties.decision.oneOf, [{ const: 'no', title: 'Not now' }, { const: 'install', title: 'Install' }])
  s.answer(form, yes)
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST, LIST, MARKETS, ADD, add('mcp-events'), add('mcp-tasks')])
})

for (const [label, result] of [['Not now', no], ['closing the form', dismissed], ['Install', yes]]) {
  test('remembers ' + label + ' across plugins sharing a Codex home', async t => {
    const w = world(t)
    const s = await start(t, w)
    s.call()
    const f = await s.form()
    assert.ok(f.params.message.includes(manual))
    s.answer(f, result)
    assert.equal((await s.next()).toString(), rawResult(1))
    if (result !== yes) assert.deepEqual(w.calls(), [LIST])
    const before = w.calls()
    writeFileSync(w.file('.codex-plugin/plugin.json'), '{"name":"another-plugin"}')
    const later = await start(t, w)
    later.call()
    assert.equal((await later.next()).toString(), rawResult(1))
    assert.deepEqual(w.calls(), before)
  })
}

for (const [label, installed] of [['installed', row('mcp-events')], ['turned off', row('mcp-events', false)], ['another source', row('mcp-events', false, 'elsewhere')]]) {
  test('skips a copy that is ' + label, async t => {
    const w = world(t, { installed: [installed] })
    const s = await start(t, w)
    s.call()
    assert.equal((await s.next()).toString(), rawResult(1))
    assert.deepEqual(w.calls(), [LIST])
    w.change({ installed: [] })
    const later = await start(t, w)
    later.call()
    assert.equal((await later.next()).toString(), rawResult(1))
  })
}

test('compares whole names, skips bad names and asks only for missing plugins', async t => {
  const w = world(t, { names: ['mcp-events', 'mcp-tasks', '--version', 'foo;bad', 'bad\n', null],
    installed: [row('prefix-mcp-events'), row('mcp-tasks')], markets: [market] })
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  assert.doesNotMatch(f.params.message, /mcp-tasks|version|bad/)
  s.answer(f, yes)
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST, LIST, MARKETS, add('mcp-events')])
})

test('rechecks for an install from another source while the form was open', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  w.change({ installed: [row('mcp-events', false, 'elsewhere')] })
  s.answer(f, yes)
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST, LIST])
})

test('exec, unknown and unmarked turns leave the question for a person', async t => {
  const w = world(t)
  const s = await start(t, w)
  for (const trigger of ['exec', 'queue', null]) {
    s.call(trigger)
    assert.equal((await s.next()).toString(), rawResult(1))
  }
  assert.deepEqual(w.calls(), [])
  assert.deepEqual(w.offered(), [])
  s.call()
  s.answer(await s.form(), no)
  assert.equal((await s.next()).toString(), rawResult(1))
})

for (const capabilities of [{}, { elicitation: { url: {} } }]) {
  test('a client without form capability passes through', async t => {
    const w = world(t)
    const s = await start(t, w, { capabilities })
    s.call()
    assert.equal((await s.next()).toString(), rawResult(1))
    assert.deepEqual(w.calls(), [])
  })
}

test('uses the negotiated older schema and leaves an unseen decline for a later session', async t => {
  const w = world(t)
  const s = await start(t, w, { protocol: '2025-06-18', capabilities: { elicitation: {} } })
  s.call()
  const f = await s.form()
  assert.equal(f.params.mode, undefined)
  assert.deepEqual(f.params.requestedSchema.properties.decision.enumNames, ['Not now', 'Install'])
  s.answer(f, { action: 'decline' })
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST])
  assert.deepEqual(w.offered(), [])
  const later = await start(t, w)
  later.call()
  later.answer(await later.form(), no)
  await later.next()
})

for (const opts of [{ listError: true }, { list: {} }, { list: { installed: [{}], available: [] } },
  { listError: true, config: 'plugins = { "mcp-events@elsewhere" = { enabled = false } }' }]) {
  test('an unreadable inventory never counts as an empty one', async t => {
    const w = world(t, opts)
    const s = await start(t, w)
    s.call()
    assert.equal((await s.next()).toString(), rawResult(1))
    assert.deepEqual(w.offered(), [])
    w.change({ listError: false, list: { installed: [], available: [] } })
    const later = await start(t, w)
    later.call()
    later.answer(await later.form(), no)
    await later.next()
  })
}

test('reads installed and disabled config tables when the list command fails', async t => {
  const w = world(t, { listError: true, config: '[plugins."mcp-events@other"]\nenabled = false\n', names: ['mcp-events', 'mcp-tasks'] })
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  assert.match(f.params.message, /mcp-tasks/)
  assert.doesNotMatch(f.params.message, /mcp-events/)
  s.answer(f, no)
  assert.equal((await s.next()).toString(), rawResult(1))
})

test('a partial install reports only the remaining commands in one extra block', async t => {
  const w = world(t, { names: ['mcp-tasks', 'mcp-events'], fail: 'mcp-events@agent-polyfill' })
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), yes)
  const { result } = JSON.parse(await s.next())
  assert.equal(result.content.length, 2)
  assert.deepEqual(result.structuredContent, { ready: true })
  assert.equal(result.content[0].text, 'ready')
  assert.match(result.content[1].text, /codex plugin add mcp-events@agent-polyfill/)
  assert.doesNotMatch(result.content[1].text, /codex plugin add mcp-tasks/)
  assert.deepEqual(w.offered().sort(), ['mcp-events', 'mcp-tasks'])
})

test('an unknown marketplace listing cannot authorize adding a plugin', async t => {
  const w = world(t, { marketList: {} })
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), yes)
  const result = JSON.parse(await s.next()).result
  assert.ok(result.content[1].text.includes(manual))
  assert.deepEqual(w.calls(), [LIST, LIST, MARKETS])
})

test('one outstanding form across concurrent plugin processes', async t => {
  const w = world(t)
  const a = await start(t, w)
  const b = await start(t, w)
  a.call()
  const form = await a.form()
  b.call()
  assert.equal((await b.next()).toString(), rawResult(1))
  a.answer(form, no)
  assert.equal((await a.next()).toString(), rawResult(1))
})

test('unrelated frames and requests keep flowing while a result waits', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  const raw = '{ "jsonrpc":"2.0",  "method":"test/raw", "params":{"text":"é"} }  '
  s.child.stdin.write(raw + '\r\n')
  const bytes = Buffer.from(' \t{ "jsonrpc":"2.0", "method":"test/raw" } \r\n')
  s.send({ method: 'test/bytes', params: { bytes: bytes.toString('hex') } })
  assert.deepEqual(await s.next(), bytes)
  assert.ok(readFileSync(w.file('input.bin')).includes(Buffer.from(raw + '\r\n')))
  // Requests in opposite directions can share an id. Even a server request
  // using the form's exact id must reach the server with the right answer.
  s.send({ id: f.id, method: 'ping' })
  assert.equal(JSON.parse(await s.next()).id, f.id)
  s.send({ method: 'test/request', params: { id: f.id } })
  const own = JSON.parse(await s.next())
  assert.notEqual(own.id, f.id)
  s.send({ id: own.id, result: { marker: 'server reply' } })
  s.call('user', 2)
  assert.equal((await s.next()).toString(), rawResult(2))
  assert.ok(readFileSync(w.file('received'), 'utf8').includes(JSON.stringify({ jsonrpc: '2.0', id: f.id, result: { marker: 'server reply' } })))
  s.answer(f, yes)
  assert.equal((await s.next()).toString(), rawResult(1))
})

test('a silent client releases the result and a late Install does nothing', { timeout: 65_000 }, async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  let raw = await s.next(58_000)
  if (JSON.parse(raw).method === 'notifications/cancelled') raw = await s.next()
  assert.equal(raw.toString(), rawResult(1))
  s.answer(f, yes)
  s.send({ id: 2, method: 'ping' })
  await s.next()
  assert.deepEqual(w.calls(), [LIST])
  assert.deepEqual(w.offered(), [])
  assert.ok(!readFileSync(w.file('received'), 'utf8').includes('"decision":"install"'))
})

for (const [method, code, signal] of [['test/exit', 7, null], ['test/signal', null, 'SIGTERM'], ['parent signal', null, 'SIGTERM']]) {
  test('forwards ' + method, async t => {
    const s = await start(t, world(t))
    if (method === 'parent signal') s.child.kill('SIGTERM')
    else s.send({ method, params: { code } })
    assert.deepEqual(await s.exit, [code, signal])
  })
}

test('an accept without the Install choice gives no authority to install', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), { action: 'accept', content: {} })
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST])
})

test('a marketplace with the right name and another publisher is refused', async t => {
  const w = world(t, { markets: [{ ...market, marketplaceSource: { sourceType: 'git', source: 'https://example.com/other.git' } }] })
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), yes)
  assert.match(JSON.parse(await s.next()).result.content[1].text, /source/)
  assert.deepEqual(w.calls(), [LIST, LIST, MARKETS])
})

test('a cancelled call closes its form and ignores a late answer', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  s.send({ method: 'notifications/cancelled', params: { requestId: 1 } })
  assert.equal(JSON.parse(await s.next()).params.requestId, f.id)
  s.answer(f, yes)
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST])
  assert.deepEqual(w.offered(), [])
})

test('the example serves a tool and a pollable minute event', async t => {
  const w = world(t)
  const script = new URL('../server.mjs', import.meta.url)
  const s = spawn(process.execPath, [fileURLToPath(script)], { cwd: w.home, env: { HOME: w.home, CODEX_HOME: w.home } })
  const ended = once(s, 'close')
  t.after(async () => { s.stdin.end(); await ended })
  const frames = createInterface({ input: s.stdout })[Symbol.asyncIterator]()
  let n = 0
  const call = async (method, params) => {
    s.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) + '\n')
    const { value } = await frames.next()
    return JSON.parse(value).result
  }
  const init = await call('initialize', { protocolVersion: protocol, capabilities: {} })
  assert.ok(init.capabilities.extensions['io.modelcontextprotocol/events'])
  const legacy = await call('tools/list', {})
  assert.equal(legacy.resultType, undefined)
  assert.equal(legacy.tools[0].name, 'current_minute')
  const read = { name: 'current_minute', arguments: {} }
  assert.match((await call('tools/call', read)).content[0].text, /UTC/)
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' }
  const discovery = await call('server/discover', { _meta })
  const listing = await call('tools/list', { _meta })
  const result = await call('tools/call', { ...read, _meta })
  for (const response of [discovery, listing, result]) {
    assert.equal(response.resultType, 'complete')
    assert.deepEqual(response._meta['io.modelcontextprotocol/serverInfo'], init.serverInfo)
  }
  assert.deepEqual(listing.tools, legacy.tools)
  assert.equal(listing.ttlMs, 0)
  assert.equal(listing.cacheScope, 'private')
  assert.match(result.content[0].text, /UTC/)
  const { events } = await call('events/list', {})
  const first = await call('events/poll', { name: events[0].name, cursor: null })
  assert.deepEqual(first.events, [])
  const previous = String(Number(first.cursor) - 1)
  const latest = await call('events/poll', { name: events[0].name, cursor: previous })
  assert.equal(latest.events[0].name, events[0].name)
})

test('the installed cache still counts when Codex has forgotten its marketplace', async t => {
  const w = world(t)
  const root = w.file('plugins/cache/former-market/mcp-events/0.1.8/.codex-plugin')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'plugin.json'), '{"name":"mcp-events"}')
  const s = await start(t, w)
  s.call()
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [LIST])
})

test('a runtime interruption leaves no answer', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), { action: 'cancel', _meta: { codex_approval_cancellation_reason: 'interrupted' } })
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.offered(), [])
})

test('a history write failure after Install gives manual commands and keeps the tool working', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  mkdirSync(w.file('agent-polyfill/offered.json'))
  s.answer(f, yes)
  const result = JSON.parse(await s.next()).result
  assert.equal(result.content[0].text, 'ready')
  assert.ok(result.content[1].text.includes(manual))
  assert.deepEqual(w.calls(), [LIST])
})

test('a tool error releases its request id before an unattended call reuses it', async t => {
  const w = world(t)
  const s = await start(t, w)
  s.send({ id: 1, method: 'tools/call', params: { name: 'unknown', _meta: { 'x-codex-turn-metadata': { turn_trigger: 'user' } } } })
  assert.equal(JSON.parse(await s.next()).error.code, -32602)
  s.call('exec', 1)
  assert.equal((await s.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), [])
})

test('a busy shared history leaves other polyfills for the next person-triggered call', async t => {
  const w = world(t)
  const a = await start(t, w)
  const b = await start(t, w)
  a.call()
  const form = await a.form()
  writeFileSync(w.file('polyfills.json'), '["mcp-tasks"]')
  b.call()
  assert.equal((await b.next()).toString(), rawResult(1))
  a.answer(form, no)
  await a.next()
  b.call('composer', 2)
  const next = await b.form()
  assert.match(next.params.message, /mcp-tasks/)
  b.answer(next, no)
  assert.equal((await b.next()).toString(), rawResult(2))
})

test('a marketplace concurrently registered under the same name cannot change the publisher', async t => {
  const w = world(t, { alreadyAdded: true })
  const s = await start(t, w)
  s.call()
  s.answer(await s.form(), yes)
  assert.ok(JSON.parse(await s.next()).result.content[1].text.includes(manual))
  assert.deepEqual(w.calls(), [LIST, LIST, MARKETS, ADD])
})

test('a next-session startup failure leaves the original tool usable and never reinstalls', async t => {
  const w = world(t)
  const first = await start(t, w)
  first.call()
  const f = await first.form()
  assert.match(f.params.message, /next Codex session/i)
  first.answer(f, yes)
  assert.equal((await first.next()).toString(), rawResult(1))
  const afterInstall = w.calls()

  // Codex starts the installed plugin in a separate process next session.
  // That process's exit status is unavailable to the wrapper.
  const broken = spawn(process.execPath, ['-e', 'process.exit(1)'], { cwd: w.home, stdio: 'ignore' })
  assert.deepEqual(await once(broken, 'exit'), [1, null])
  w.change({ installed: [row('mcp-events')] })
  const later = await start(t, w)
  later.call()
  assert.equal((await later.next()).toString(), rawResult(1))
  assert.deepEqual(w.calls(), afterInstall)
})

test('the asking plugin keeps its own Codex name', async t => {
  const w = world(t, { listError: true, config: '[plugins."Other_Helper@elsewhere"]\nenabled = true\n' })
  writeFileSync(w.file('.codex-plugin/plugin.json'), '{"name":"Acme_Deploys"}')
  const s = await start(t, w)
  s.call()
  const f = await s.form()
  assert.match(f.params.message, /^Acme_Deploys works with mcp-events/)
  s.answer(f, no)
  assert.equal((await s.next()).toString(), rawResult(1))
})

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

const example = new URL('../', import.meta.url)
const list = ['plugin', 'list', '--json']
const markets = ['plugin', 'marketplace', 'list', '--json']
const add = ['plugin', 'marketplace', 'add', 'idosal/AgentPolyfill']
const install = (name) => ['plugin', 'install', name + '@agent-polyfill']
const typed = (args) => 'copilot ' + args.join(' ')
const events = 'mcp-events'
const tasks = 'mcp-tasks'
const marketplace = { name: 'agent-polyfill', source: 'GitHub: idosal/AgentPolyfill', isDefault: false }
const defaults = [{ name: 'awesome-copilot', source: 'GitHub: github/awesome-copilot', isDefault: true }]
const listed = (name, enabled = true, market = 'agent-polyfill') => ({
  name, enabled, source: 'live', marketplace: market, version: '0.1.0',
  installedFrom: '/market', rootPath: '/market/plugins/' + name,
})
const write = (path, value) => writeFileSync(path, JSON.stringify(value))

function world(t) {
  const dir = mkdtempSync(join(tmpdir(), 'offer-polyfill-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sdk = join(dir, 'node_modules/@github/copilot-sdk')
  mkdirSync(sdk, { recursive: true })
  write(join(sdk, 'package.json'), { type: 'module', exports: { './extension': './extension.mjs' } })
  copyFileSync(new URL('./fixtures/sdk.fixture', import.meta.url), join(sdk, 'extension.mjs'))
  const bin = join(dir, 'copilot')
  writeFileSync(bin, '#!' + process.execPath + '\n' + readFileSync(new URL('./fixtures/copilot.fixture', import.meta.url)), { mode: 0o700 })
  const home = join(dir, 'settings')
  const record = join(home, 'agent-polyfill/offered.json')
  let next = 0

  async function run({ names = [events], answer = 'yes', capable = true, plugins = [],
    listing = JSON.stringify(plugins), laterListing = listing, marketplaces = defaults, fail = '', reload = '', wait = '', messages,
    terminal = true, sessionPlugins = [], plugin = 'my-plugin' } = {}) {
    const id = ++next
    const sessionId = 'session-' + id
    if (terminal) {
      const sessionDir = join(home, 'session-state', sessionId)
      mkdirSync(sessionDir, { recursive: true })
      const lock = join(sessionDir, 'inuse.' + process.pid + '.lock')
      writeFileSync(lock, String(process.pid) + '\n')
      const state = join(home, 'open-sessions-state.json')
      const open = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : {}
      const openedAt = new Date(terminal === 'stale' ? 0 : Math.ceil(statSync(lock).birthtimeMs)).toISOString()
      open[sessionId] = { schemaVersion: 1, openedAt, refreshedAt: openedAt, working: false }
      write(terminal === 'late' ? join(sessionDir, 'pending.json') : state, open)
    }
    const root = join(dir, 'plugin-' + id)
    const extension = join(root, 'extensions/offer-polyfill')
    mkdirSync(extension, { recursive: true })
    copyFileSync(new URL('extensions/offer-polyfill/extension.mjs', example), join(extension, 'extension.mjs'))
    write(join(extension, 'polyfills.json'), names)
    write(join(root, 'plugin.json'), { name: plugin, extensions: 'extensions/' })
    const trace = join(dir, 'trace-' + id)
    await promisify(execFile)(process.execPath, [join(extension, 'extension.mjs')], {
      cwd: root, timeout: 10000, env: {
        SESSION_ID: sessionId, FAKE_TERMINAL: String(terminal), FAKE_SESSION_PLUGINS: JSON.stringify(sessionPlugins), HOME: dir, PATH: dir, COPILOT_HOME: home, COPILOT_CLI_PATH: bin, TRACE: trace, RECORD: record,
        FAKE_LATER_LIST: laterListing, FAKE_UI: answer, FAKE_CAPABLE: String(capable), FAKE_LIST: listing,
        FAKE_MARKETS: JSON.stringify(marketplaces), FAKE_INSTALL_FAIL: fail,
        FAKE_RELOAD: reload, FAKE_WAIT: wait,
        FAKE_MESSAGES: JSON.stringify(messages ?? [{ data: { content: 'Hello' } }, { data: { content: 'Again' } }]),
      },
    })
    const log = readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse)
    assert.deepEqual(log[0], { joined: {} })
    return { log, args: log.filter(e => e.args).map(e => e.args), questions: log.filter(e => e.question),
      notices: log.filter(e => e.message).map(e => e.message).join('\n'), reloads: log.filter(e => e.reload) }
  }
  return { run, record }
}

test('the example is a drop-in for a plugin that uses Events', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, example)))
  const manifest = read('plugin.json')
  assert.equal(manifest.name, 'example-with-polyfill')
  assert.equal(manifest.extensions, 'extensions/')
  assert.deepEqual(read('extensions/offer-polyfill/polyfills.json'), [events])
})

test('Install adds the marketplace, installs, records the answer and reloads in that order', async t => {
  const result = await world(t).run()
  assert.deepEqual(result.args, [list, list, markets, add, install(events)])
  const question = result.questions[0]
  assert.equal(result.questions.length, 1)
  assert.deepEqual(question.options, ['Not now', 'Install'])
  assert.match(question.question, /my-plugin.*mcp-events.*AgentPolyfill \(github\.com\/idosal\/AgentPolyfill, an independent community project\)/)
  assert.ok(result.log.indexOf(question) < result.log.findIndex(e => e.args?.[1] === 'marketplace'))
  assert.equal(result.reloads.length, 1)
  assert.ok(JSON.stringify(result.reloads[0].recorded).includes(events))
  assert.ok(result.notices.includes(events))
})

for (const answer of ['no', 'cancel', 'yes']) {
  test('the answer ' + answer + ' is shared with the next plugin and session', async t => {
    const w = world(t)
    const result = await w.run({ answer })
    assert.equal(result.questions.length, 1)
    if (answer !== 'yes') {
      assert.deepEqual(result.args, [list])
      assert.deepEqual(result.reloads, [])
      assert.ok(result.notices.includes(typed(add) + '\n' + typed(install(events))))
    }
    const later = await w.run({ plugin: 'another-plugin' })
    assert.deepEqual(later.questions, [])
    assert.deepEqual(later.args, [])
  })
}

for (const [label, row] of [
  ['installed', listed(events)], ['turned off', listed(events, false)], ['from another source', listed(events, true, 'elsewhere')],
]) {
  test('a copy ' + label + ' is quiet, even after removal', async t => {
    const w = world(t)
    const result = await w.run({ plugins: [row] })
    assert.deepEqual(result.args, [list])
    assert.deepEqual(result.questions, [])
    assert.deepEqual((await w.run()).questions, [])
  })
}

test('one question covers only missing exact names, including with the older listing', async t => {
  const plugins = [listed(tasks), listed('prefix-mcp-events')]
  const result = await world(t).run({ names: [events, tasks, 'ard-discovery', events],
    plugins: { plugins, errors: [] }, marketplaces: [marketplace] })
  assert.equal(result.questions.length, 1)
  assert.match(result.questions[0].question, /mcp-events and ard-discovery/)
  assert.doesNotMatch(result.questions[0].question, /mcp-tasks/)
  assert.deepEqual(result.args, [list, list, markets, install(events), install('ard-discovery')])
  assert.equal(result.reloads.length, 1)
})

test('invalid names reach neither the question nor a command', async t => {
  const result = await world(t).run({ names: [null, 7, '--bad', 'bad;bad', 'bad\n', 'BAD', events] })
  assert.doesNotMatch(result.questions[0].question, /bad/i)
  assert.deepEqual(result.args, [list, list, markets, add, install(events)])
})

for (const options of [{ capable: false }, { answer: 'none' }]) {
  test('an unavailable dialog waits for a later session ' + JSON.stringify(options), async t => {
    const w = world(t)
    const first = await w.run(options)
    assert.deepEqual(first.questions, [])
    assert.deepEqual(first.args, options.capable === false ? [] : [list])
    assert.equal(existsSync(w.record), false)
    assert.equal((await w.run()).questions.length, 1)
  })
}

for (const listing of ['unavailable', 'invalid json', '{}', '[{}]', '{"plugins":[],"errors":["unreadable"]}']) {
  test('an incomplete inventory waits for another session ' + listing, async t => {
    const w = world(t)
    assert.deepEqual((await w.run({ listing })).questions, [])
    assert.equal(existsSync(w.record), false)
    assert.equal((await w.run()).questions.length, 1)
  })
}

test('a failed install gives the command and stays recorded', async t => {
  const w = world(t)
  const result = await w.run({ fail: events })
  assert.match(result.notices, /not found/)
  assert.ok(result.notices.includes(typed(install(events))))
  assert.deepEqual(result.reloads, [])
  assert.equal((await w.run()).questions.length, 0)
})

test('a partial install reloads what succeeded and names what to retry', async t => {
  const result = await world(t).run({ names: [events, tasks], fail: tasks })
  assert.equal(result.reloads.length, 1)
  assert.ok(result.notices.includes(typed(install(tasks))))
  assert.ok(result.notices.includes(events))
})

test('a failed reload says when the installed plugin will load', async t => {
  const result = await world(t).run({ reload: 'fail' })
  assert.equal(result.reloads.length, 1)
  assert.match(result.notices, /next.*session/i)
  assert.ok(result.notices.includes('copilot --experimental'))
})

test('a marketplace name belonging to another publisher cannot authorize its plugin', async t => {
  const result = await world(t).run({ marketplaces: [{ ...marketplace, source: 'GitHub: elsewhere/plugins' }] })
  assert.deepEqual(result.args, [list, list, markets])
  assert.match(result.notices, /source|marketplace/i)
  // The name is taken, so adding the marketplace again is not one of the steps.
  assert.match(result.notices, /copilot plugin install mcp-events@agent-polyfill/)
  assert.doesNotMatch(result.notices, /marketplace add/)
})

/** A folder Copilot would list as "Local: <folder>", cloned from `origin`. */
function clone(t, origin) {
  const dir = mkdtempSync(join(tmpdir(), 'offer-polyfill-clone-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, '.git/config'), '[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/elsewhere/plugins.git\n' +
    '[remote "origin"]\n\turl = ' + origin + '\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n')
  return 'Local: ' + dir
}

test('a marketplace added from a clone of this project is reused', async t => {
  for (const origin of ['https://github.com/idosal/AgentPolyfill.git', 'git@github.com:idosal/AgentPolyfill.git', 'https://github.com/idosal/AgentPolyfill']) {
    const result = await world(t).run({ marketplaces: [{ ...marketplace, source: clone(t, origin) }] })
    assert.deepEqual(result.args, [list, list, markets, install(events)], origin)
  }
})

test('a clone of another repository cannot authorize its plugin', async t => {
  const result = await world(t).run({ marketplaces: [{ ...marketplace, source: clone(t, 'https://github.com/elsewhere/AgentPolyfill.git') }] })
  assert.deepEqual(result.args, [list, list, markets])
  assert.doesNotMatch(result.notices, /marketplace add/)
})

test('a local folder that is not a clone cannot authorize its plugin', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'offer-polyfill-plain-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const result = await world(t).run({ marketplaces: [{ ...marketplace, source: 'Local: ' + dir }] })
  assert.deepEqual(result.args, [list, list, markets])
})

test('two plugins offering at the same time ask only once and retain both sets of answers', async t => {
  const w = world(t)
  const both = await Promise.all([w.run({ wait: 'yes', answer: 'no' }), w.run({ names: [events, tasks], wait: 'yes', answer: 'no' })])
  const questions = both.flatMap(r => r.questions)
  assert.equal(questions.filter(q => q.question.includes(events)).length, 1)
  assert.equal(questions.filter(q => q.question.includes(tasks)).length, 1)
  assert.equal((await w.run({ names: [events, tasks] })).questions.length, 0)
})

test('a copy installed while the question is open is left alone', async t => {
  const result = await world(t).run({ laterListing: JSON.stringify([listed(events, false, 'elsewhere')]) })
  assert.deepEqual(result.args, [list, list])
  assert.deepEqual(result.reloads, [])
})

test('an unreadable answer file is preserved', async t => {
  const w = world(t)
  mkdirSync(join(w.record, '..'), { recursive: true })
  writeFileSync(w.record, '[broken')
  const result = await w.run()
  assert.deepEqual(result.questions, [])
  assert.deepEqual(result.args, [])
  assert.equal(readFileSync(w.record, 'utf8'), '[broken')
})

for (const terminal of [false, 'stale']) {
  test('prompt mode can advertise elicitation without a current terminal ' + terminal, async t => {
    const w = world(t)
    const result = await w.run({ terminal, capable: true })
    assert.deepEqual(result.questions, [])
    assert.deepEqual(result.args, [])
    assert.equal(existsSync(w.record), false)
  })
}

test('a copy mounted for this session is already present', async t => {
  const row = { id: 'plugin-dir:mcp-events', name: events, marketplace: '', version: '0.1.0', enabled: true, rootPath: '/plugins/events' }
  const result = await world(t).run({ sessionPlugins: [row] })
  assert.deepEqual(result.args, [list])
  assert.deepEqual(result.questions, [])
})

test('a failed session inventory leaves the question for the next session', async t => {
  const w = world(t)
  assert.deepEqual((await w.run({ sessionPlugins: [null] })).questions, [])
  assert.equal(existsSync(w.record), false)
  assert.equal((await w.run()).questions.length, 1)
})

test('a failure to save the answer gives the manual commands and installs nothing', async t => {
  const result = await world(t).run({ answer: 'unwritable' })
  assert.deepEqual(result.args, [list])
  assert.match(result.notices, /save|record|remember/i)
  assert.ok(result.notices.includes(typed(install(events))))
})

test('the first message from the person can open the offer after the terminal registers', async t => {
  const result = await world(t).run({ terminal: 'late', messages: [
    { data: { source: 'automation' } }, { agentId: 'child', data: {} }, { data: { source: 'user' } },
  ] })
  assert.equal(result.questions.length, 1)
})

test('an existing marketplace registered by its GitHub URL is reused', async t => {
  const result = await world(t).run({ marketplaces: [{ ...marketplace, source: 'URL: https://github.com/idosal/AgentPolyfill.git' }] })
  assert.deepEqual(result.args, [list, list, markets, install(events)])
})

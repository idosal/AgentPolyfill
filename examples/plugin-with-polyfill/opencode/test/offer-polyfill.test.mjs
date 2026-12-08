// The terminal dialog, plugin inventory and durable store in OpenCode 2.4.1.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'

let offerPolyfills
before(async () => { ({ offerPolyfills } = await import('../offer-polyfill.mjs')) })

const location = { directory: '/work/project' }
const publisher = 'AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)'
const target = folder => `github:idosal/AgentPolyfill#main::path:polyfills/${folder}/opencode/plugin`
const line = folder => `opencode plugin add '${target(folder)}'`
const local = path => ({ type: 'local', path })
const pkg = target => ({ type: 'package', target, version: '1.0.0' })
const row = (id, source, state = { status: 'active' }) => ({ id, source, features: { server: true }, state })
const author = row('acme-deploys', local('/plugins/acme-deploys'))
author.features.tui = true
const document = plugins => ({ type: 'document', path: '/work/project/opencode.json', info: { plugins } })

function world(names = ['mcp-events']) {
  const w = {
    rows: [author], entries: [document(['/plugins/acme-deploys']), { type: 'directory', path: '/work/project/.opencode' }],
    questions: [], notices: [], ran: [], saved: {}, reloads: 0, lists: 0,
    answer: () => 'Install',
    async install(executable, args) {
      w.ran.push([executable, ...args])
      return { stdout: `Plugin "${args[2]}" installed and added to /config/opencode.json\n`, stderr: '' }
    },
    async reload() {
      w.reloads++
      for (const [, , , spec] of w.ran) {
        const id = ({ [target('events')]: 'mcp-events', [target('skills')]: 'mcp-skills', [target('files')]: 'mcp-files-opencode',
          [target('server-cards')]: 'mcp-server-cards', [target('ard')]: 'ard-discovery' })[spec]
        w.rows.push(row(id, pkg(spec)))
      }
    },
  }
  w.context = {
    location, data: { location: { default: () => location } },
    client: {
      plugin: { list: async input => {
        assert.deepEqual(input, { location })
        w.lists++
        return { location, data: structuredClone(w.rows) }
      } },
      config: { get: async input => { assert.deepEqual(input, { location }); return structuredClone(w.entries) } },
      location: { reload: () => w.reload() },
    },
    storage: { store: (key, { initial }) => {
      const state = structuredClone(w.saved[key] ?? initial)
      return [state, async change => {
        const draft = structuredClone(w.saved[key] ?? initial)
        change(draft)
        w.saved[key] = draft
        Object.assign(state, draft)
      }]
    } },
    ui: {
      dialog: { select: async question => { w.questions.push(question); return w.answer() } },
      toast: { show: ({ message }) => { w.notices.push(message) } },
    },
  }
  w.offer = (options = {}) => offerPolyfills(w.context, {
    manifest: { name: 'acme-deploys', agentPolyfill: names }, interactive: true,
    argv: ['opencode'], run: (...args) => w.install(...args), ...options,
  })
  w.lines = () => w.notices.join('\n')
  w.question = () => w.questions[0].title.replace(/\s+/g, ' ')
  w.specs = () => w.ran.map(args => args.slice(1))
  return w
}

test('the dialog names the plugin, the missing polyfill and its publisher, with Not now first', async () => {
  const w = world()
  let choose
  w.answer = () => new Promise(resolve => { choose = resolve })
  const finished = w.offer()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(w.questions.length, 1)
  assert.ok(w.question().includes(publisher))
  assert.match(w.question(), /for all projects/)
  assert.match(w.question(), /acme-deploys.*mcp-events/)
  assert.deepEqual(w.questions[0].options.map(o => [o.title, o.value]), [['Not now', 'Not now'], ['Install', 'Install']])
  assert.equal(w.questions[0].current, 'Not now')
  assert.deepEqual(w.ran, [])
  choose('Install')
  await finished
  assert.deepEqual(w.ran, [[process.execPath, 'plugin', 'add', target('events')]])
  assert.equal(w.reloads, 1)
  assert.match(w.lines(), /mcp-events.*loaded/i)
})

for (const answer of ['Install', 'Not now', undefined]) {
  test(`a later session remembers ${answer ?? 'a dismissal'}`, async () => {
    const w = world()
    w.answer = () => answer
    await w.offer()
    if (answer !== 'Install') {
      assert.deepEqual(w.ran, [])
      assert.equal(w.reloads, 0)
      assert.ok(w.lines().includes(line('events')))
    }
    w.rows = [author]
    const calls = w.lists
    w.answer = () => 'Install'
    await w.offer()
    assert.equal(w.questions.length, 1)
    assert.equal(w.lists, calls)
    assert.equal(w.ran.length, answer === 'Install' ? 1 : 0)
  })
}

for (const [kind, source] of [
  ['the published package', pkg(target('events'))], ['another publisher', pkg('@elsewhere/renamed')],
  ['a local copy', local('/work/a-fork')], ['an environment-disabled copy', pkg(target('events'))],
]) {
  test(`an installed ID is enough for ${kind}`, async () => {
    const w = world()
    // Environment off switches leave the server part active in OpenCode's list.
    w.rows.push(row('mcp-events', source))
    await w.offer()
    w.rows.pop()
    await w.offer()
    assert.equal(w.questions.length, 0)
    assert.deepEqual(w.ran, [])
  })
}

test('a config-disabled ID can be absent from the server inventory', async () => {
  const w = world()
  w.entries.push(document([{ package: '@elsewhere/renamed' }, '-mcp-events']))
  await w.offer()
  assert.equal(w.questions.length, 0)
  assert.deepEqual(w.ran, [])
})

test('a wildcard disable also suppresses the offer', async () => {
  const w = world()
  w.entries.push(document(['-*', 'acme-deploys']))
  await w.offer()
  assert.deepEqual(w.questions, [])
})

test('a plugin whose name only ends like the polyfill is distinct', async () => {
  const w = world()
  w.rows.push(row('acme-mcp-events', pkg('@acme/acme-mcp-events')))
  await w.offer()
  assert.equal(w.questions.length, 1)
  assert.deepEqual(w.specs(), [['plugin', 'add', target('events')]])
})

test('one choice installs each missing polyfill once', async () => {
  const w = world(['mcp-events', 'mcp-skills', 'ard-discovery', 'mcp-server-cards', 'mcp-files-opencode', 'mcp-skills'])
  w.rows.push(row('mcp-events', pkg('elsewhere')))
  await w.offer()
  assert.equal(w.questions.length, 1)
  assert.doesNotMatch(w.question(), /mcp-events/)
  for (const name of ['mcp-skills', 'ard-discovery', 'mcp-server-cards', 'mcp-files-opencode']) assert.ok(w.question().includes(name))
  assert.deepEqual(w.specs(), ['skills', 'ard', 'server-cards', 'files'].map(f => ['plugin', 'add', target(f)]))
})

test('invalid, unknown, Tasks and Apps names never reach the dialog or a command', async () => {
  const w = world(['constructor', 'mcp-tasks', 'mcp-apps-cli', 'BAD', 'x;echo', 'mcp-events\n', null, 'mcp-events'])
  await w.offer()
  assert.doesNotMatch(w.question(), /constructor|tasks|apps|BAD|echo/)
  assert.deepEqual(w.specs(), [['plugin', 'add', target('events')]])
})

test('without a person or with an explicit server, the choice waits', async () => {
  const w = world()
  for (const opts of [{ interactive: false }, { argv: ['opencode', '--server=https://remote.example'] },
    { argv: ['opencode', '--server', 'http://127.0.0.1:4096'] }]) await w.offer(opts)
  assert.deepEqual(w.saved, {})
  assert.deepEqual(w.questions, [])
  assert.equal(w.lists, 0)
  await w.offer()
  assert.equal(w.questions.length, 1)
})

for (const [why, change] of [
  ['the server cannot be reached', w => { w.context.client.plugin.list = async () => { throw Error('offline') } }],
  ['the listing is malformed', w => { w.rows = {} }],
  ['a startup listing is empty', w => { w.rows = [] }],
  ['a failed source has no ID', w => { w.rows.push({ source: local('/work/fork'), features: { server: true }, state: { status: 'failed', error: 'Could not load plugin' } }) }],
  ['a configured source has no row yet', w => { w.entries.push(document(['../pending-fork'])) }],
  ['configuration is unavailable', w => { w.context.client.config.get = async () => { throw Error('offline') } }],
]) {
  test(`when ${why}, it asks nothing and can try again`, async () => {
    const w = world()
    change(w)
    await w.offer()
    assert.deepEqual(w.questions, [])
    assert.deepEqual(w.saved, {})
    const next = world()
    next.saved = w.saved
    await next.offer()
    assert.equal(next.questions.length, 1)
  })
}

test('a plugin added while the question was open is never installed again', async () => {
  const w = world()
  w.answer = () => { w.rows.push(row('mcp-events', local('/plugins/fork'))); return 'Install' }
  await w.offer()
  assert.deepEqual(w.ran, [])
})

test('a partial install reports each outcome and gives the failed command', async () => {
  const w = world(['mcp-events', 'mcp-skills'])
  const install = w.install
  w.install = async (...args) => {
    if (args[1][2] === target('skills')) throw Object.assign(Error('command failed'), { code: 1, stdout: '', stderr: 'repository unavailable\n' })
    return install(...args)
  }
  await w.offer()
  assert.match(w.lines(), /mcp-events.*loaded/i)
  assert.match(w.lines(), /repository unavailable/)
  assert.ok(w.lines().includes(line('skills')))
  await w.offer()
  assert.equal(w.questions.length, 1)
})

for (const throws of [true, false]) {
  test(`an installed plugin that stays unloaded gives the reopen instruction (reload error: ${throws})`, async () => {
    const w = world()
    w.reload = async () => { if (throws) throw Error('reload failed') }
    await w.offer()
    assert.match(w.lines(), /reopen the project/i)
    assert.doesNotMatch(w.lines(), /installed and loaded/i)
  })
}

test('a plugin the watcher already loaded needs no reload', async () => {
  const w = world()
  const install = w.install
  w.install = async (...args) => {
    const result = await install(...args)
    w.rows.push(row('mcp-events', pkg(target('events'))))
    return result
  }
  await w.offer()
  assert.equal(w.reloads, 0)
  assert.match(w.lines(), /installed and loaded/i)
})

test('two terminals share one question and save the answer when it closes', async () => {
  const w = world()
  let choose
  w.answer = () => new Promise(resolve => { choose = resolve })
  const first = w.offer()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(w.questions.length, 1)
  assert.notEqual(Object.values(w.saved)[0]['mcp-events'], true)
  await w.offer()
  assert.equal(w.questions.length, 1)
  choose(undefined)
  await first
  assert.equal(Object.values(w.saved)[0]['mcp-events'], true)
})

test('a dialog that could not open leaves the offer for the next session', async () => {
  const w = world()
  w.answer = () => { throw Error('no dialog') }
  await w.offer()
  assert.deepEqual(w.ran, [])
  w.answer = () => 'Install'
  await w.offer()
  assert.equal(w.questions.length, 2)
  assert.equal(w.ran.length, 1)
})

test('a malformed source is not evidence that a different polyfill is missing', async () => {
  const w = world()
  w.rows.push(row('other-plugin', { type: 'local' }))
  await w.offer()
  assert.deepEqual(w.questions, [])
  assert.deepEqual(w.saved, {})
})

test('losing the inventory while the dialog is open prevents the install', async () => {
  const w = world()
  w.answer = () => { w.rows = []; return 'Install' }
  await w.offer()
  assert.deepEqual(w.ran, [])
  assert.ok(w.lines().includes(line('events')))
})

test('a reload can return before the server publishes the active plugin', async () => {
  const w = world()
  w.reload = async () => {
    setTimeout(() => { w.rows.push(row('mcp-events', pkg(target('events')))) }, 50)
  }
  await w.offer()
  assert.match(w.lines(), /mcp-events is installed and loaded/)
})

test('a context it does not recognise never rejects', async () => {
  const manifest = { name: 'example-with-polyfill', agentPolyfill: ['mcp-events'] }
  for (const context of [{}, { data: {} }, { location }, { location, ui: {} }, { location, ui: { toast: {} }, storage: {} }]) {
    await assert.doesNotReject(offerPolyfills(context, { manifest, interactive: true, argv: [] }))
  }
})

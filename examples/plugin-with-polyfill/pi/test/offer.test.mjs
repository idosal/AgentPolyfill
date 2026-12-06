import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const source = new URL('../offer-polyfill.ts', import.meta.url)
const target = 'git:github.com/idosal/AgentPolyfill'
const manual = 'pi install ' + target
const empty = 'No packages installed.\n'
const ok = stdout => ({ stdout, stderr: '', code: 0, killed: false, truncated: false })
const failed = { stdout: '', stderr: 'Install failed\n', code: 1, killed: false, truncated: false }
const listing = (source, path, filtered = false) =>
  `User packages:\n  ${source}${filtered ? ' (filtered)' : ''}\n${path ? '    ' + path + '\n' : ''}`
const cli = fileURLToPath(new URL('../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js', import.meta.url))
const piBin = existsSync(cli) ? cli : process.env.PI_TEST_CLI

async function until(fn) {
  for (let i = 0; i < 250; i++) {
    if (fn()) return
    await delay(10)
  }
  assert.fail('Timed out waiting for the offer')
}

async function world(t, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pi-offer-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const agent = join(root, 'agent')
  mkdirSync(agent)
  const original = process.env.PI_CODING_AGENT_DIR
  process.env.PI_CODING_AGENT_DIR = agent
  const argv = process.argv[1]
  process.argv[1] = piBin
  t.after(() => {
    process.argv[1] = argv
    if (original === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = original
  })
  const entry = join(root, 'offer-polyfill.ts')
  copyFileSync(source, entry)
  const declare = forms => writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'example-with-polyfill', type: 'module', pi: { extensions: ['./offer-polyfill.ts'] }, agentPolyfill: forms,
  }))
  declare(opts.forms ?? ['events'])
  const startFactory = (await import(pathToFileURL(entry))).default
  const w = { root, agent, declare, calls: [], questions: [], notices: [], sent: [], reloads: 0,
    answer: opts.answer, listed: ok(empty), tools: [], packages: [], commands: new Map(), resources: [] }
  const ctx = { cwd: root, hasUI: true, mode: 'rpc', isIdle: () => !opts.busy, isProjectTrusted: () => true,
    ui: {
      select: async (title, options) => {
        w.questions.push({ title, options })
        return typeof w.answer === 'function' ? w.answer() : w.answer
      },
      notify: message => w.notices.push(message),
    },
    reload: async () => { w.reloads++; if (opts.reloadFails) throw Error('busy') },
  }
  w.start = async (reason = 'startup', hasUI = true) => {
    const handlers = new Map()
    const api = {
      on: (name, handler) => handlers.set(name, handler),
      getSettings: () => ({ packages: w.packages }),
      getAllTools: () => w.tools,
      registerCommand: (name, cmd) => w.commands.set(name, cmd),
      getCommands: () => [...w.commands].map(([name, command]) => ({ name, description: command.description,
        source: 'extension', sourceInfo: { path: entry, source: 'local', scope: 'user', origin: 'package', baseDir: root } })).concat(w.resources),
      sendUserMessage: (text, options) => {
        w.sent.push({text, options})
        assert.equal(options.expandPromptTemplates, true)
        return w.commands.get(text.slice(1)).handler('', ctx)
      },
      exec: async (bin, args) => {
        assert.equal(bin, process.execPath)
        assert.equal(args[0], piBin)
        w.calls.push(args.slice(1))
        if (args[1] === 'list') return w.listed
        assert.deepEqual(args.slice(1), ['install', target])
        return opts.installFails ? failed : ok('Installed ' + target + '\n')
      },
    }
    startFactory(api)
    await handlers.get('session_start')({ type: 'session_start', reason }, { ...ctx, hasUI })
    w.shutdown = () => handlers.get('session_shutdown')?.({ type: 'session_shutdown', reason: 'quit' }, ctx)
  }
  w.installs = () => w.calls.filter(([command]) => command === 'install')
  return w
}

test('the host starts while the dialog is open and installs only after Install', async t => {
  let answer
  const w = await world(t, { forms: ['events', 'tasks', 'events', '../bad', 'ard', '$(bad)'],
    answer: () => new Promise(resolve => { answer = resolve }) })
  await w.start()
  await until(() => answer)
  assert.equal(w.questions.length, 1)
  const [{title, options}] = w.questions
  assert.deepEqual(options, ['Not now', 'Install'])
  assert.match(title, /example-with-polyfill.*events.*tasks/i)
  assert.ok(title.includes('AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)'))
  assert.match(title, /all five/i)
  for (const name of ['Apps', 'Events', 'Skills', 'Server Cards', 'Tasks']) assert.ok(title.includes(name))
  assert.doesNotMatch(title, /bad|\bard\b/i)
  assert.deepEqual(w.installs(), [])
  answer('Install')
  await until(() => w.reloads === 1)
  assert.deepEqual(w.installs(), [['install', target]])
  assert.equal(w.sent.length, 1)
  await w.start()
  await delay(30)
  assert.equal(w.questions.length, 1)
})

for (const answer of ['Not now', undefined]) {
  test(`${answer ?? 'dismissal'} remembers the answer and gives the manual command`, async t => {
    const w = await world(t, { answer })
    await w.start()
    await until(() => w.notices.some(n => n.includes(manual) && n.includes('/reload')))
    await w.start()
    await delay(30)
    assert.equal(w.questions.length, 1)
    assert.deepEqual(w.installs(), [])
    assert.deepEqual(w.sent, [])
  })
}

test('one dialog names only forms still waiting for an answer', async t => {
  const w = await world(t, { answer: 'Not now' })
  await w.start()
  await until(() => w.notices.length)
  w.declare(['events', 'apps', 'skills'])
  await w.start()
  await until(() => w.questions.length === 2)
  const request = w.questions[1].title.split('from AgentPolyfill')[0]
  assert.match(request, /apps.*skills/i)
  assert.doesNotMatch(request, /events/i)
})

for (const [name, spec, filtered] of [
  ['the official repository, pinned', target + '@v1', false],
  ['the whole package turned off', target, true],
  ['a filtered mirror with a different repository name', 'git:github.com/example/mirror', true],
  ['a differently named local folder containing the individual form', '../elsewhere', false],
]) {
  test('no second copy for ' + name, async t => {
    const w = await world(t)
    const local = join(w.root, 'elsewhere')
    mkdirSync(local)
    writeFileSync(join(local, 'package.json'), JSON.stringify({ name: 'mcp-events', pi: { extensions: ['./index.ts'] } }))
    w.listed = ok(listing(spec, local, filtered))
    w.packages = [filtered ? { source: spec, extensions: [] } : spec]
    await w.start()
    await until(() => w.calls.length)
    await delay(30)
    assert.deepEqual(w.questions, [])
    w.listed = ok(empty)
    w.packages = []
    await w.start()
    await delay(30)
    assert.deepEqual(w.questions, [])
  })
}

test('a single installed form prevents offering an overlapping bundle', async t => {
  const w = await world(t, { forms: ['tasks', 'events'] })
  w.listed = ok(listing('../events', fileURLToPath(new URL('../../../../polyfills/events/pi/extension', import.meta.url))))
  await w.start()
  await until(() => w.calls.length)
  await delay(30)
  assert.deepEqual(w.questions, [])
})

test('an unrelated package ending in the same name is a different package', async t => {
  const w = await world(t)
  const dir = join(w.root, 'acme-mcp-events')
  mkdirSync(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'acme-mcp-events' }))
  w.listed = ok(listing('npm:acme-mcp-events', dir))
  await w.start()
  await until(() => w.questions.length)
})

test('invalid and unsupported names do not reach a command or dialog', async t => {
  const w = await world(t, { forms: ['ard', 'tasks\nevents', ';install', {}, 4, 'mcp-events'] })
  await w.start()
  await delay(30)
  assert.deepEqual(w.calls, [])
  assert.deepEqual(w.questions, [])
})

test('unattended runs and reloads leave the offer for a later startup', async t => {
  const w = await world(t)
  await w.start('startup', false)
  await w.start('reload')
  await delay(30)
  assert.deepEqual(w.calls, [])
  assert.deepEqual(w.questions, [])
  assert.equal(existsSync(join(w.agent, 'agent-polyfill', 'offered.json')), false)
  await w.start()
  await until(() => w.questions.length)
})

for (const [label, result] of [
  ['listing failure', failed], ['unrecognized output', ok('No idea.\n')],
  ['unresolved source', ok(listing('git:github.com/example/unknown', undefined))],
  ['settings warning', { ...ok(empty), stderr: 'Warning (package command, global settings): invalid JSON' }],
]) {
  test(label + ' skips the question and retries next time', async t => {
    const w = await world(t)
    w.listed = result
    await w.start()
    await until(() => w.calls.length)
    await delay(30)
    assert.deepEqual(w.questions, [])
    w.listed = ok(empty)
    await w.start()
    await until(() => w.questions.length)
  })
}

test('a failed install gives both manual steps and remembers the answer', async t => {
  const w = await world(t, { answer: 'Install', installFails: true })
  await w.start()
  await until(() => w.notices.some(n => n.includes(manual) && n.includes('/reload')))
  assert.deepEqual(w.sent, [])
  assert.equal(w.installs().length, 1)
  await w.start()
  await delay(30)
  assert.equal(w.questions.length, 1)
})

test('a failed reload gives the Pi command to finish loading', async t => {
  const w = await world(t, { answer: 'Install', reloadFails: true })
  await w.start()
  await until(() => w.reloads && w.notices.at(-1)?.includes('Run /reload in the Pi terminal'))
  assert.equal(w.installs().length, 1)
})

test('simultaneous copies share one outstanding question', async t => {
  let answer
  const w = await world(t, { answer: () => new Promise(resolve => { answer = resolve }) })
  await Promise.all([w.start(), w.start()])
  await until(() => answer)
  await delay(100)
  assert.equal(w.questions.length, 1)
  answer('Not now')
  await until(() => w.notices.length)
})

test('a package installed while the dialog was open is not installed again', async t => {
  const w = await world(t, { answer: () => {
    w.listed = ok(listing(target, w.root))
    return 'Install'
  } })
  await w.start()
  await until(() => w.notices.length)
  assert.equal(w.installs().length, 0)
})

test('a configured package without an identifiable manifest leaves the offer for later', async t => {
  const w = await world(t)
  const dir = join(w.root, 'unidentified')
  mkdirSync(dir)
  writeFileSync(join(dir, 'index.ts'), 'export default () => {}')
  w.listed = ok(listing(dir, dir))
  await w.start()
  await until(() => w.calls.length)
  await delay(30)
  assert.deepEqual(w.questions, [])
  w.listed = ok(empty)
  await w.start()
  await until(() => w.questions.length)
})

test('a publisher can expose a copy from a nested local package', async t => {
  const w = await world(t)
  const pkg = join(w.root, 'publisher')
  const vendored = join(pkg, 'vendor', 'extension')
  mkdirSync(vendored, { recursive: true })
  writeFileSync(join(vendored, 'index.ts'), 'export default () => {}')
  writeFileSync(join(vendored, 'package.json'), JSON.stringify({ name: '@example/mcp-events' }))
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'other-publisher', pi: { extensions: ['./vendor/extension/index.ts'] } }))
  w.listed = ok(listing(pkg, pkg, true))
  await w.start()
  await until(() => w.calls.length)
  await delay(30)
  assert.deepEqual(w.questions, [])
})

test('an inactive tool still identifies a separately loaded extension', async t => {
  const w = await world(t)
  const path = fileURLToPath(new URL('../../../../polyfills/events/pi/extension/dist/index.js', import.meta.url))
  w.tools = [{ name: 'watch_event', description: 'Watch events', parameters: { type: 'object', properties: {} },
    promptGuidelines: undefined, exposure: 'direct', sourceInfo: { path, source: 'local', scope: 'temporary', origin: 'top-level' } }]
  await w.start()
  await until(() => w.calls.length)
  await delay(30)
  assert.deepEqual(w.questions, [])
})

test('closing the session with the dialog open leaves the next session free to ask', async t => {
  let dismiss
  const w = await world(t, { answer: () => new Promise(resolve => { dismiss = resolve }) })
  await w.start()
  await until(() => dismiss)
  w.shutdown()
  dismiss(undefined)
  await delay(30)
  assert.deepEqual(w.notices, [])
  w.answer = 'Not now'
  await w.start()
  await until(() => w.questions.length === 2)
  assert.deepEqual(w.installs(), [])
})

test('a busy session gets the manual reload without submitting a message', async t => {
  const w = await world(t, { answer: 'Install', busy: true })
  await w.start()
  await until(() => w.notices.some(n => n.includes('/reload')))
  assert.equal(w.installs().length, 1)
  assert.deepEqual(w.sent, [])
})

test('an unrelated extension declared with a Pi glob allows the offer', async t => {
  const w = await world(t)
  const pkg = join(w.root, 'unrelated')
  mkdirSync(join(pkg, 'extensions'), { recursive: true })
  writeFileSync(join(pkg, 'extensions', 'hello.ts'), 'export default () => {}')
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'unrelated', pi: { extensions: ['./extensions/*.ts', '!./extensions/old.ts'] } }))
  w.listed = ok(listing(pkg, pkg))
  await w.start()
  await until(() => w.questions.length)
})

test('a conventional extensions directory can contain another copy', async t => {
  const w = await world(t)
  const pkg = join(w.root, 'other-publisher')
  const copy = join(pkg, 'extensions', 'custom')
  mkdirSync(copy, { recursive: true })
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'other-publisher' }))
  writeFileSync(join(copy, 'package.json'), JSON.stringify({ name: 'mcp-events' }))
  writeFileSync(join(copy, 'index.ts'), 'export default () => {}')
  w.listed = ok(listing(pkg, pkg))
  await w.start()
  await until(() => w.calls.length)
  await delay(30)
  assert.deepEqual(w.questions, [])
})


test('unrelated skill and prompt files do not make the extension inventory unreadable', async t => {
  const w = await world(t)
  const dir = mkdtempSync(join(tmpdir(), 'pi-resources-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, source, file] of [['skill:notes', 'skill', 'SKILL.md'], ['summarize', 'prompt', 'summarize.md']]) {
    const path = join(dir, file)
    writeFileSync(path, 'Notes')
    w.resources.push({ name, description: 'Notes', source, sourceInfo: { path, source: 'auto', scope: 'user', origin: 'top-level', baseDir: dir } })
  }
  await w.start()
  await until(() => w.questions.length)
})

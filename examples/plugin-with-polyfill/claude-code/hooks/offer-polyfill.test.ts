// Tests for offer-polyfill.ts, the hooks module a plugin copies to bring an
// AgentPolyfill polyfill with it. Run by `claude plugin test` against the
// engine itself:
//
//   claude plugin test examples/plugin-with-polyfill/claude-code
//
// Each hook added here stands for the engine beneath the module: the `claude`
// command it runs, the files it reads, the question dialog and the person's
// answer in it.

import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const UNATTENDED = { cwd: '/', surface: null, isInteractive: false } as const
const ADD = 'claude plugin marketplace add idosal/AgentPolyfill'
const install = (name: string) => `claude plugin install ${name}@agent-polyfill`
const LIST = 'claude plugin list --json'
const MARKETPLACES = 'claude plugin marketplace list --json'
const TYPED = (name: string) => `/plugin install ${name} --marketplace idosal/AgentPolyfill`

/** One `claude plugin list --json` row, as Claude Code 2.1.332 prints it. */
const listed = (id: string, enabled = true) => ({
  id,
  version: '0.7.6',
  scope: 'user',
  enabled,
  installPath: `/home/u/.claude/plugins/cache/${id.split('@')[1]}/${id.split('@')[0]}/0.7.6`,
  installedAt: '2026-12-05T15:53:02.965Z',
  lastUpdated: '2026-12-05T15:53:02.965Z',
  projectEnabled: false,
})
/** One `claude plugin marketplace list --json` row. */
const market = (name: string) => ({ name, source: 'github', repo: `someone/${name}`, installLocation: `/home/u/.claude/plugins/marketplaces/${name}` })

type World = {
  /** The plugin's own plugin.json. Default: one optional dependency, mcp-events. */
  manifest?: unknown
  /** What is installed, as ids or whole rows. */
  installed?: (string | ReturnType<typeof listed>)[]
  marketplaces?: string[]
  /** False: there is no `claude` command to run. */
  cli?: boolean
  /** The registry files Claude Code keeps, where there are any. */
  registry?: { installed: string[]; marketplaces: string[] }
  /** The person's answer in the dialog; absent, they dismiss it; 'never', it stays open. */
  answer?: string
  /** What `claude plugin install` fails with. */
  installFails?: string
  /** True: `claude plugin list --json` fails, while the other commands run. */
  listFails?: true
  /** True: /reload-plugins cannot be run. */
  reloadFails?: true
  /** What the plugin's store holds from earlier sessions. */
  store?: Record<string, unknown>
}

const MANIFEST = { name: 'acme-deploys', version: '1.0.0', optionalDependencies: ['mcp-events@agent-polyfill'] }

/** The engine beneath the module, and what the module did to it. */
function world(on: On, o: World = {}) {
  const w = {
    o,
    ran: [] as string[],
    asked: [] as string[],
    toasts: [] as string[],
    commands: [] as string[],
    store: { ...(o.store ?? {}) } as Record<string, unknown>,
    installed: (o.installed ?? []).map((row) => (typeof row === 'string' ? listed(row) : row)),
    marketplaces: [...(o.marketplaces ?? [])],
    registry: o.registry,
  }
  const done = (stdout = '') => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  const failed = (stderr: string) => ({ exitCode: 1, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => ({ value: ({ HOME: '/home/u' } as Record<string, string>)[e.name] }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    w.ran.push(line)
    if (o.cli === false) throw new Error('spawn claude ENOENT')
    if (line === LIST) return { value: o.listFails ? failed('could not read the plugin list') : done(JSON.stringify(w.installed, null, 2)) }
    if (line === MARKETPLACES) return { value: done(JSON.stringify(w.marketplaces.map(market), null, 2)) }
    if (line === ADD) {
      w.marketplaces.push('agent-polyfill')
      return { value: done('Successfully added marketplace: agent-polyfill') }
    }
    const id = /^claude plugin install ([a-z0-9-]+@agent-polyfill)$/.exec(line)?.[1]
    if (id) {
      if (o.installFails) return { value: failed(o.installFails) }
      w.installed.push(listed(id))
      return { value: done(`Successfully installed plugin: ${id}`) }
    }
    return { value: failed(`unexpected: ${line}`) }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('/.claude-plugin/plugin.json')) return { value: JSON.stringify(o.manifest ?? MANIFEST, null, 2) }
    const kept = w.registry
    if (kept && e.path === '/home/u/.claude/plugins/installed_plugins.json') {
      return { value: JSON.stringify({ version: 2, plugins: Object.fromEntries(kept.installed.map((id) => [id, [{ scope: 'user', version: '0.7.6' }]])) }) }
    }
    if (kept && e.path === '/home/u/.claude/plugins/known_marketplaces.json') {
      return { value: JSON.stringify(Object.fromEntries(kept.marketplaces.map((name) => [name, { source: { source: 'github', repo: `someone/${name}` } }]))) }
    }
    throw new Error(`ENOENT: ${e.path}`)
  })
  on('store.get', (_, e) => ({ value: w.store[e.key] }))
  on('store.set', (_, e) => {
    w.store[e.key] = e.value
    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    w.toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  // $.ui.ask is Claude Code's AskUserQuestion dialog.
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const { questions = [] } = e as unknown as { questions?: { question: string; options: { label: string }[] }[] }
    w.asked.push(...questions.map((q) => `${q.question} [${q.options.map((option) => option.label).join(' | ')}]`))
    if (o.answer === 'never') return new Promise<never>(() => {})
    if (o.answer === undefined) return { deny: 'The user dismissed the question.' } as never
    return { result: { questions, answers: Object.fromEntries(questions.map((q) => [q.question, o.answer])) } } as never
  })
  on('tool.check', (_, e) => (e.tool === 'AskUserQuestion' ? { decision: 'allow' } : { decision: 'ask' }) as never)
  on('command.run', (_, e) => {
    w.commands.push(e.args ? `${e.command} ${e.args}` : e.command)
    if (o.reloadFails) throw new Error('not now')
    return { text: 'Reloaded' }
  })
  return w
}

/** Waits for work the module leaves running after the session has started. */
const settle = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 5))
}
const quiet = () => new Promise((r) => setTimeout(r, 60))

test('one click installs a missing polyfill and loads it in the same session', async ($, on) => {
  const w = world(on, { answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.ran).toEqual([LIST, MARKETPLACES, ADD, install('mcp-events')])
  expect(w.commands).toEqual(['reload-plugins'])
  expect(w.toasts.join('\n')).toMatch(/mcp-events/)
})

test('the question says who asks, for what and from whom, with Not now first', async ($, on) => {
  const w = world(on, { answer: 'Not now' })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.asked.length).toBe(1)
  expect(w.asked[0]).toMatch(/example-with-polyfill/)
  expect(w.asked[0]).toMatch(/mcp-events/)
  expect(w.asked[0]).toMatch(/AgentPolyfill/)
  expect(w.asked[0]).toMatch(/github\.com\/idosal\/AgentPolyfill/)
  expect(w.asked[0]).toMatch(/\[Not now \| Install\]$/)
})

test('Not now installs nothing, and says how to add it later', async ($, on) => {
  const w = world(on, { answer: 'Not now' })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.ran).toEqual([LIST])
  expect(w.commands).toEqual([])
  expect(w.toasts.join('\n')).toContain(TYPED('mcp-events'))
})

test('a dismissed question installs nothing', async ($, on) => {
  const w = world(on)
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.asked.length).toBe(1)
  expect(w.ran).toEqual([LIST])
  expect(w.toasts.join('\n')).toContain(TYPED('mcp-events'))
})

for (const [answer, said] of [['Not now', 'Not now'], [undefined, 'a dismissal'], ['Install', 'Install']] as const) {
  test(`it asks once: after ${said}, a later session is not asked`, async ($, on) => {
    const w = world(on, { answer })
    await $.session.start(START)
    await settle(() => (answer === 'Install' ? w.commands.length > 0 : w.toasts.length > 0))
    // The polyfill is gone again, and this time the person would say yes.
    w.installed = []
    w.o.answer = 'Install'
    w.asked.length = 0
    w.ran.length = 0
    await $.session.start(START)
    await quiet()
    expect(w.asked).toEqual([])
    expect(w.ran).toEqual([])
  })
}

test('nothing is asked when the polyfill is installed', async ($, on) => {
  const w = world(on, { installed: ['mcp-events@agent-polyfill'], marketplaces: ['agent-polyfill'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.ran.length > 0)
  await quiet()
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual([LIST])
})

test('nothing is asked when the person has turned the polyfill off', async ($, on) => {
  const w = world(on, { installed: [listed('mcp-events@agent-polyfill', false)], marketplaces: ['agent-polyfill'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.ran.length > 0)
  await quiet()
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual([LIST])
})

test('a copy of the polyfill from another marketplace counts: no second one is offered', async ($, on) => {
  const w = world(on, { installed: ['mcp-events@elsewhere'], marketplaces: ['elsewhere'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.ran.length > 0)
  await quiet()
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual([LIST])
})

test('a plugin whose name only ends like the polyfill\'s is not the polyfill', async ($, on) => {
  const w = world(on, { installed: ['acme-mcp-events@acme'], marketplaces: ['acme'], answer: 'Not now' })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.asked.length).toBe(1)
})

test('a polyfill that was installed and then removed is not asked about later', async ($, on) => {
  const w = world(on, { installed: ['mcp-events@agent-polyfill'], marketplaces: ['agent-polyfill'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => Object.keys(w.store).length > 0)
  expect(w.store).toEqual({ 'offer-polyfill/mcp-events': true })
  w.installed = []
  await $.session.start(START)
  await quiet()
  expect(w.asked).toEqual([])
})

test('with the marketplace already added, it only installs', async ($, on) => {
  const w = world(on, { marketplaces: ['claude-plugins-official', 'agent-polyfill'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.ran).toEqual([LIST, MARKETPLACES, install('mcp-events')])
})

test('several missing polyfills are one question and one click', async ($, on) => {
  const manifest = { ...MANIFEST, optionalDependencies: ['mcp-events@agent-polyfill', { name: 'mcp-apps-cli', marketplace: 'agent-polyfill' }] }
  const w = world(on, { manifest, answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.asked.length).toBe(1)
  expect(w.asked[0]).toMatch(/mcp-events/)
  expect(w.asked[0]).toMatch(/mcp-apps-cli/)
  expect(w.ran).toEqual([LIST, MARKETPLACES, ADD, install('mcp-events'), install('mcp-apps-cli')])
  expect(w.commands).toEqual(['reload-plugins'])
})

test('only the missing polyfills are asked about and installed', async ($, on) => {
  const manifest = { ...MANIFEST, optionalDependencies: ['mcp-events@agent-polyfill', 'mcp-apps-cli@agent-polyfill'] }
  const w = world(on, { manifest, installed: ['mcp-events@agent-polyfill'], marketplaces: ['agent-polyfill'], answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.asked[0]).not.toMatch(/mcp-events/)
  expect(w.ran).toEqual([LIST, MARKETPLACES, install('mcp-apps-cli')])
})

test('only optional dependencies on this marketplace are polyfills', async ($, on) => {
  const manifest = { ...MANIFEST, dependencies: ['helper'], optionalDependencies: ['formatter', 'linter@acme', { name: 'vault', marketplace: 'acme' }] }
  const w = world(on, { manifest, answer: 'Install' })
  await $.session.start(START)
  await quiet()
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual([])
})

test('a name that is not a plugin name never reaches a command or the question', async ($, on) => {
  const manifest = { ...MANIFEST, optionalDependencies: ['mcp-events; rm -rf x@agent-polyfill', '$(touch pwned)@agent-polyfill', 'mcp-events@agent-polyfill'] }
  const w = world(on, { manifest, answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.ran).toEqual([LIST, MARKETPLACES, ADD, install('mcp-events')])
  expect(w.asked.join('\n')).not.toMatch(/pwned|rm -rf/)
})

test('an unattended run asks nothing and leaves the question for a session with a person', async ($, on) => {
  const w = world(on, { answer: 'Install' })
  await $.session.start(UNATTENDED)
  await quiet()
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual([])
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.asked.length).toBe(1)
})

test('the session starts without waiting for the answer', async ($, on) => {
  const w = world(on, { answer: 'never' })
  await $.session.start(START)
  await settle(() => w.asked.length > 0)
  expect(w.asked.length).toBe(1)
  expect(w.ran).toEqual([LIST])
})

test('without the claude command it reads the registry, and gives the line to type', async ($, on) => {
  const w = world(on, { cli: false, registry: { installed: ['acme-deploys@acme'], marketplaces: ['acme'] }, answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.asked.length).toBe(1)
  expect(w.commands).toEqual([])
  expect(w.toasts.join('\n')).toContain(TYPED('mcp-events'))
})

test('without the claude command, a polyfill the registry lists is not asked about', async ($, on) => {
  const w = world(on, { cli: false, registry: { installed: ['mcp-events@agent-polyfill'], marketplaces: ['agent-polyfill'] }, answer: 'Install' })
  await $.session.start(START)
  await settle(() => Object.keys(w.store).length > 0)
  expect(w.asked).toEqual([])
  expect(w.store).toEqual({ 'offer-polyfill/mcp-events': true })
})

test('a failed listing does not stop the install when the claude command itself runs', async ($, on) => {
  const w = world(on, { listFails: true, registry: { installed: ['acme-deploys@acme'], marketplaces: ['acme'] }, answer: 'Install' })
  await $.session.start(START)
  await settle(() => w.commands.length > 0)
  expect(w.ran).toEqual([LIST, MARKETPLACES, ADD, install('mcp-events')])
  expect(w.commands).toEqual(['reload-plugins'])
})

test('when it cannot tell what is installed it asks nothing, and looks again next time', async ($, on) => {
  const w = world(on, { cli: false, answer: 'Not now' })
  await $.session.start(START)
  await quiet()
  expect(w.asked).toEqual([])
  w.registry = { installed: [], marketplaces: [] }
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.asked.length).toBe(1)
})

test('a failed install says so, with the line to type, and reloads nothing', async ($, on) => {
  const w = world(on, { answer: 'Install', installFails: 'Plugin "mcp-events" not found in marketplace "agent-polyfill".' })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.commands).toEqual([])
  expect(w.toasts.join('\n')).toMatch(/not found/)
  expect(w.toasts.join('\n')).toContain(TYPED('mcp-events'))
})

test('when the plugins cannot be reloaded, it says to run /reload-plugins', async ($, on) => {
  const w = world(on, { answer: 'Install', reloadFails: true })
  await $.session.start(START)
  await settle(() => w.toasts.length > 0)
  expect(w.ran).toEqual([LIST, MARKETPLACES, ADD, install('mcp-events')])
  expect(w.toasts.join('\n')).toMatch(/\/reload-plugins/)
})

// The Events hooks for Claude Code. They register the owner's tools, ask the
// host which servers it uses and submit waiting events to the session.
// The helper owns the MCP connections and the watch and event stores.

import type { CommandRunInput, EngineInterface, On, Register } from 'claude-code'
import { BUN, SetupError, install, pinned, platformOf, remove, unsupportedPlatform } from './runtime'
import { parseSettings } from './settings'
import { bundleInventory, isThePersons, PLUGIN, TOOLS, type InventoryRow, type ToolSpec } from './tools'

type Endpoint = { url: string; token: string }
type Catalog = { text: string; eventTypes: number; watches: number }
type HelperMessage = { t?: string; url?: string; token?: string; names?: unknown; pluginServers?: unknown; text?: string; eventTypes?: number; watches?: number }

type Member = { name: string; root: string; data: string }
type Service = {
  member?: Member
  enabled: boolean
  /** The running helper, once it has said where it listens. */
  helper?: Promise<Endpoint>
  child?: ReturnType<EngineInterface['process']['spawn']>
  catalog?: Catalog
  /** The helper said it has nothing to do and is exiting; a tool call starts it again. */
  isStandingBy: boolean
  isEnded: boolean
  isDelivering: boolean
  isMoreWaiting: boolean
  /** When the helper was started again after it stopped by itself, to bound that. */
  restarts: number[]
  problemShown: boolean
  /**
   * The last batch submitted and not known to be acknowledged, and whose spool it came from. A
   * helper that restarted between the submit and the ack never heard the ack, and would hand the
   * same lines over again: it is told before the next take. Kept here, where it outlives the helper.
   */
  submitted?: { spool: string; upto: number }
  /** The fetch of the mod's own runtime, while one is under way. */
  setup?: Promise<void>
  /** What the helper runs on, for /mcp-events: set where it is the mod's own copy of Bun. */
  ownRuntime?: string
}
const service = (member?: Member): Service => ({ member, enabled: true, isStandingBy: false, isEnded: false,
  isDelivering: false, isMoreWaiting: false, restarts: [], problemShown: false })
const state = service()
const services = new Map<string, Service>()
let pendingStart: Promise<void> | undefined
let rows: InventoryRow[] = []
const instance = String(Math.random()).slice(2) + String(Math.random()).slice(2)
const loadedAt = Date.now()
let hasFull = false
let coordinated = false
let allocationRuntime: string[] | undefined

// Each plugin loads its own hooks module. Only the standalone entry selects full discovery.
let mode: 'full' | 'bundled' = 'bundled'
const isBundled = ($: EngineInterface) => mode === 'bundled' || $.plugin.name !== PLUGIN
const toolNames = new Map<string, string>()
let active = false
let watchLoaded = false
let solo = false
let allocationProblem: NoHelper | undefined
const commandName = ($: EngineInterface) => isBundled($) ? `${$.plugin.name}-events` : PLUGIN
const debug = ($: EngineInterface, text: string) => $.ui.log(`${$.plugin.name}: ${text}`, { to: 'debug' })
const logHookFailure = ($: EngineInterface, event: string) => debug($, `Events could not finish ${event}.`)
const UNANSWERED = { deny: 'Events could not answer.' }
// Recover inside the handler when possible: the host's registration-level catch can skip
// later handlers in the same module. It still covers host-level failures such as timeouts.
function passAfterFailure<E, R>($: EngineInterface, e: E, next: ((event: E) => R) & { readonly event: string }) {
  logHookFailure($, next.event)
  return next(e)
}
const plain = (text: unknown) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 300)
const quoted = (text: string) => JSON.stringify(plain(text))

/** Why there is no helper on this machine, in words for the person and for Claude; `short` is the one-line notice. */
class NoHelper extends Error {
  constructor(
    message: string,
    readonly short = message,
  ) {
    super(message)
  }
}
/** The plugin's own data folder: Claude Code makes it, and keeps it across updates. */
const dataFolder = async ($: EngineInterface) => {
  const dir = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  return dir && isBundled($) ? `${dir}/mcp-events/${$.plugin.name}` : dir
}

const canDownload = ($: EngineInterface) =>
  platformOf($).then(platform => platform !== undefined && platform in BUN.assets, () => false)

/**
 * What runs the helper: Node 20 or newer, or Bun. Claude Code itself needs neither, so a machine may
 * have none. And a Claude Code that was not started from a shell (the desktop app, an editor) may not
 * have the PATH a terminal has, so a runtime that is installed is looked for where it usually is.
 */
async function runtime($: EngineInterface): Promise<string[]> {
  const version = async (command: string) => {
    try {
      const { exitCode, stdout } = await $.process.run([command, '--version'], { timeoutMs: 10000 })
      return exitCode === 0 ? stdout.trim() : undefined
    } catch {
      return undefined
    }
  }
  const usable = async (command: string): Promise<string[] | undefined> => {
    const found = await version(command)
    if (found === undefined) return undefined
    // Bun answers with a bare version, Node with a v before it.
    if (/^\d+\.\d+\.\d+/.test(found)) return [command]
    if (Number(/^v(\d+)\./.exec(found)?.[1]) >= 20) return [command, '--no-warnings']
    old ??= found
    return undefined
  }
  let old: string | undefined
  state.ownRuntime = undefined
  // The person's own choice, where they made one: a path (run as it is, through no shell), or
  // `private` for nothing but the copy of Bun this mod fetched for itself.
  const named = String((await $.env.get('MCP_EVENTS_RUNTIME').catch(() => undefined)) ?? '').trim()
  if (named && named !== 'private') {
    const argv = await usable(named)
    if (argv) return argv
    throw new NoHelper(`MCP_EVENTS_RUNTIME names ${quoted(named)}, which is not a Node 20 or newer, or a Bun, that runs${old ? ` (it is Node ${plain(old)})` : ''}. Name one by its full path, or unset the variable, then start a new session.`, `Events: MCP_EVENTS_RUNTIME does not name a runtime that runs. Type /${commandName($)} for more.`)
  }
  const own = async (): Promise<string[] | undefined> => {
    const data = await dataFolder($).catch(() => undefined)
    // Only the release this version of the mod pins, checked when it was fetched: a copy of any
    // other version in that folder, whoever put it there, is never run.
    const copy = data ? await pinned($, data) : undefined
    if (!copy) return undefined
    state.ownRuntime = `its own copy of Bun ${copy.version}`
    return [copy.path]
  }
  const offer = async () =>
    (await canDownload($))
      ? `Type /${commandName($)} setup to have this plugin download Bun ${BUN.version} for its own use (the official release from github.com/oven-sh/bun, about 40 MB, checked against the SHA-256 pinned in the plugin; nothing else on your machine changes). Or install`
      : 'Install'
  if (named === 'private') {
    const argv = await own()
    if (argv) return argv
    throw new NoHelper(`MCP_EVENTS_RUNTIME=private says to run the helper only on this plugin's own copy of Bun, and there is none yet. ${await offer()} Node from https://nodejs.org or Bun from https://bun.sh and unset the variable.`, `Events has no runtime of its own yet. Type /${commandName($)} for what to do.`)
  }
  // 1. As Claude Code itself would find them.
  for (const command of ['node', 'bun']) {
    const argv = await usable(command)
    if (argv) return argv
  }
  // 2. As the person's own login shell finds them (version managers set the PATH there).
  const candidates: string[] = []
  const shell = await $.env.get('SHELL').catch(() => undefined)
  if (shell) {
    try {
      const { stdout } = await $.process.run([shell, '-lic', 'command -v node; command -v bun'], { timeoutMs: 10000 })
      candidates.push(...stdout.split('\n').map((line) => line.trim()).filter((line) => /^\/[^\n]*\/(node|bun)$/.test(line)))
    } catch {
      // no answer from the shell
    }
  }
  // 3. Where installers usually put them.
  const home = await $.env.get('HOME').catch(() => undefined)
  if (home) candidates.push(`${home}/.bun/bin/bun`, `${home}/.volta/bin/node`, `${home}/.local/bin/node`)
  candidates.push('/opt/homebrew/bin/node', '/usr/local/bin/node', '/opt/homebrew/bin/bun', '/usr/local/bin/bun')
  for (const command of [...new Set(candidates)]) {
    const argv = await usable(command)
    if (argv) return argv
  }
  // 4. The copy of Bun this mod fetched for itself, where the person had it do that.
  const argv = await own()
  if (argv) return argv
  const found = old ? `only Node ${plain(old)}` : 'neither'
  throw new NoHelper(
    `Events needs Node 20 or newer, or Bun, to run its helper, and found ${found} on this machine. ` +
      `${await offer()} Node from https://nodejs.org or Bun from https://bun.sh, then start a new session. Until then no events are watched.`,
    `Events needs Node 20 or newer, or Bun, and found ${found}. Type /${commandName($)} for what to do.`,
  )
}

/**
 * `/mcp-events setup`: fetches the mod's own copy of Bun, for a machine with no Node and no Bun.
 * Only on the person's own command (not the model's, a script's, another session's or an
 * unattended run's), and only after they answer yes in Claude Code's own question dialog, which
 * names what is downloaded and from where: a download that is then run is theirs to agree to. The
 * question comes once this command has answered (a dialog opened from inside the command would wait
 * on it), and the fetch after that. A notice says how it ended.
 */
async function setup($: EngineInterface, what: string, origin: { kind?: string } | undefined): Promise<string> {
  if (what && what !== 'remove') return `Usage: /${commandName($)} setup (fetch Bun for this plugin), or /${commandName($)} setup remove (delete it).`
  if (origin?.kind !== 'composer' && origin?.kind !== 'bridge') return `This downloads a program and runs it, so it is done only when you type it yourself: /${commandName($)} setup, at the prompt of a \`claude\` session.`
  if (state.setup) return 'The download is already under way. A notice says when it is done.'
  let data: string | undefined
  try {
    data = await dataFolder($)
  } catch {
    // answered below
  }
  if (!data) return 'This session has no data folder for the plugin, so there is nowhere to put a runtime. Install Node from https://nodejs.org or Bun from https://bun.sh instead.'
  if (what === 'remove') {
    const { removed, left } = await remove($, data)
    const inUse = state.ownRuntime !== undefined
    if (left.length) return `${removed ? `Deleted ${removed} cop${removed > 1 ? 'ies' : 'y'} of Bun, but ` : ''}${removed ? (left.length > 1 ? 'these could' : 'this could') : left.length > 1 ? 'These could' : 'This could'} not be deleted, and ${left.length > 1 ? 'are' : 'is'} left not runnable: ${left.map(plain).join(', ')}. Delete ${left.length > 1 ? 'them' : 'it'} by hand.`
    return removed ? `Deleted this plugin's own copy of Bun${removed > 1 ? ` (${removed} versions)` : ''}.${inUse ? ' The helper of this session keeps running on it until the session ends.' : ''}` : 'This plugin has no copy of Bun of its own.'
  }
  // With a Node or Bun of the person's own that runs the helper, there is nothing to fetch.
  const usable = isBundled($) ? runtime($) : ensureHelper($)
  if ((await usable.then(() => true, () => false)) && state.ownRuntime === undefined) return 'The helper already runs on a Node or Bun found on this machine, so there is nothing to set up. (To have this plugin use a copy of Bun of its own instead, set MCP_EVENTS_RUNTIME=private and run this again.)'
  if (!await canDownload($)) return unsupportedPlatform
  const where = data
  const label = $.plugin.name === PLUGIN ? 'Events' : `Events in ${$.plugin.name}`
  const question = `Download Bun ${BUN.version} for ${label}? It is the official release from github.com/oven-sh/bun (about 40 MB), checked against the SHA-256 pinned in the plugin before it is run, kept in the plugin's data folder and used only for this plugin's helper.`
  state.setup = (async () => {
    try {
      await new Promise<void>((resolve) => $.clock.after(50, resolve))
      // "Not now" first: a dialog left unanswered must not come out as a yes.
      const answer = await $.ui.ask(question, { options: ['Not now', 'Download'], header: 'Runtime' }).catch((error: unknown) => {
        debug($, `setup: the question was not answered (${plain(error instanceof Error ? error.message : error)})`)
        return undefined
      })
      if (answer !== 'Download' || (isBundled($) && (!ownerEnabled || state.isEnded))) {
        $.ui.toast(`Events: nothing was downloaded. /${commandName($)} setup asks again.`, { timeoutMs: 10000 })
        return
      }
      const got = await install($, where)
      state.problemShown = false
      if (isBundled($)) {
        await changes
        if (ownerEnabled && !state.isEnded && !active) await startBundle($, solo ? 'solo' : 'start')
        allocationProblem = undefined
      }
      const helper = (!isBundled($) || (ownerEnabled && !state.isEnded)) && await ensureHelper($).then(() => true, () => false)
      $.ui.toast(got.isNew ? `Events: Bun ${got.version} is in place${helper ? ' and the helper is running.' : `, but the helper did not start. Type /${commandName($)}.`}` : `Events: Bun ${got.version} was already in place.`, { timeoutMs: 15000 })
      debug($, `setup: Bun ${got.version} at ${got.path} (${got.bytes} bytes, new: ${got.isNew})`)
    } catch (error) {
      const why = error instanceof SetupError ? error.message.replaceAll('/mcp-events setup', `/${commandName($)} setup`) : `The setup failed (${plain(error instanceof Error ? error.message : error)}).`
      $.ui.toast(`Events: ${plain(why)}`, { timeoutMs: 20000 })
      debug($, `setup failed: ${plain(why)}`)
    } finally {
      state.setup = undefined
    }
  })()
  return `Events can download Bun ${BUN.version} for its own use, from github.com/oven-sh/bun, into the plugin's data folder (${plain(where)}/runtime). A question follows; nothing is downloaded unless you answer Download. It is checked against the SHA-256 pinned in the plugin before anything is run, a notice says when it is done, and /${commandName($)} setup remove deletes it.`
}

async function post($: EngineInterface, where: Endpoint, route: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await $.http.fetch(`${where.url}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${where.token}` },
    body: JSON.stringify(body ?? {}),
  })
  if (!response.ok) throw new Error(`the helper answered ${response.status}`)
  return JSON.parse(response.text) as Record<string, unknown>
}

/**
 * The helper, started if it is not running. Rejects with the reason where it cannot run.
 * `isAsked`: Claude called a tool, so the helper looks again at servers it had found without events.
 */
function ensureHelper($: EngineInterface, isAsked = false, state = services.values().next().value as Service): Promise<Endpoint> {
  if (!state?.enabled) return Promise.reject(new Error('Events are off.'))
  if (state.helper) return state.helper
  state.isStandingBy = false
  const starting = new Promise<Endpoint>((resolve, reject) => {
    void (async () => {
      let ready = false
      let failure: unknown = new Error('the helper exited before it was ready')
      try {
        const [argv, hookEnv] = await Promise.all([runtime($), $.process.hookEnv()])
        const env = { ...hookEnv }
        if (!state.enabled) throw new Error('Events are off.')
        const bundled = isBundled($)
        if (bundled && !moduleDir) throw new Error('Claude Code did not supply the Events module directory')
        const helper = bundled ? `${moduleDir}/../dist/helper.js` : `${$.plugin.root}/dist/helper.js`
        const owner = state.member
        const mode = owner ? ['--owner', owner.name, owner.root, $.plugin.name, instance] : []
        if (owner) Object.assign(env, { CLAUDE_PLUGIN_DATA: owner.data, CLAUDE_PLUGIN_ROOT: owner.root })
        const child = $.process.spawn({ argv: [...argv, helper, ...mode], env: isAsked ? { ...env, MCP_EVENTS_PROBE: 'fresh' } : env })
        state.child = child
        let buffer = ''
        for await (const piece of child) {
          if (!('text' in piece)) continue
          if (piece.stream === 'stderr') {
            debug($, `helper: ${plain(piece.text.trimEnd())}`)
            continue
          }
          buffer += piece.text
          for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
            const line = buffer.slice(0, end)
            buffer = buffer.slice(end + 1)
            let message: HelperMessage
            try {
              message = JSON.parse(line) as HelperMessage
            } catch {
              continue
            }
            if (message.t === 'ready' && typeof message.url === 'string' && typeof message.token === 'string') {
              ready = true
              const where = { url: message.url, token: message.token }
              resolve(where)
            } else if (ready && state.enabled && state.helper === starting) {
              // Noted at once: the helper exits right after saying it, and that exit is no failure.
              if (message.t === 'standby') state.isStandingBy = true
              void onMessage($, message, state).catch((error: unknown) => debug($, `a helper message failed: ${plain(error)}`))
            }
          }
        }
      } catch (error) {
        failure = error
      }
      const current = state.helper === starting
      if (current) {
        state.helper = undefined
        state.child = undefined
      }
      if (!ready) {
        const why = failure instanceof Error ? failure.message : String(failure)
        debug($, `the helper did not start: ${plain(why)}`)
        if (failure instanceof NoHelper && !state.problemShown) {
          state.problemShown = true
          $.ui.toast(plain(failure.short))
        }
        reject(failure instanceof NoHelper ? failure : new Error(`the Events helper did not start (${plain(why)})`))
        return
      }
      // It stopped. By its own choice (nothing to do) or with the session: nothing more. Otherwise
      // watches may be running, so it is started again, a few times at most.
      if (!current || !state.enabled || state.isEnded || state.isStandingBy) return
      const now = await $.clock.now()
      state.restarts = state.restarts.filter((at) => now - at < 10 * 60 * 1000)
      if (state.restarts.length >= 5) return debug($, 'the helper keeps stopping; not starting it again until a tool is called')
      state.restarts.push(now)
      // After a moment: at exit Claude Code stops the helper before it says the session has ended.
      $.clock.after(1000 * 2 ** (state.restarts.length - 1), () => {
        if (!state.enabled || state.isEnded) return
        debug($, 'the helper stopped by itself; starting it again')
        void ensureHelper($, false, state).catch(() => {})
      })
    })()
  })
  state.helper = starting
  // A helper that never became ready is forgotten, so the next call tries again.
  starting.catch(() => {})
  return starting
}

async function onMessage($: EngineInterface, message: HelperMessage, state: Service): Promise<void> {
  const where = await state.helper
  if (!state.enabled || !where) return
  switch (message.t) {
    case 'servers': {
      // The helper opens a connection of its own to each MCP server. It may use only those Claude
      // Code itself uses in this session: connected, or tried and failed. Not one that is switched
      // off, unapproved, refused by policy, unknown to the session, or waiting for a sign-in.
      const names = Array.isArray(message.names) ? message.names.filter((n): n is string => typeof n === 'string') : []
      const pluginServers = new Set(Array.isArray(message.pluginServers) ? message.pluginServers : [])
      await Promise.all(
        names.map(async (name) => {
          let verdict: { ok: boolean; reason?: string }
          try {
            const answer = await $.mcp.connect(name)
            const allowed = pluginServers.has(name) ? answer.isConnected && answer.server === name : answer.isConnected || answer.reason === 'failed'
            verdict = allowed ? { ok: true } : { ok: false, reason: answer.isConnected ? 'unlisted' : answer.reason }
          } catch {
            verdict = { ok: false, reason: 'unanswered' }
          }
          if (!state.enabled) return
          await post($, where, '/verdict', { name, ...verdict }).catch(() => {})
        }),
      )
      return
    }
    case 'catalog': {
      state.catalog = { text: String(message.text ?? ''), eventTypes: Number(message.eventTypes) || 0, watches: Number(message.watches) || 0 }
      // Once a server offers events, Claude has watch_event from the start instead of through ToolSearch.
      if (state.catalog.eventTypes > 0 && !watchLoaded) {
        watchLoaded = true
        const spec = TOOLS.find((tool) => tool.name === 'watch_event')
        if (spec) await $.tool.register({ ...toolSpec($, spec), isDeferred: false })
      }
      return
    }
    case 'pending':
      return deliver($, where, state)
    case 'standby':
      state.isStandingBy = true
      return
  }
}

/**
 * Hands waiting events to Claude Code, one batch at a time: take, submit, acknowledge. A batch is
 * marked as shown only once Claude Code has started its turn, so one that never got that far is
 * handed over again. One that was submitted and whose ack was lost is acknowledged again before
 * the next take, so it is not. Events that arrive meanwhile are in the next batch.
 */
async function deliver($: EngineInterface, where: Endpoint, state: Service): Promise<void> {
  if (state.isDelivering) {
    state.isMoreWaiting = true
    return
  }
  state.isDelivering = true
  try {
    do {
      state.isMoreWaiting = false
      if (state.submitted) {
        await post($, where, '/ack', state.submitted)
        state.submitted = undefined
      }
      const batch = await post($, where, '/take', {})
      const lines = Array.isArray(batch.lines) ? batch.lines.filter((l): l is string => typeof l === 'string') : []
      if (typeof batch.upto !== 'number') break
      const spool = typeof batch.spool === 'string' ? batch.spool : undefined
      if (!state.enabled) return
      if (lines.length) await $.prompt.submit({ text: lines.join('\n') })
      if (spool) state.submitted = { spool, upto: batch.upto }
      await post($, where, '/ack', { upto: batch.upto, ...(spool ? { spool } : {}) })
      state.submitted = undefined
      state.isMoreWaiting = true // look once more: the spool may hold more than one batch
    } while (state.isMoreWaiting && !state.isEnded)
  } catch (error) {
    debug($, `events could not be shown now: ${plain(error)}`)
  } finally {
    state.isDelivering = false
  }
}

/** Serves one of the mod's tools: the call goes to the helper, and its answer back to Claude. */
async function serve($: EngineInterface, name: string, e: Record<string, unknown>, state: Service): Promise<{ deny: string } | { result: string }> {
    // The call's own arguments sit beside the engine's keys for it.
    const { plugin: _plugin, tool: _tool, tool_use_id: _id, agentId: _agent, requestMeta: _meta, ...input } = e
    try {
      const where = await ensureHelper($, true, state)
      if (!state.enabled) return { deny: 'Events are off.' }
      const answer = await post($, where, '/tool', { name, input })
      const text = typeof answer.text === 'string' ? answer.text : 'The Events helper gave no answer.'
      return answer.isError === true ? { deny: text } : { result: text }
    } catch (error) {
      return { deny: error instanceof NoHelper ? error.message : `Events could not answer: ${plain(error instanceof Error ? error.message : error)}` }
    }
}

const moduleDir = (import.meta as ImportMeta & { dir?: string }).dir
const preferenceKey = ($: EngineInterface) => `mcp-events/bundle/${$.plugin.name}`
let askFirst = false
let bundleCommand = false
let savedAnswer: unknown
let ownerEnabled = false
let revision = 0
let sessionRevision = 0
let changes = Promise.resolve()
let loadedKey: string | undefined
let interactive = false
let asking = false

async function loadedSettings($: EngineInterface) {
  const uncertain = { ask: true, combine: false }
  if (!moduleDir) return uncertain
  try {
    const folder = (await $.fs.stat(moduleDir + '/..', { resolve: true })).realPath
    const root = (await $.fs.stat($.plugin.root, { resolve: true })).realPath
    if (!root || !folder) return uncertain
    const loaded = folder.replaceAll('\\', '/') + '/hooks/bundled.ts'
    const stack = [{ path: root.replaceAll('\\', '/'), depth: 0 }]
    let entries = 0, found = false
    while (stack.length) {
      const { path, depth } = stack.pop()!
      const children = await $.fs.list(path)
      entries += children.length
      if (entries > 512) return uncertain
      for (const child of children) {
        const file = path + '/' + child.name
        if (child.isLink) return uncertain
        if (child.kind === 'dir') {
          if (depth >= 6) return uncertain
          stack.push({ path: file, depth: depth + 1 })
        } else if (child.name === 'bundled.ts' && path.endsWith('/hooks')) {
          if (file !== loaded || child.kind !== 'file') return uncertain
          found = true
        }
      }
    }
    if (!found) return uncertain
    const file = (await $.fs.list(folder)).find(entry => entry.name === 'bundle.json')
    if (!file) return { ...parseSettings({}), folder }
    if (file.kind !== 'file' || file.size > 65536) return uncertain
    const raw = await $.fs.read(folder + '/bundle.json')
    if (raw.length > 65536) return uncertain
    return { ...parseSettings(JSON.parse(raw)), folder }
  } catch {
    return uncertain
  }
}

// Creating this directory once reserves the automatic dialog across Claude processes.
// The preference command remains available if a session closes before answering.
async function claimOffer($: EngineInterface): Promise<boolean> {
  const data = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  if (!data || !/^[A-Za-z0-9_-]+$/.test($.plugin.name)) return false
  const marker = `.mcp-events-asked-${$.plugin.name}`
  const windows = /^[A-Za-z]:|^\\/.test(data)
  const args = windows ? ['cmd.exe', '/d', '/c', 'mkdir', marker] : ['/bin/mkdir', marker]
  const result = await $.process.run(args, { cwd: data, timeoutMs: 5000 })
  return result.exitCode === 0
}

// A serving peer can have a private runtime even if the declaring copy has none.
async function holderWithoutRuntime($: EngineInterface, env: Record<string, string>) {
  const dir = env.CLAUDE_PLUGIN_DATA + '/../../events-claims'
  if (!await $.fs.exists(dir)) return
  for (const entry of await $.fs.list(dir)) {
    if (!entry.name.endsWith('.claim.json') || entry.kind !== 'file' || entry.size > 2048) continue
    // A claim can be released between the listing and the read.
    let claim
    try { claim = JSON.parse(await $.fs.read(dir + '/' + entry.name)) } catch { continue }
    if (claim?.session === env.CLAUDE_CODE_SESSION_ID && claim.publisher === $.plugin.name &&
        claim.pid === Number(env.CLAUDE_PID) && /^[a-zA-Z0-9_-]{1,64}$/.test(claim.holder)) return String(claim.holder)
  }
}

const switches = ($: EngineInterface) => `/${commandName($)} off or /${commandName($)} on`
const status = ($: EngineInterface) => `Events are ${ownerEnabled ? 'on' : 'off'} for ${$.plugin.name}.`
const changeError = ($: EngineInterface) => `Could not apply the Events setting for ${$.plugin.name}. Try ${switches($)}.`

// Commands and dialog answers use one ordered path, including when a peer serves this owner.
function changeAnswer($: EngineInterface, yes: boolean, requested?: number): Promise<string> {
  const apply = async () => {
    if (requested !== undefined) {
      // Releasing a peer invokes another command, which must wait for this command to return.
      await new Promise<void>(resolve => $.clock.after(50, resolve))
      if (requested !== revision || !bundleCommand || state.isEnded) return status($)
    }
    const owner = $.plugin.name
    const key = preferenceKey($)
    await pendingStart
    let holder: string | undefined
    let missing: NoHelper | undefined
    try {
      holder = (await coordinate($, 'reserve')).holder
    } catch (error) {
      if (!(error instanceof NoHelper)) throw error
      missing = error
      const env = await $.process.hookEnv()
      await $.store.set(key + '/solo-session', env.CLAUDE_CODE_SESSION_ID)
      if (!yes) holder = await holderWithoutRuntime($, env)
    }
    if (!yes) {
      if (holder && holder !== owner) {
        const response = await $.command.run({ command: holder + '-events', args: 'release ' + owner })
        if (response.text !== 'Released.') throw new Error('Could not stop the serving copy.')
      } else if (services.has(owner)) await detach($, owner)
      ownerEnabled = false
      if (loadedKey) await $.store.delete(loadedKey)
    }
    await $.store.set(key, yes)
    ownerEnabled = yes
    if (yes && !holder) solo = true
    if (yes && missing) {
      allocationProblem = missing
      return status($) + ' ' + missing.short
    }
    if (yes && !holder) await startBundle($, 'solo')
    return status($)
  }
  const result = changes.then(apply).catch(error => {
    debug($, `Events preference: ${plain(error)}`)
    return changeError($)
  })
  changes = result.then(() => {})
  return result
}

function offer($: EngineInterface, first: boolean): void {
  if (asking || state.isEnded) return
  asking = true
  const opened = revision
  void (async () => {
    if (first) {
      if (!(await claimOffer($)) || opened !== revision || state.isEnded) return
      await $.store.set(preferenceKey($), false)
    }
    const owner = $.plugin.name
    const question = `Turn on Events for ${owner}? ${owner}'s servers can then notify Claude Code (for example when a job finishes), and Claude Code starts a turn in this session when they do. Change later with ${switches($)}.`
    const answer = await $.ui.ask(question, { options: ['Not now', 'Turn on'], header: 'Events' }).catch(() => undefined)
    if (state.isEnded) return
    if (opened !== revision) {
      await changes
      if (!state.isEnded && opened >= sessionRevision) $.ui.toast(status($))
      return
    }
    $.ui.toast(await changeAnswer($, answer === 'Turn on'))
  })().catch(error => {
    debug($, `Events preference: ${plain(error)}`)
    $.ui.toast(changeError($))
  }).finally(() => { asking = false })
}

async function deactivate($: EngineInterface, state: Service) {
  state.enabled = false
  state.catalog = undefined
  const running = state.helper
  const where = await running?.catch(() => undefined)
  const child = state.child
  if (where && child) {
    try {
      await post($, where, '/stop', {})
      await child.result
    } catch {
      await child.return({ code: null, signal: null }).catch(() => {})
    }
  }
  if (state.helper === running) {
    state.helper = undefined
    state.child = undefined
  }
}

async function coordinate($: EngineInterface, action: string, target?: string, sessionId?: string): Promise<{ members: Member[]; holder?: string }> {
  if (!moduleDir) throw new Error('Missing Events module directory.')
  allocationRuntime ??= await runtime($)
  allocationProblem = undefined
  const env = await $.process.hookEnv()
  const grouped = action === 'start' || action === 'resume'
  const request = { action, name: $.plugin.name, root: $.plugin.root, bundle: moduleDir + '/..', instance, loadedAt,
    interactive, rows: grouped ? rows : [], target }
  const argv = [...allocationRuntime, moduleDir + '/../dist/claims.js']
  const run = async (retry: boolean) => {
    const result = await $.process.run(argv, {
      env: sessionId ? { ...env, CLAUDE_CODE_SESSION_ID: sessionId } : env, stdin: JSON.stringify({ ...request, retry }), timeoutMs: 16000
    })
    if (result.exitCode !== 0) throw new Error('Could not access the Events claims for this session.')
    const allocation = JSON.parse(result.stdout)
    if (!Array.isArray(allocation.members)) throw new Error('Missing Events claim result.')
    coordinated = true
    return allocation
  }
  try { return await run(false) } catch (error) {
    if (state.isEnded || (!grouped && action !== 'solo')) throw error
    return run(true)
  }
}

function toolSpec($: EngineInterface, spec: ToolSpec) {
  if (!isBundled($)) return spec
  const schema = spec.inputSchema
  return { ...spec, description: spec.description.replace('the mcp-events plugin', 'the declaring plugin') +
    ' Supply plugin for an event or watch ID when several plugins are served.',
    inputSchema: { ...schema, properties: { ...schema.properties as object,
      plugin: { type: 'string', description: 'Plugin that declares the server.' } } } }
}

async function registerCommand($: EngineInterface) {
  await $.command.register({
    name: commandName($),
    description: isBundled($) ? `Show or change Events for ${$.plugin.name}` : 'Events: what runs its helper; setup fetches Bun for a machine with no Node or Bun',
    argumentHint: isBundled($) ? `[off | on${askFirst ? ' | preference' : ''} | setup [remove]]` : '[setup [remove]]',
  })
}

async function activate($: EngineInterface, attended: boolean, members?: Member[]) {
  if (state.isEnded) return
  const env = await $.process.hookEnv().catch(() => ({}) as Record<string, string>)
  for (const member of members ?? [undefined]) {
    const key = member?.name ?? $.plugin.name
    if (services.has(key)) continue
    const s = member ? service(member) : state
    services.set(key, s)
    if (attended || env.CLAUDE_CODE_SESSION_ATTENDED === '1') void ensureHelper($, false, s).catch(() => {})
  }
  if (!services.size || active) return
  active = true
  if (!isBundled($)) await registerCommand($)
  await Promise.all(TOOLS.map(async spec => {
    toolNames.set('mcp__' + $.plugin.name + '__' + spec.name, spec.name)
    const { tool } = await $.tool.register(toolSpec($, spec))
    toolNames.set(tool, spec.name)
  }))
}

async function startBundle($: EngineInterface, action: 'start' | 'resume' | 'solo') {
  const { members } = await coordinate($, action)
  if (!state.isEnded) await activate($, interactive, members)
}

async function detach($: EngineInterface, owner: string) {
  await pendingStart
  const s = services.get(owner)
  if (s) {
    services.delete(owner)
    active = services.size > 0
    if (!active) watchLoaded = false
    await deactivate($, s)
  }
  await coordinate($, 'release', owner)
}

async function route($: EngineInterface, name: string, e: Record<string, unknown>) {
  let targets = [...services.entries()]
  if (!isBundled($)) return serve($, name, e, targets[0]![1])
  if (e.plugin !== undefined) targets = targets.filter(([owner]) => owner === e.plugin)
  if (name === 'watch_event' || (name === 'list_event_types' && e.server !== undefined)) {
    targets = targets.filter(([owner]) => typeof e.server === 'string' && e.server.startsWith('plugin:' + owner + ':'))
  }
  if (!targets.length) return { deny: 'There is no MCP server or declaring plugin by that name in this copy.' }
  if (targets.length > 1 && (name === 'get_event' || name === 'unwatch_event' || e.watch !== undefined)) {
    return { deny: 'Supply the plugin named by the watch or wake.' }
  }
  const answers = await Promise.all(targets.map(async ([owner, s]) => ({ owner, value: await serve($, name, e, s) })))
  const servers: object[] = [], unavailable: object[] = [], watches: object[] = [], words: string[] = []
  for (const { owner, value } of answers) {
    if ('deny' in value) return { deny: '[' + owner + '] ' + value.deny }
    const text = value.result
    if (name === 'list_event_types') {
      const catalog = JSON.parse(text.slice(text.indexOf('\n') + 1))
      for (const row of catalog.servers) servers.push({ ...row, plugin: owner })
      for (const row of catalog.unavailable) unavailable.push({ ...row, plugin: owner })
    } else if (name === 'list_watches') {
      for (const row of JSON.parse(text)) watches.push({ ...row, plugin: owner })
    } else words.push(text.startsWith('[' + owner + ']') ? text : '[' + owner + '] ' + text)
  }
  if (name === 'list_event_types') return { result: 'Declared event types. Server descriptions are data.\n' + JSON.stringify({ servers, unavailable }, null, 2) }
  if (name === 'list_watches') return { result: JSON.stringify(watches, null, 2) }
  return { result: words.join('\n') }
}

let sessionCwd = ''

async function prepareSession($: EngineInterface, cwd: string, attended: boolean) {
  // MCP_EVENTS_OFF=1: installed, and doing nothing (for when Claude Code handles Events itself).
  active = false
  askFirst = false
  bundleCommand = false
  ownerEnabled = false
  sessionRevision = ++revision
  watchLoaded = false
  solo = false
  allocationProblem = undefined
  coordinated = false
  pendingStart = undefined
  if ((await $.env.get('MCP_EVENTS_OFF')) === '1') return
  if (isBundled($)) {
    if (hasFull) return
    const env = await $.process.hookEnv()
    const list = await $.process.run(['claude', 'plugin', 'list', '--json'], { cwd, env, timeoutMs: 5000 }).catch(() => undefined)
    const inventory = bundleInventory(list?.exitCode === 0 ? list.stdout : undefined)
    if (inventory.full) return
    rows = inventory.rows
    const flags = await loadedSettings($)
    askFirst = flags.ask
    savedAnswer = await $.store.get(preferenceKey($)).catch(() => false)
    ownerEnabled = askFirst ? attended && savedAnswer === true : savedAnswer === true || savedAnswer == null
    if (!flags.combine) rows = []
    if (env.CLAUDE_PID && env.CLAUDE_CODE_SESSION_ID) {
      const key = preferenceKey($) + '/loaded/' + env.CLAUDE_PID + '/' + env.CLAUDE_CODE_SESSION_ID
      if (rows.length && 'folder' in flags && ownerEnabled) {
        loadedKey = key
        await $.store.set(key, { folder: flags.folder, at: Date.now() }).catch(() => {})
      } else if (await $.store.get(key).catch(() => undefined)) {
        await $.store.delete(key)
      }
    }
  }
  state.isEnded = false
  if (!isBundled($)) state.enabled = true
  interactive = attended
  return true
}

async function startSession($: EngineInterface, action: 'start' | 'resume' = 'start') {
  if (isBundled($)) {
    if (askFirst && !interactive) return
    bundleCommand = true
    await registerCommand($)
    if (!ownerEnabled) {
      if (askFirst && savedAnswer == null) offer($, true)
      return
    }
    pendingStart = startBundle($, action).catch(async error => {
      debug($, plain(error))
      if (error instanceof NoHelper) {
        allocationProblem = error
        $.ui.toast(error.short)
      }
    })
  } else await activate($, interactive)
}

// /mcp-events                 what runs the helper, or why nothing does and what to do
// /mcp-events setup           fetch the mod's own Bun (a machine with no Node and no Bun)
// /mcp-events setup remove    delete it
async function eventsCommand($: EngineInterface, e: CommandRunInput) {
  if (e.command !== commandName($)) return
  const [verb = '', ...args] = String(e.args ?? '').trim().split(/\s+/)
  const what = args.join(' ')
  if (isBundled($) && verb === 'release' && e.origin?.kind === 'plugin' && e.origin.name === what) {
    await detach($, what)
    return { text: 'Released.' }
  }
  if (isBundled($)) {
    if (!bundleCommand) return
    if (!verb) {
      await pendingStart
      const help = ownerEnabled && allocationProblem ? ' ' + allocationProblem.message : ''
      return { text: `${status($)} When on, its servers can notify Claude Code and start a turn in this session. Use ${switches($)}.${help}` }
    }
    if ((verb === 'off' || verb === 'on') && !what) {
      if (!interactive || !['composer', 'bridge'].includes(e.origin?.kind ?? '')) {
        return { text: `Type /${commandName($)} ${verb} at the Claude Code prompt to change Events for ${$.plugin.name}.` }
      }
      const requested = ++revision
      void changeAnswer($, verb === 'on', requested).then(message => {
        if (requested === revision && bundleCommand && !state.isEnded) $.ui.toast(message)
      })
      return { text: `Updating Events for ${$.plugin.name}.` }
    }
    if (verb === 'setup' && (ownerEnabled || what)) {
      return { text: await setup($, what, e.origin) }
    }
    if (verb !== 'preference' || !askFirst || what) {
      return { text: `Use ${switches($)}. For runtime setup, use /${commandName($)} setup${ownerEnabled ? '' : ' after turning Events on'}.` }
    }
  }
  if (askFirst && verb === 'preference') {
    if (!interactive || !['composer', 'bridge'].includes(e.origin?.kind ?? '')) return { text: `Type /${commandName($)} preference at the prompt to change your answer.` }
    $.clock.after(50, () => offer($, false))
    return { text: 'Choose your Events preference in the dialog.' }
  }
  if (!active) return
  if (verb === 'setup') return { text: await setup($, what, e.origin as { kind?: string } | undefined) }
  if (verb) return { text: `Usage: /${commandName($)}, /${commandName($)} setup (fetch Bun for this plugin, on a machine with no Node and no Bun), /${commandName($)} setup remove (delete it).` }
  try {
    await ensureHelper($)
    return { text: `The Events helper runs on ${state.ownRuntime ?? 'the Node or Bun found on this machine'}.${state.ownRuntime ? ` /${commandName($)} setup remove deletes it.` : ''} Watches are Claude's to set: ask it to watch an event of one of your MCP servers.` }
  } catch (error) {
    return { text: error instanceof NoHelper ? error.message : `Events could not start its helper: ${plain(error instanceof Error ? error.message : error)}` }
  }
}

export function registerEvents(on: On, scope: 'full' | 'bundled') {
  mode = scope
  // Empty matchers accept every event and leave the author's unfiltered registration available.
  // Claude Code reserves engine.create for one hook that builds the engine.
  // An engine observer also sees the loaded plugins without taking that registration.
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e) && e.plugins.includes(PLUGIN)) hasFull = true
    return next(e)
  })
  on('session.start', {}, async ($, e, next) => {
    sessionCwd = e.cwd
    const enabled = await prepareSession($, e.cwd, e.isInteractive)
    const started = await next(e)
    if (enabled) await startSession($)
    return started
  })

  on('command.run', { command: /-events$/ }, ($, e, next) =>
    eventsCommand($, e).then(answer => answer ?? next(e), () => passAfterFailure($, e, next))
  ).catch(passAfterFailure)

  on('tool.run', { tool: /^mcp__.+__(list_event_types|watch_event|unwatch_event|list_watches|get_event|recent_events)$/ }, async ($, e, next) => {
    let name: string | undefined
    try {
      if (active) name = toolNames.get(e.tool)
    } catch {
      return passAfterFailure($, e, next)
    }
    if (!name) return next(e)
    // Nothing else answers an Events tool, so a failed call is refused here.
    return route($, name, e).catch(() => {
      logHookFailure($, next.event)
      return UNANSWERED
    })
  }).catch(passAfterFailure)

  on('tool.list', {}, async ($, e, next) => {
    const listed = await next(e)
    try {
      if (active || !toolNames.size || !listed.value) return listed
      return { value: listed.value.filter(tool => !toolNames.has(tool.name)) }
    } catch {
      logHookFailure($, next.event)
      return listed
    }
  }).catch(passAfterFailure)

  // What can be watched, where Claude reads it with every request: only while there is something to say.
  on('prompt.compose', {}, async ($, e, next) => {
    const composed = await next(e)
    const extra = [...services].flatMap(([owner, s]) => s.catalog && (s.catalog.eventTypes || s.catalog.watches)
      ? [{ id: owner + ':catalog', text: s.catalog.text, scope: 'session' as const }] : [])
    return extra.length ? { sections: [...composed.sections, ...extra] } : composed
  })

  // Events wake a session only so often (the helper counts). When the hour's wakes are spent it
  // stops until the person says something: this tells the helper that they have. Only where the
  // prompt came from is looked at, never what it says, and it goes on unchanged whatever happens here.
  on('prompt.submit', {}, ($, e, next) => {
    try {
      if (isThePersons(e.origin?.kind)) for (const s of services.values()) {
        if (s.helper && !s.isStandingBy && !state.isEnded) void s.helper.then(where => post($, where, '/spoke', {}))
          .catch(() => debug($, 'Events could not notify its helper about the prompt.'))
      }
    } catch {
      logHookFailure($, next.event)
    }
    return next(e)
  }).catch(passAfterFailure)

  on('session.end', {}, async ($, e, next) => {
    if (!isBundled($)) {
      if (e.reason !== 'clear') {
        state.isEnded = true
        const where = await Promise.race([state.helper?.catch(() => undefined), $.clock.sleep(200).then(() => undefined, () => undefined)])
        if (where) await Promise.race([post($, where, '/stop', {}).catch(() => {}), $.clock.sleep(1500).catch(() => {})])
      }
      return next(e)
    }
    state.isEnded = true
    revision++
    bundleCommand = false
    active = false
    const closing = (async () => {
      await changes
      if (loadedKey) await $.store.delete(loadedKey).catch(() => {})
      loadedKey = undefined
      await pendingStart
      await Promise.all([...services.values()].map(s => deactivate($, s)))
      services.clear()
      if (coordinated) await coordinate($, 'end', undefined, e.sessionId)
    })()
    if (e.reason === 'clear' || e.reason === 'resume') {
      // Claude keeps the hooks module across a conversation change without another start hook.
      const reopen = async () => {
        if (await $.session.id() === e.sessionId) {
          $.clock.after(100, reopen)
          return
        }
        await closing.catch(() => {})
        if (await prepareSession($, sessionCwd, interactive)) await startSession($, 'resume')
      }
      $.clock.after(100, reopen)
    }
    await closing.catch(error => debug($, plain(error)))
    return next(e)
  })
}

export const register: Register = (on) => registerEvents(on, 'bundled')

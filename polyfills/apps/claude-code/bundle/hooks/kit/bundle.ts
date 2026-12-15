import { bundleHost, type BundleHost } from './host'
import type { CommandRunInput, On, PromptComposeSection, SessionEndInput } from 'claude-code'
import { familyOff, bundleInventory, type Family, type InventoryRow } from './policy.js'
import type { BundleLayout } from './layout.ts'
import { loadedSettings } from './discovery'

export type Member = {
  name: string
  root: string
  /** The declaring plugin's Claude data root and the folder of its loaded copy. */
  data: string
  folder: string
}

type Tool = Parameters<BundleHost['tool']['register']>[0]
type Answer = { deny: string } | { result: string }
type MaybePromise<T> = T | Promise<T>

// A generated multi-family module supplies a fresh object at engine creation.
export type StartupInventory = { key?: string; listing?: Promise<string | undefined> }

export type BundleOptions = {
  moduleDir: string | undefined
  layout: BundleLayout
  toolNames: readonly string[]
  questionDetail(owner: string): string
  statusDetail?: string
  runtime?($: BundleHost): Promise<string[]>
  start($: BundleHost, member: Member, attended: boolean, batch: Member[]): MaybePromise<void>
  stop($: BundleHost, member: Member): MaybePromise<void>
  tools($: BundleHost): readonly Tool[]
  refreshDescriptions?: boolean
  call($: BundleHost, name: string, event: Record<string, unknown>): MaybePromise<Answer>
  sections?(): PromptComposeSection[]
  prompt?($: BundleHost, kind: string | undefined): void
  /** Optional caller-specific command and text following the standard usage. */
  command?($: BundleHost, verb: string, args: string, origin: CommandRunInput['origin']): Promise<string | undefined>
  argumentHint?: string
  usage?($: BundleHost): string
  /** A full adapter may reuse the same handlers with its own lifecycle. */
  standalone?: {
    enabled($: BundleHost): boolean
    start($: BundleHost, attended: boolean): Promise<void>
    end($: BundleHost, event: SessionEndInput): Promise<void>
    command($: BundleHost, event: CommandRunInput): Promise<{ text: string } | undefined>
  }
}

export const debug = ($: BundleHost, text: string) => $.ui.log(`${$.plugin.name}: ${text}`, { to: 'debug' })
export const plain = (text: unknown) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 300)

/** A runtime that cannot start can still explain the problem and let its owner save off. */
export class RuntimeUnavailable extends Error {
  readonly short: string
  constructor(message: string, short = message) {
    super(message)
    this.short = short
  }
}

export const memberData = (family: Family, data: string, owner: string) => `${data}/${family.names.data}/${owner}`

export function createBundle(family: Family, options: BundleOptions) {
  for (const role of ['store', 'data', 'claims']) {
    if (!family.names[role]) throw Error(`Missing ${family.label} folder name: ${role}.`)
  }
  const { moduleDir } = options
  const suffix = '-' + family.key
  const commandName = ($: BundleHost) => $.plugin.name + suffix
  const preferenceKey = ($: BundleHost) => family.names.store + '/' + $.plugin.name
  const members = new Map<string, Member>()
  const instance = String(Math.random()).slice(2) + String(Math.random()).slice(2)
  const loadedAt = Date.now()
  let rows: InventoryRow[] = []
  let hasFull = false
  let coordinated = false
  let allocationRuntime: string[] | undefined
  let allocationProblem: RuntimeUnavailable | undefined
  let pendingStart: Promise<void> | undefined
  let startup: StartupInventory | undefined
  let active = false
  let ended = false
  let solo = false
  let sessionCwd = ''
  const toolNames = new Map<string, string>()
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

  // Creating this directory once reserves the automatic dialog across Claude processes.
  // The preference command remains available if a session closes before answering.
  async function claimOffer($: BundleHost): Promise<boolean> {
    const data = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
    if (!data || !/^[A-Za-z0-9_-]+$/.test($.plugin.name)) return false
    const marker = `.${family.full}-asked-${$.plugin.name}`
    const windows = /^[A-Za-z]:|^\\/.test(data)
    const args = windows ? ['cmd.exe', '/d', '/c', 'mkdir', marker] : ['/bin/mkdir', marker]
    const result = await $.process.run(args, { cwd: data, timeoutMs: 5000 })
    return result.exitCode === 0
  }

  // A serving peer can have a private runtime even if the declaring copy has none.
  async function holderWithoutRuntime($: BundleHost, env: Record<string, string>) {
    const dir = env.CLAUDE_PLUGIN_DATA + '/../../../' + family.names.claims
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

  const switches = ($: BundleHost) => `/${commandName($)} off or /${commandName($)} on`
  const status = ($: BundleHost) => `${family.label} are ${ownerEnabled ? 'on' : 'off'} for ${$.plugin.name}.`
  const changeError = ($: BundleHost) => `Could not apply the ${family.label} setting for ${$.plugin.name}. Try ${switches($)}.`

  // Commands and dialog answers use one ordered path, including when a peer serves this owner.
  function changeAnswer($: BundleHost, yes: boolean, requested?: number): Promise<string> {
    const apply = async () => {
      if (requested !== undefined) {
        // Releasing a peer invokes another command, which must wait for this command to return.
        await new Promise<void>(resolve => $.clock.after(50, resolve))
        if (requested !== revision || !bundleCommand || ended) return status($)
      }
      const owner = $.plugin.name
      const key = preferenceKey($)
      await pendingStart
      let holder: string | undefined
      let missing: RuntimeUnavailable | undefined
      try {
        holder = (await coordinate($, 'reserve')).holder
      } catch (error) {
        if (!(error instanceof RuntimeUnavailable)) throw error
        missing = error
        const env = await $.process.hookEnv()
        await $.store.set(key + '/solo-session', env.CLAUDE_CODE_SESSION_ID)
        if (!yes) holder = await holderWithoutRuntime($, env)
      }
      if (!yes) {
        if (holder && holder !== owner) {
          const response = await $.command.run({ command: holder + suffix, args: 'release ' + owner })
          if (response.text !== 'Released.') throw new Error('Could not stop the serving copy.')
        } else if (members.has(owner)) await detach($, owner)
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
      debug($, `${family.label} preference: ${plain(error)}`)
      return changeError($)
    })
    changes = result.then(() => {})
    return result
  }

  function offer($: BundleHost, first: boolean): void {
    if (asking || ended) return
    asking = true
    const opened = revision
    void (async () => {
      if (first) {
        if (!(await claimOffer($)) || opened !== revision || ended) return
        await $.store.set(preferenceKey($), false)
      }
      const owner = $.plugin.name
      const question = first ? `Turn on ${family.label} for ${owner}? ${options.questionDetail(owner)} Change later with ${switches($)}.`
        : `${status($)} ${options.questionDetail(owner)}`
      const answer = await $.ui.ask(question, { options: [first ? 'Not now' : 'Turn off', 'Turn on'], header: family.label }).catch(() => undefined)
      if (ended) return
      if (opened !== revision) {
        await changes
        if (!ended && opened >= sessionRevision) $.ui.toast(status($))
        return
      }
      if (!first && answer !== 'Turn on' && answer !== 'Turn off') return
      $.ui.toast(await changeAnswer($, answer === 'Turn on'))
    })().catch(error => {
      debug($, `${family.label} preference: ${plain(error)}`)
      $.ui.toast(changeError($))
    }).finally(() => { asking = false })
  }

  async function coordinate($: BundleHost, action: string, target?: string, sessionId?: string): Promise<{ members: Member[]; holder?: string }> {
    if (!moduleDir) throw new Error(`Missing ${family.label} module directory.`)
    if (!allocationRuntime) {
      if (options.runtime) allocationRuntime = await options.runtime($)
      else {
        const node = await $.process.run(['node', '--version'], { timeoutMs: 5000 }).catch(() => undefined)
        if (node?.exitCode !== 0 || !(Number(/^v(\d+)\./.exec(node.stdout)?.[1]) >= 20)) {
          throw new RuntimeUnavailable(`${family.label} needs Node 20 or newer to coordinate its bundled copies.`)
        }
        allocationRuntime = ['node']
      }
    }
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
      if (result.exitCode !== 0) throw new Error(`Could not access the ${family.label} claims for this session.`)
      const allocation = JSON.parse(result.stdout)
      if (!Array.isArray(allocation.members)) throw new Error(`Missing ${family.label} claim result.`)
      coordinated = true
      return allocation
    }
    try { return await run(false) } catch (error) {
      if (ended || (!grouped && action !== 'solo')) throw error
      return run(true)
    }
  }

  async function registerTools($: BundleHost) {
    // Claude lists the session's tools while a registration settles and keeps that list until the
    // tools change again. The copy is active from here, so its own filter leaves the new tools in.
    active = !ended
    try {
      await Promise.all(options.tools($).map(async spec => {
        toolNames.set('mcp__' + $.plugin.name + '__' + spec.name, spec.name)
        const { tool } = await $.tool.register(spec)
        toolNames.set(tool, spec.name)
      }))
    } catch (error) {
      active = false
      throw error
    }
    active = !ended
  }

  async function startBundle($: BundleHost, action: 'start' | 'resume' | 'solo') {
    const allocation = await coordinate($, action)
    if (ended) return
    const added = allocation.members.filter(member => !members.has(member.name))
    try {
      for (const member of added) {
        if (ended) return
        members.set(member.name, member)
        await options.start($, member, interactive, added)
      }
      if (!ended && members.size && !active) await registerTools($)
    } catch (error) {
      // Release even the owners the failing start did not reach. A failed stop retains its claim.
      await Promise.all(added.map(async member => {
        if (members.has(member.name)) await options.stop($, member)
        members.delete(member.name)
        await coordinate($, 'release', member.name)
      }))
      throw error
    }
  }

  async function detach($: BundleHost, owner: string) {
    await pendingStart
    const member = members.get(owner)
    if (member) {
      await options.stop($, member)
      members.delete(owner)
      active = members.size > 0
    }
    await coordinate($, 'release', owner)
  }
  async function prepareSession($: BundleHost, cwd: string, attended: boolean) {
    active = false
    askFirst = false
    bundleCommand = false
    ownerEnabled = false
    sessionRevision = ++revision
    solo = false
    allocationProblem = undefined
    coordinated = false
    pendingStart = undefined
    const switches = await Promise.all([family.off, ...(family.offAliases ?? [])].map(async key => [key, await $.env.get(key)]))
    if (familyOff(family, Object.fromEntries(switches))) return
    if (!options.standalone?.enabled($)) {
      if (hasFull) return
      const env = await $.process.hookEnv()
      const key = JSON.stringify([$.plugin.root, cwd, env.CLAUDE_CONFIG_DIR, env.HOME, env.CLAUDE_PID, env.CLAUDE_CODE_SESSION_ID])
      const read = () => $.process.run(['claude', 'plugin', 'list', '--json'], { cwd, env, timeoutMs: 5000 })
        .then(result => result.exitCode === 0 ? result.stdout : undefined, () => undefined)
      // Only the first preparation can share a listing. Resume and preference changes re-read it.
      const shared = startup
      startup = undefined
      if (shared && !shared.key) shared.key = key
      const inventory = bundleInventory(family.full, await (shared?.key === key ? shared.listing ??= read() : read()))
      if (inventory.full) return
      rows = inventory.rows
      const flags = await loadedSettings($, moduleDir, options.layout.entry, family.askDefault)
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
    ended = false
    interactive = attended
    return true
  }

  async function startSession($: BundleHost, action: 'start' | 'resume' = 'start') {
    if (!options.standalone?.enabled($)) {
      if (askFirst && !interactive) return
      bundleCommand = true
      await $.command.register({
        name: commandName($),
        description: `Show or change ${family.label} for ${$.plugin.name}`,
        argumentHint: `[off | on | preference${options.argumentHint ? ' | ' + options.argumentHint : ''}]`,
      })
      if (!ownerEnabled) {
        if (askFirst && savedAnswer == null) offer($, true)
        return
      }
      pendingStart = startBundle($, action).catch(async error => {
        debug($, plain(error))
        if (error instanceof RuntimeUnavailable) {
          allocationProblem = error
          $.ui.toast(error.short)
        }
      })
    } else {
      await options.standalone.start($, interactive)
      await registerTools($)
    }
  }

  async function command($: BundleHost, e: CommandRunInput) {
    if (options.standalone?.enabled($)) return options.standalone.command($, e)
    if (e.command !== commandName($)) return
    const [verb = '', ...args] = String(e.args ?? '').trim().split(/\s+/)
    const what = args.join(' ')
    if (verb === 'release' && e.origin?.kind === 'plugin' && e.origin.name === what) {
      await detach($, what)
      return { text: 'Released.' }
    }
    if (!bundleCommand) return
    if (!verb) {
      await pendingStart
      const help = ownerEnabled && allocationProblem ? ' ' + allocationProblem.message : ''
      return { text: `${status($)}${options.statusDetail ? ' ' + options.statusDetail : ''} Use ${switches($)}.${help}` }
    }
    if ((verb === 'off' || verb === 'on') && !what) {
      if (!interactive || !['composer', 'bridge'].includes(e.origin?.kind ?? '')) {
        return { text: `Type /${commandName($)} ${verb} at the Claude Code prompt to change ${family.label} for ${$.plugin.name}.` }
      }
      const requested = ++revision
      void changeAnswer($, verb === 'on', requested).then(message => {
        if (requested === revision && bundleCommand && !ended) $.ui.toast(message)
      })
      return { text: `Updating ${family.label} for ${$.plugin.name}.` }
    }
    if (options.command) {
      const text = await options.command($, verb, what, e.origin)
      if (text !== undefined) return { text }
    }
    if (verb !== 'preference' || what) {
      return { text: `Use ${switches($)}.${options.usage ? ' ' + options.usage($) : ''}` }
    }
    if (!interactive || !['composer', 'bridge'].includes(e.origin?.kind ?? '')) return { text: `Type /${commandName($)} preference at the prompt to change your answer.` }
    $.clock.after(50, () => offer($, false))
    return { text: `Choose your ${family.label} preference in the dialog.` }
  }

  async function end($: BundleHost, e: SessionEndInput) {
    if (options.standalone?.enabled($)) return options.standalone.end($, e)
    ended = true
    revision++
    bundleCommand = false
    active = false
    const closing = (async () => {
      await changes
      if (loadedKey) await $.store.delete(loadedKey).catch(() => {})
      loadedKey = undefined
      await pendingStart
      await Promise.all([...members.values()].map(member => options.stop($, member)))
      members.clear()
      if (coordinated) await coordinate($, 'end', undefined, e.sessionId)
    })()
    if (e.reason === 'clear' || e.reason === 'resume') {
      // Claude keeps the module and switches conversations without another session.start.
      const reopen = async () => {
        if (await $.session.id() === e.sessionId) {
          $.clock.after(100, reopen)
          return
        }
        await closing
        if (await prepareSession($, sessionCwd, interactive)) await startSession($, 'resume')
      }
      $.clock.after(100, () => reopen().catch(error => debug($, plain(error))))
    }
    await closing.catch(error => debug($, plain(error)))
  }

  return {
    family, options, instance, commandName, toolNames, command, startSession, end,
    get active() { return active },
    get ownerEnabled() { return ownerEnabled },
    get ended() { return ended },
    sessionPlugins(names: readonly string[], inventory?: StartupInventory) { hasFull = names.includes(family.full); startup = inventory },
    prepare($: BundleHost, cwd: string, attended: boolean) {
      sessionCwd = cwd
      return prepareSession($, cwd, attended)
    },
    async retry($: BundleHost) {
      await changes
      if (ownerEnabled && !ended && !active) await startBundle($, solo ? 'solo' : 'start')
      allocationProblem = undefined
    },
  }
}

/** Each installed module creates its own copy and registers these handlers once. */
export function registerBundle(on: On, copy: ReturnType<typeof createBundle>) {
  const { options, family } = copy
  const literal = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const command = new RegExp('-' + literal(family.key) + '$')
  const tool = new RegExp('^mcp__.+__(' + options.toolNames.map(literal).join('|') + ')$')
  const failure = ($: BundleHost, event: string) => debug($, `${family.label} could not finish ${event}.`)
  function passAfterFailure<E, R>($: BundleHost, e: E, next: ((event: E) => R) & { readonly event: string }) {
    failure($, next.event)
    return next(e)
  }

  on('session.start', {}, async ($, e, next) => {
    const enabled = await copy.prepare(bundleHost($), e.cwd, e.isInteractive).catch(() => { failure(bundleHost($), next.event) })
    const started = await next(e)
    if (enabled) await copy.startSession(bundleHost($)).catch(() => failure(bundleHost($), next.event))
    return started
  })
  on('command.run', { command }, ($, e, next) =>
    copy.command(bundleHost($), e).then(answer => answer ?? next(e), () => passAfterFailure(bundleHost($), e, next))
  ).catch(($, e, next) => passAfterFailure(bundleHost($), e, next))
  on('tool.run', { tool }, async ($, e, next) => {
    let name: string | undefined
    try {
      if (copy.active) name = copy.toolNames.get(e.tool)
    } catch {
      return passAfterFailure(bundleHost($), e, next)
    }
    if (!name) return next(e)
    try {
      return await options.call(bundleHost($), name, e)
    } catch {
      failure(bundleHost($), next.event)
      return { deny: family.label + ' could not answer.' }
    }
  }).catch(($, e, next) => passAfterFailure(bundleHost($), e, next))
  on('tool.list', {}, async ($, e, next) => {
    const listed = await next(e)
    try {
      if (!copy.toolNames.size || !listed.value) return listed
      if (!copy.active) return { value: listed.value.filter(tool => !copy.toolNames.has(tool.name)) }
      if (!options.refreshDescriptions) return listed
      const specs = options.tools(bundleHost($))
      return { value: listed.value.flatMap(tool => {
        const own = copy.toolNames.get(tool.name)
        if (!own) return [tool]
        const spec = specs.find(item => item.name === own)
        if (!spec) return []
        return ['description' in tool ? { ...tool, description: spec.description } : tool]
      }) }
    } catch {
      failure(bundleHost($), next.event)
      return listed
    }
  }).catch(($, e, next) => passAfterFailure(bundleHost($), e, next))
  on('prompt.compose', {}, async ($, e, next) => {
    const composed = await next(e)
    const extra = copy.active && options.sections?.()
    return extra && extra.length ? { sections: [...composed.sections, ...extra] } : composed
  })
  on('prompt.submit', {}, ($, e, next) => {
    try {
      if (copy.active) options.prompt?.(bundleHost($), e.origin?.kind)
    } catch {
      failure(bundleHost($), next.event)
    }
    return next(e)
  }).catch(($, e, next) => passAfterFailure(bundleHost($), e, next))
  on('session.end', {}, async ($, e, next) => {
    await copy.end(bundleHost($), e).catch(() => failure(bundleHost($), next.event))
    return next(e)
  })
}

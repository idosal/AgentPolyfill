// offer-polyfill.ts brings AgentPolyfill polyfills with your Pi package.
//
// Copy this file beside your package.json. Add "./offer-polyfill.ts" to
// pi.extensions and name the forms your plugin uses in "agentPolyfill",
// for example "agentPolyfill": ["events"].
//
// At startup, Pi asks once in its own dialog. Install adds Apps, Events,
// Skills, Server Cards and Tasks together and reloads the session. If a
// copy of any of them is present, the module skips the bundle. It installs
// nothing without the Install answer.
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { randomUUID } from 'node:crypto'
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const SOURCE = 'git:github.com/idosal/AgentPolyfill'
const MANUAL = `Run this in a terminal\npi install ${SOURCE}\nThen type /reload in the Pi terminal or restart the RPC client.`
const LOAD_LATER = 'Run /reload in the Pi terminal or restart the RPC client to load it.'
const RELOAD = 'agent-polyfill-reload'
const ENTRY = fileURLToPath(import.meta.url)
const FORMS = ['apps', 'events', 'skills', 'server-cards', 'tasks']
const PACKAGE_NAMES = new Map([
  ['agentpolyfill-pi-apps', 'apps'], ['mcp-events', 'events'], ['mcp-skills', 'skills'],
  ['mcp-server-cards-pi', 'server-cards'], ['mcp-tasks-pi', 'tasks'],
])
const isMissing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
const expand = (path: string) => path.replace(/^~(?=$|[/\\])/, () => homedir())

export default function offerPolyfills(pi: ExtensionAPI) {
  let session: AbortController
  pi.on('session_shutdown', () => session?.abort())
  pi.registerCommand(RELOAD, {
    description: 'Reload Pi extensions after installing AgentPolyfill',
    handler: async (_, ctx) => {
      const ui = ctx.ui
      try { await ctx.reload() }
      catch { ui.notify(`AgentPolyfill is installed. ${LOAD_LATER}`, 'warning') }
    },
  })
  pi.on('session_start', (event, ctx) => {
    if (event.reason !== 'startup' || !ctx.hasUI) return
    session = new AbortController()
    // The session can accept input while the dialog is open.
    void offer(pi, ctx, session.signal).catch(() => {})
  })
}

async function offer(pi: ExtensionAPI, ctx: ExtensionContext, signal: AbortSignal) {
  const manifest = read(join(dirname(ENTRY), 'package.json'))
  if (typeof manifest.name !== 'string' || !manifest.name.trim() || /[\x00-\x1f\x7f-\x9f]/.test(manifest.name)) return
  const wanted = Array.isArray(manifest.agentPolyfill)
    ? [...new Set<string>(manifest.agentPolyfill.filter((s: unknown) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(s) && FORMS.includes(s)))]
    : []
  if (!wanted.length) return

  const agent = resolve(expand(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent')))
  const dir = join(agent, 'agent-polyfill')
  const file = join(dir, 'offered.json')
  const cli = runningCli()
  const previous = remembered(file)
  if (!cli || wanted.every(name => previous.includes(name))) return

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const ticket = await takeTurn(dir, signal)
  try {
    const seen = new Set(remembered(file))
    const fresh = wanted.filter(name => !seen.has(name))
    if (!fresh.length || signal.aborted) return
    const have = await installed(pi, ctx, cli, agent, signal)
    if (!have || signal.aborted) return
    const remember = (forms: string[]) => {
      for (const form of forms) seen.add(form)
      const next = ticket + '.json'
      writeFileSync(next, JSON.stringify([...seen]) + '\n', { mode: 0o600 })
      renameSync(next, file)
    }
    // Even one individually installed form would be duplicated by the bundle.
    if (have.size) {
      const present = fresh.filter(name => have.has(name))
      if (present.length) remember(present)
      return
    }
    const question = `${manifest.name} works with ${fresh.join(', ')} from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project). Install adds all five Pi polyfills together (Apps, Events, Skills, Server Cards and Tasks). Install them?`
    const ui = ctx.ui
    const answer = await ui.select(question, ['Not now', 'Install'], { signal })
    if (signal.aborted) return
    try { remember(fresh) }
    catch { return ui.notify(`Pi could not save your answer. Nothing was installed. ${MANUAL}`, 'warning') }
    if (answer !== 'Install') return ui.notify(`Nothing was installed. ${MANUAL}`, 'info')

    // Someone may have installed a copy while the dialog was open.
    const now = await installed(pi, ctx, cli, agent, signal)
    if (signal.aborted) return
    if (!now) return ui.notify(`Pi could not check installed packages. ${MANUAL}`, 'warning')
    if (now.size) return ui.notify('A polyfill is already installed. Pi skipped the bundle.', 'info')
    try {
      const ran = await pi.exec(process.execPath, [cli, 'install', SOURCE], { cwd: ctx.cwd, timeout: 300_000, signal })
      if (ran.code || ran.killed || ran.truncated) throw Error()
    } catch {
      if (!signal.aborted) ui.notify(`The AgentPolyfill install failed. ${MANUAL}`, 'warning')
      return
    }
    if (signal.aborted) return
    // Pi numbers commands with the same name when several plugins copy this file.
    // Only dispatch a registered extension command. A missing command would become a prompt.
    try {
      const command = pi.getCommands().find(c => c.source === 'extension' && (c.name === RELOAD ||
        (c.name.startsWith(RELOAD + ':') && c.sourceInfo.path === ENTRY)))
      if (command && ctx.isIdle()) {
        ui.notify('AgentPolyfill is installed. Reloading extensions. If loading fails, run /reload in the Pi terminal or restart the RPC client.', 'info')
        pi.sendUserMessage('/' + command.name, { expandPromptTemplates: true })
        return
      }
    } catch { /* the host could not dispatch the reload */ }
    ui.notify(`AgentPolyfill is installed. ${LOAD_LATER}`, 'info')
  } finally {
    rmSync(ticket, { force: true })
  }
}

function remembered(file: string): string[] {
  try {
    const names = read(file)
    if (!Array.isArray(names) || !names.every(n => typeof n === 'string')) throw Error('Invalid offer history')
    return names
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

/** One dialog or install at a time across packages and Pi processes sharing the same settings. */
async function takeTurn(dir: string, signal: AbortSignal): Promise<string> {
  const name = `pending-${process.pid}-${randomUUID()}`
  const ticket = join(dir, name)
  for (;;) {
    signal.throwIfAborted()
    writeFileSync(ticket, '', { flag: 'wx', mode: 0o600 })
    try {
      const busy = readdirSync(dir).some(other => {
        const pid = /^pending-(\d+)-/.exec(other)?.[1]
        if (!pid || other === name) return false
        try { process.kill(Number(pid), 0); return true }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return true
          rmSync(join(dir, other), { force: true })
          return false
        }
      })
      if (!busy) return ticket
    } catch (error) {
      rmSync(ticket, { force: true })
      throw error
    }
    rmSync(ticket, { force: true })
    await delay(150 + Math.random() * 200, undefined, { signal, ref: false })
  }
}

/** Only invoke the Pi executable that launched this process. */
function runningCli(): string | undefined {
  if (!process.argv[1]) return
  const cli = realpathSync(process.argv[1])
  if (basename(cli) !== 'cli.js') return
  for (let dir = dirname(cli); dirname(dir) !== dir; dir = dirname(dir)) {
    try {
      const pkg = read(join(dir, 'package.json'))
      if (pkg.name === '@earendil-works/pi-coding-agent' && realpathSync(resolve(dir, pkg.bin.pi)) === cli) return cli
    } catch (error) { if (!isMissing(error)) return }
  }
}

function identity(name: unknown): string[] {
  if (typeof name !== 'string') return []
  const id = name.replace(/^@[^/]+\//, '')
  if (id === 'agent-polyfill') return [...FORMS]
  const form = PACKAGE_NAMES.get(id)
  return form ? [form] : []
}

/** The files and extension folders Pi discovers inside an extensions directory. */
function extensionPaths(dir: string): string[] {
  return readdirSync(dir).filter(name => !name.startsWith('.') && name !== 'node_modules').map(name => join(dir, name))
    .filter(path => /\.[jt]s$/.test(path) || ['package.json', 'index.ts', 'index.js'].some(file => existsSync(join(path, file))))
}

function paths(base: string, entry: string): string[] {
  return /[*?]/.test(entry) ? globSync(entry, { cwd: base }).map(path => resolve(base, path)) : [resolve(base, entry)]
}

/** Match package identities and the published Pi entry points, including through symlinks. */
function formsAt(path: string, inspectEntries = true): string[] {
  const actual = realpathSync(path)
  const match = /\/polyfills\/(apps|events|skills|server-cards|tasks)\/pi(?:\/extension)?(?:\/dist)?(?:\/index\.[jt]s)?$/.exec(actual.split(sep).join('/'))
  if (match) return [match[1]]
  const directory = statSync(actual).isDirectory()
  for (let dir = directory ? actual : dirname(actual); ; dir = dirname(dir)) {
    let pkg
    try { pkg = read(join(dir, 'package.json')) }
    catch (error) { if (!isMissing(error)) throw error }
    if (pkg) {
      if (typeof pkg.name !== 'string') throw Error('Unknown package identity')
      const found = identity(pkg.name)
      // A filtered package still owns every extension it declares, including bundled copies.
      if (directory && inspectEntries && !found.length) {
        const entries = pkg.pi?.extensions ?? (existsSync(join(dir, 'extensions')) ? ['./extensions'] : [])
        for (const entry of entries) {
          if (/^[!+-]/.test(entry)) continue
          for (const path of paths(dir, entry)) {
            if (statSync(path).isDirectory() && !existsSync(join(path, 'package.json'))) {
              for (const child of extensionPaths(path)) found.push(...formsAt(child, false))
            } else found.push(...formsAt(path, false))
          }
        }
      }
      return found
    }
    if ((directory && inspectEntries) || dirname(dir) === dir) throw Error('Unknown package identity')
  }
}

/** A complete Pi 1.6 package listing. Unknown or unresolved rows leave the offer for another session. */
function listed(output: string): { source: string; path?: string }[] | undefined {
  const rows: { source: string; path?: string }[] = []
  const lines = stripVTControlCharacters(output).replace(/\r\n/g, '\n').trimEnd().split('\n')
  if (lines.length === 1 && lines[0] === 'No packages installed.') return []
  let section = ''
  let row: (typeof rows)[number] | undefined
  for (const line of lines) {
    if (!line) continue
    if (line === 'User packages:' || line === 'Project packages:') {
      if (section && (!row || section === 'Project packages:' || line === section)) return
      section = line
      row = undefined
      continue
    }
    if (section && /^  \S/.test(line)) {
      row = { source: line.slice(2).replace(/ \(filtered\)$/, '') }
      rows.push(row)
    } else if (row && !row.path && line.startsWith('    ') && isAbsolute(line.slice(4))) row.path = line.slice(4)
    else return
  }
  return row ? rows : undefined
}

async function installed(pi: ExtensionAPI, ctx: ExtensionContext, cli: string, agent: string, signal: AbortSignal) {
  try {
    // Pass the current trust decision through. A second Pi must not ask for trust or omit a trusted project.
    const ran = await pi.exec(process.execPath, [cli, 'list', ctx.isProjectTrusted() ? '--approve' : '--no-approve'],
      { cwd: ctx.cwd, timeout: 15_000, maxBuffer: 1024 * 1024, signal })
    if (ran.code || ran.killed || ran.truncated || ran.stderr.trim() || signal.aborted) return
    const rows = listed(ran.stdout)
    if (!rows) return
    const settings = pi.getSettings()
    for (const entry of settings.packages ?? []) {
      if (!rows.some(row => row.source === (typeof entry === 'string' ? entry : entry.source))) return
    }
    const have = new Set<string>()
    const add = (forms: string[]) => { for (const form of forms) have.add(form) }
    for (const { source, path } of rows) {
      if (/^(?:git:)?(?:https?:\/\/|ssh:\/\/(?:git@)?|git@)?github\.com[/:]idosal\/AgentPolyfill(?:\.git)?\/?(?:@[^\s]+)?$/i.test(source)) add(FORMS)
      else if (path) add(formsAt(path))
      else return
    }
    const commands = pi.getCommands().filter(command => command.source === 'extension')
    const loaded = new Set([...pi.getAllTools(), ...commands].map(item => item.sourceInfo.path))
    for (const path of loaded) if (isAbsolute(path)) add(formsAt(path))
    // Resource filters also apply to direct extension paths outside the package list.
    for (const base of [agent, join(ctx.cwd, '.pi')]) {
      let config
      try { config = read(join(base, 'settings.json')) }
      catch (error) { if (!isMissing(error)) throw error }
      if (base !== agent && !ctx.isProjectTrusted() && config?.packages?.length) return
      for (const entry of config?.extensions ?? []) {
        const path = entry.replace(/^[-!+]/, '')
        if (path.startsWith('builtin:')) continue
        for (const file of paths(base, expand(path))) add(formsAt(file))
      }
      const extensions = join(base, 'extensions')
      if (existsSync(extensions)) for (const path of extensionPaths(extensions)) add(formsAt(path))
    }
    return have
  } catch { return undefined }
}

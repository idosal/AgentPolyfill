// offer-polyfill.ts: bring AgentPolyfill polyfills with your Claude Code plugin.
//
// Copy this file into your plugin's hooks/ folder and name it in
// hooks/hooks.json:
//
//   { "modules": ["./offer-polyfill.ts"] }
//
// It takes the polyfills from your plugin.json: each entry of
// "optionalDependencies" in the agent-polyfill marketplace, such as
// "mcp-events@agent-polyfill". In the first session with a person at the prompt
// where one of them is not installed, it asks once, in Claude Code's own
// question dialog, whether to install it. On Install it adds the AgentPolyfill
// marketplace, installs the polyfill and reloads plugins. It installs nothing
// without that answer.
//
// A plugin with a hooks module of its own calls it from there instead:
//
//   import { offerPolyfills } from './offer-polyfill'
//   export const register: Register = (on) => {
//     offerPolyfills(on)
//     // ...your own hooks
//   }
//
// Guide: https://agentpolyfill.com/guide/plugin-authors
// Apache-2.0, https://github.com/idosal/AgentPolyfill

import type { EngineInterface, On, Register } from 'claude-code'

const MARKETPLACE = 'agent-polyfill'
const REPOSITORY = 'idosal/AgentPolyfill'
const HOMEPAGE = 'github.com/idosal/AgentPolyfill'
const INSTALL = 'Install'
// First, so that a dialog answered without reading does not come out as a yes.
const NOT_NOW = 'Not now'
/** How long one `claude plugin` command may take: adding the marketplace downloads it. */
const TIMEOUT_MS = 5 * 60 * 1000

type Ran = { ok: boolean; stdout: string; stderr: string }

/** Adds the offer to a hooks module. */
export function offerPolyfills(on: On): void {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Not awaited: the session does not wait for the answer. An unattended run has no one to ask.
    if (e.isInteractive) void offer($).catch((error: unknown) => $.ui.log(`offer-polyfill: ${plain(error)}`, { to: 'debug' }))
    return started
  })
}

export const register: Register = (on) => offerPolyfills(on)

async function offer($: EngineInterface): Promise<void> {
  const fresh: string[] = []
  for (const name of await polyfills($)) if (!(await $.store.get(key(name)))) fresh.push(name)
  if (!fresh.length) return

  // With no way to tell what is installed, ask nothing and look again next session.
  const have = await installed($)
  if (!have) return
  // A copy from any marketplace counts, so that a second one is never offered.
  const missing = fresh.filter((name) => !have.ids.some((id) => id.startsWith(`${name}@`)))
  for (const name of fresh) if (!missing.includes(name)) await $.store.set(key(name), true)
  if (!missing.length) return

  const many = missing.length > 1
  const what = many ? `the ${series(missing)} plugins` : `the ${missing[0]} plugin`
  const question = `${$.plugin.name} works with ${what} from AgentPolyfill (${HOMEPAGE}, an independent community project), which ${many ? 'are' : 'is'} not installed. Install ${many ? 'them' : 'it'}?`
  const answer = await $.ui.ask(question, { options: [NOT_NOW, INSTALL], header: 'Plugin' }).catch(() => undefined)
  // Asked once, whatever the answer.
  for (const name of missing) await $.store.set(key(name), true)
  const typed = missing.map((name) => `/plugin install ${name} --marketplace ${REPOSITORY}`).join(', then ')
  if (answer !== INSTALL) {
    $.ui.toast(`Nothing was installed. To add ${many ? 'them' : 'it'} later: ${typed}`, { timeoutMs: 15000 })
    return
  }

  const failed = (why: string) => $.ui.toast(`${series(missing)} ${many ? 'were' : 'was'} not installed: ${why} To install ${many ? 'them' : 'it'} yourself: ${typed}`, { timeoutMs: 30000 })
  if (!have.hasCommand) return failed('the claude command could not be run.')
  $.ui.toast(`Installing ${series(missing)} from AgentPolyfill.`, { timeoutMs: 15000 })
  const known = await claude($, 'plugin', 'marketplace', 'list', '--json')
  if (!names(known, 'name').includes(MARKETPLACE)) {
    const added = await claude($, 'plugin', 'marketplace', 'add', REPOSITORY)
    if (!added?.ok) return failed(reason(added))
  }
  for (const name of missing) {
    const ran = await claude($, 'plugin', 'install', `${name}@${MARKETPLACE}`)
    if (!ran?.ok) return failed(reason(ran))
  }
  const loaded = await $.command.run({ command: 'reload-plugins', args: '' }).then(
    () => true,
    () => false,
  )
  $.ui.toast(`${series(missing)} ${many ? 'are' : 'is'} installed${loaded ? ' and loaded.' : '. Run /reload-plugins to load ' + (many ? 'them.' : 'it.')}`, { timeoutMs: 15000 })
}

/** The polyfills the plugin's manifest names: optional dependencies in this project's marketplace. */
async function polyfills($: EngineInterface): Promise<string[]> {
  let entries: unknown
  try {
    entries = (JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)) as { optionalDependencies?: unknown }).optionalDependencies
  } catch {
    return []
  }
  const found = new Set<string>()
  for (const entry of Array.isArray(entries) ? entries : []) {
    const at = typeof entry === 'string' ? entry.lastIndexOf('@') : -1
    const { name, marketplace } = typeof entry === 'string' ? { name: entry.slice(0, Math.max(at, 0)), marketplace: entry.slice(at + 1) } : ((entry ?? {}) as { name?: unknown; marketplace?: unknown })
    // A name that is not a plugin name never reaches a command.
    if (marketplace === MARKETPLACE && typeof name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(name)) found.add(name)
  }
  return [...found]
}

/**
 * The ids of the installed plugins, turned off or not: from the claude command's
 * listing or, where the command cannot be run, the registry Claude Code keeps.
 */
async function installed($: EngineInterface): Promise<{ ids: string[]; hasCommand: boolean } | undefined> {
  const listed = await claude($, 'plugin', 'list', '--json')
  if (listed?.ok) return { ids: names(listed, 'id'), hasCommand: true }
  try {
    const folder = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${(await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))}/.claude`
    const registry = JSON.parse(await $.fs.read(`${folder}/plugins/installed_plugins.json`)) as { plugins?: Record<string, unknown> }
    return { ids: Object.keys(registry.plugins ?? {}), hasCommand: false }
  } catch {
    return undefined
  }
}

/** Runs `claude` with these arguments; undefined where it cannot be started. */
async function claude($: EngineInterface, ...args: string[]): Promise<Ran | undefined> {
  try {
    const { exitCode, stdout, stderr } = await $.process.run(['claude', ...args], { timeoutMs: TIMEOUT_MS })
    return { ok: exitCode === 0, stdout, stderr }
  } catch {
    return undefined
  }
}

/** One field of each row of a `--json` listing. */
function names(ran: Ran | undefined, field: string): string[] {
  try {
    const rows: unknown = JSON.parse(ran?.ok ? ran.stdout : '[]')
    return (Array.isArray(rows) ? rows : []).map((row) => (row as Record<string, unknown>)?.[field]).filter((value): value is string => typeof value === 'string')
  } catch {
    return []
  }
}

const key = (name: string) => `offer-polyfill/${name}`
const series = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : String(items[0]))
/** One short line of a command's error, without control characters. */
const reason = (ran: Ran | undefined) => (ran ? `${plain(ran.stderr || ran.stdout).slice(0, 200) || 'the command failed'}.`.replace(/\.+$/, '.') : 'the claude command could not be run.')
const plain = (text: unknown) =>
  String(text instanceof Error ? text.message : text)
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim()

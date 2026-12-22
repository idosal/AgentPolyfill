import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allocate, askServerOwner, copilotHome, installedPlugins, inventory, localLock, sharedClaims, startedByClaudeCode, type Member } from '../../../events/copilot/src/bundle-kit/index.ts'
import { choice } from '../../../events/copilot/src/bundle-kit/choice.ts'
import { LookupFailure, pluginListFailure, warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts'
import { guidesSession, printSessionContext } from '../../../events/copilot/src/bundle-kit/session-context.ts'
import { familyOff } from '../../../events/core/src/bundle/family.ts'
import { readList } from '../../../events/core/src/bundle/settings.ts'
import { isMain } from '../../../server-cards/codex/src/host'
import { serve, type Tool } from '../../../server-cards/codex/src/mcp'
import { copilotCandidates, SAFE_NAME } from '../../../server-cards/copilot/src/copilot'
import { useCopilotHost } from '../../../server-cards/copilot/src/host'
import { mergeScopes, prepareScopedSearch, scopedTools, type ScopedOptions } from '../../codex/src/scoped/tools'
import { originValues } from '../../claude-code/mod/hooks/scoped/lists'
import { version } from '../package.json'
import { ard } from './ard-family'
import { serveCopy } from './bundle-server'

export { ard }

function members(home: string, folder?: string, atLaunch = false) {
  const env = /^(true|on|yes)$/i.test(process.env[ard.off] ?? '') ? { [ard.off]: '1' } : process.env
  if (familyOff(ard, env)) return []
  const [cli] = process.platform === 'win32' ? [] : copilotCandidates()
  if (!cli && process.platform !== 'win32') throw pluginListFailure()
  return inventory(ard, installedPlugins(cli ? [cli] : undefined), home, folder, atLaunch).map(member => member.ask ? member : {
    // ARD fixes ask for every participant, even if its author edits bundle.json by hand.
    ...member, ask: true, permitted: choice(ard, home, member.key) === 'on',
  })
}

function scopes(owners: Member[]) {
  return mergeScopes(owners.map(({ folder }) => {
    const file = join(folder, 'bundle.json')
    return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
  }))
}

const quote = (value: string) => process.platform === 'win32'
  ? "'" + value.replace(/['\u2018-\u201b]/gu, ch => "'" + ch) + "'"
  : "'" + value.replaceAll("'", "'\"'\"'") + "'"

const addCommand: ScopedOptions['addCommand'] = plan => {
  if (!SAFE_NAME.test(plan.name) || !/^https?:\/\//.test(plan.url) || !['http', 'sse'].includes(plan.transport)) return
  const names = plan.headers.map(h => h.name.toLowerCase())
  if (new Set(names).size !== names.length) return
  return ['copilot mcp add', '--transport=' + plan.transport,
    ...plan.headers.map(h => quote('--header=' + h.name + ': ' + h.value)), quote(plan.name), quote(plan.url)].join(' ')
}

const toolsFor = (owners: Member[]) => scopedTools({ hostName: 'Copilot', addCommand, ...scopes(owners) })

const NAMED = 8
const named = (values: readonly string[]) =>
  values.slice(0, NAMED).join(', ') + (values.length > NAMED ? ` and ${values.length - NAMED} more` : '')

/** Copilot shows the model tool names only, so the session-start guidance names the sites and registries itself. */
export function ardGuidance(origins: readonly string[], registries: readonly string[]) {
  const steps = []
  if (origins.length) {
    steps.push('To check the agent directory (Agentic Resource Discovery: /.well-known/ard.json and rel="ard" links) of ' +
      named(origins) + ', use the ard_copy_discover tool.')
  }
  if (registries.length) {
    steps.push(`To search ${registries.length === 1 ? 'the registry' : 'the registries'} ${named(registries)}, use the ard_copy_search tool.`)
  }
  if (steps.length) return steps.join(' ') + " Don't fetch them with web_fetch, curl or a browser."
}

/** The plugin's sessionStart hook: guidance while the copy serves this session or can still ask to. */
function sessionContext() {
  printSessionContext(() => {
    const folder = realpathSync(dirname(fileURLToPath(import.meta.url)))
    const home = copilotHome()
    const self = members(home, folder).find(m => m.folder === folder)
    if (!guidesSession(ard, home, self)) return
    const { origins, registries } = scopes([self])
    return ardGuidance(originValues(origins), registries)
  })
}

async function openCopy(self: Member, available: Member[], home: string, listing: () => Member[]) {
  if (!self.permitted) return
  const session = JSON.stringify([process.ppid, process.env.COPILOT_AGENT_SESSION_ID])
  const store = sharedClaims(ard, home, session, self.owner)
  const starting = 'starting:' + process.pid
  const claims = await store?.take(starting).catch(() => false) ? store : undefined
  const held = new Map<Member, () => void>()
  const reserved = new Set<string>()
  const release = async () => {
    for (const unlock of held.values()) unlock()
    held.clear()
    await Promise.allSettled([...reserved].map(key => claims?.release(key)))
    reserved.clear()
  }
  function currentOwners() {
    const now = listing()
    const current = (m: Member) => now.find(n => n.key === m.key && n.folder === m.folder && n.permitted)
    const leader = current(self)
    if (!leader) return []
    return [...held.keys()].filter(m => m === self || leader.combine && current(m)?.combine)
  }

  try {
    const targets = claims ? await allocate(self, available, claims) : [self]
    for (const member of targets) reserved.add('owner:' + member.owner)
    for (const member of targets) {
      const key = 'owner:' + member.owner
      const unlock = localLock(ard, home, session, key)
      if (unlock) held.set(member, unlock)
      else {
        await claims?.release(key)
        reserved.delete(key)
      }
    }
    if (!held.has(self)) { await release(); return }
    const tools = toolsFor([...held.keys()]).map((tool): Tool => ({
      ...tool,
      async run(args, ctx) {
        const active = toolsFor(currentOwners()).find(t => t.name === tool.name)
        if (!active) return { text: 'ARD access ended.', isError: true }
        return active.run(args, { ...ctx, elicit: async (message, schema) => {
          const answer = await ctx.elicit(message, schema)
          if (answer.action === 'accept') {
            // A delayed grant applies only while the same destinations are still permitted.
            const plan = prepareScopedSearch(args, scopes(currentOwners()).registries)
            if ('refuse' in plan || plan.question !== message) return { action: 'cancel' }
          }
          return answer
        } })
      },
    }))
    return { tools, release }
  } catch (error) { await release(); throw error }
  finally { await claims?.release(starting) }
}

async function start() {
  // In a plugin for both hosts, Claude Code has a copy of its own.
  if (startedByClaudeCode()) return serve({ name: ard.marker, version, tools: [] })
  useCopilotHost()
  const folder = realpathSync(dirname(fileURLToPath(import.meta.url)))
  const home = copilotHome()
  const listing = () => members(home, folder)
  const available = process.argv[2] === '--bundled' ? members(home, folder, true) : []
  const owner = available.find(m => m.folder === folder)
  if (!owner) {
    serve({ name: ard.marker, version, tools: [] })
    return
  }
  // Reserve at launch, even if Copilot requests the follower's tools first.
  const active = owner.permitted ? await openCopy(owner, available, home, listing) : undefined
  await serveCopy(owner.owner + '-ard', version, active, async (select, tell) => {
    if (owner.permitted) return
    const sameOwner = (m: Member) => m.key === owner.key && m.folder === folder
    const granted = await askServerOwner({ family: ard, home, owner, select, tell,
      detail: 'You can look up listed domains and approve each search before its words go to the listed registries.',
      current: () => listing().some(m => sameOwner(m) && m.ask && !m.permitted),
    })
    if (!granted) return
    const current = listing()
    const self = current.find(sameOwner)
    if (self) return openCopy(self, current, home, listing)
  })
}

if (isMain(import.meta.url) && process.argv[2] === '--session-context') sessionContext()
else if (isMain(import.meta.url)) {
  try { await start() }
  catch (e) {
    const why = (e instanceof LookupFailure ? e : pluginListFailure()).message
    warn(why)
    await serveCopy(ard.marker, version, undefined, async (_select, tell) => { tell(why); return undefined })
  }
}

import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allocate, askServerOwner, copilotHome, inventory, localLock, sharedClaims, startedByClaudeCode, type Member } from '../../../events/copilot/src/bundle-kit/index.ts'
import { LookupFailure, pluginListFailure, warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts'
import { guidesSession, printSessionContext } from '../../../events/copilot/src/bundle-kit/session-context.ts'
import { readList } from '../../../events/core/src/bundle/settings.ts'
import { familyOff } from '../../../events/core/src/bundle/family.ts'
import { listedOrigins, mergeOrigins } from '../../claude-code/mod/hooks/scoped/describe'
import { isMain } from '../../codex/src/host'
import { serve, type Tool } from '../../codex/src/mcp'
import { version } from '../package.json'
import { cards } from './cards-family'
import { serveCopy } from './bundle-server'
import { cardTools } from './card-tools'
import { installedPlugins } from './installed'

export { cardTools, cards, installedPlugins }

function members(home: string, folder?: string, atLaunch = false) {
  const value = process.env[cards.off]
  const env = /^(true|on|yes)$/i.test(value ?? '') ? { [cards.off]: '1' } : process.env
  return familyOff(cards, env) ? [] : inventory(cards, installedPlugins(), home, folder, atLaunch)
}

export async function openCopy(folder: string, home: string, listing = () => members(home, folder), available = listing()) {
  const self = available.find(member => member.folder === folder && member.permitted)
  if (!self) return
  // A host process may serve more than one Copilot session.
  const session = JSON.stringify([process.ppid, process.env.COPILOT_AGENT_SESSION_ID])
  const store = sharedClaims(cards, home, session, self.owner)
  const starting = 'starting:' + process.pid
  const claims = await store?.take(starting).catch(() => false) ? store : undefined
  const reserved = new Set<string>()
  const held = new Map<Member, () => void>()
  const release = async () => {
    for (const [member, unlock] of held) {
      held.delete(member)
      unlock()
    }
    await Promise.allSettled([...reserved].map(key => claims?.release(key)))
    reserved.clear()
  }

  try {
    const targets = claims ? await allocate(self, available, claims) : [self]
    for (const member of targets) reserved.add('owner:' + member.owner)
    for (const member of targets) {
      const key = 'owner:' + member.owner
      const unlock = localLock(cards, home, session, key)
      if (unlock) held.set(member, unlock)
      else {
        await claims?.release(key)
        reserved.delete(key)
      }
    }
    if (!held.has(self)) { await release(); return }
    const [tool] = cardTools([...held.keys()])
    const tools: Tool[] = tool ? [{
      ...tool,
      async run(args, ctx) {
        let current
        try { current = listing() }
        catch (e) {
          if (!(e instanceof LookupFailure)) throw e
          warn(e.message)
          return { text: e.message, isError: true }
        }
        const stillHere = (m: Member) => current.find(c => c.key === m.key && c.folder === m.folder && c.permitted)
        const leader = stillHere(self)
        const owners = leader ? [...held.keys()].filter(m => {
          const now = stillHere(m)
          return now && (m === self || leader.combine && now.combine)
        }) : []
        const [permitted] = cardTools(owners)
        return permitted ? permitted.run(args, ctx) : { text: 'Server Cards access ended.', isError: true }
      },
    }] : []
    return { name: self.owner + '-cards', tools, release }
  } catch (error) {
    await release()
    throw error
  } finally { await claims?.release(starting) }
}

const NAMED = 8

/** Copilot shows the model tool names only, so the session-start guidance names the sites itself. */
export function cardsGuidance(origins: readonly string[]) {
  if (!origins.length) return
  const more = origins.length > NAMED ? ` and ${origins.length - NAMED} more` : ''
  return `To find the MCP servers in the server catalog (/.well-known/ai-catalog.json) and Server Cards of ${origins.slice(0, NAMED).join(', ')}${more}, ` +
    "or how to add them, use the cards_discover_mcp_servers tool. Don't fetch them with web_fetch, curl or a browser."
}

/** The plugin's sessionStart hook: guidance while the copy serves this session or can still ask to. */
function sessionContext() {
  printSessionContext(() => {
    const folder = realpathSync(dirname(fileURLToPath(import.meta.url)))
    const home = copilotHome()
    const self = members(home, folder).find(member => member.folder === folder)
    if (!guidesSession(cards, home, self)) return
    return cardsGuidance(listedOrigins(mergeOrigins([readList(join(self.folder, 'bundle.json'), 'origins', 64)])))
  })
}

async function start() {
  // In a plugin for both hosts, Claude Code has a copy of its own.
  if (startedByClaudeCode()) return serve({ name: cards.marker, version, tools: [] })
  const folder = realpathSync(dirname(fileURLToPath(import.meta.url)))
  const home = copilotHome()
  const listing = () => members(home, folder)
  // Each server reserves its owners at startup, even when Copilot lists its follower's tools first.
  const available = process.argv[2] === '--bundled' ? members(home, folder, true) : []
  const owner = available.find(member => member.folder === folder)
  const active = owner?.permitted ? await openCopy(folder, home, listing, available) : undefined
  if (owner && !owner.permitted) {
    return serveCopy(owner.owner + '-cards', version, async (select, tell) => {
      const granted = await askServerOwner({ family: cards, home, owner, select, tell,
        current: () => listing().some(m => m.key === owner.key && m.folder === folder && m.ask) })
      if (granted) return openCopy(folder, home, listing)
    })
  }
  if (active) process.stdin.once('end', () => { void active.release().catch(() => {}) })
  serve({ name: active?.name ?? cards.marker, version, tools: active?.tools ?? [] })
}

if (isMain(import.meta.url) && process.argv[2] === '--session-context') sessionContext()
else if (isMain(import.meta.url)) {
  try { await start() }
  catch (e) {
    const why = (e instanceof LookupFailure ? e : pluginListFailure()).message
    warn(why)
    await serveCopy(cards.marker, version, async (_select, tell) => { tell(why); return undefined })
  }
}

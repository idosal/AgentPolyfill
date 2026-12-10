import { join } from 'node:path'
import { bundleHost } from '../../../events/antigravity/src/bundle-host'
import type { OwnerScope, Service, Tool } from '../../../events/antigravity/src/bundle-kit/index'
import { readList } from '../../../events/core/src/bundle/settings'
import { addCommand } from '../../../server-cards/antigravity/src/bundle-tools'
import { TICKET_ARG } from '../../../server-cards/antigravity/src/gate'
import { mergeScopes, prepareScopedSearch, scopedTools, type ScopedSearch } from '../../codex/src/scoped/tools'
import { version } from '../version.json'

export const discover = 'ard_copy_discover'
export const search = 'ard_copy_search'
const hostName = 'Antigravity'
export const detail = 'ARD can read documents on the origins this plugin lists. Each search asks before sending your words to the listed registries.'
/** What the model reads to choose a server, so a request about a listed site's agent directory or registry reaches these tools. */
export const instructions = 'Reads the agent directory of the sites this plugin lists (Agentic Resource Discovery: /.well-known/ard.json and rel="ard" links) ' +
  'and shows the MCP servers it names, and searches this plugin\'s ARD registries for MCP servers. Each search asks before sending your words to the registries. ' +
  'Use it when asked to check one of those sites\' agent directory or ARD listing, or to search its registry.'

function scopeFor(folders: string[]) {
  return mergeScopes(folders.map(folder => {
    const file = join(folder, 'bundle.json')
    return { origins: readList(file, 'origins', 64), registries: readList(file, 'registries', 3) }
  }))
}

// The kit needs the complete eager names for hook matching before it elects owners.
// The stdio binding advertises schemas from their actual lists.
export const eagerTools: Tool[] = [discover, search].map(name => ({
  name, description: detail, inputSchema: { type: 'object' },
}))

export function listedTools(folders: string[]): Tool[] {
  return scopedTools({ hostName, ...scopeFor(folders) }).map(({ name, description, annotations, inputSchema }) => ({
    name, description, annotations,
    inputSchema: { ...inputSchema, properties: { ...inputSchema.properties as object,
      [TICKET_ARG]: { type: 'string', description: 'Filled by the Antigravity approval hook.' } } },
  }))
}

const foldersOf = (owners: OwnerScope[]) => owners.map(owner => owner.copyFolder)
const digest = (plan: ScopedSearch) => bundleHost.callDigest(search, { query: plan.query, endpoints: plan.endpoints })

export function ardService(): Service {
  // The kit compares the digest before and after acquiring the conversation claims.
  // Bind the final fetch plan to that same redemption if a list changes again.
  const checked = new WeakMap<Record<string, unknown>, string>()
  return {
    version, instructions,
    handlers(_publisher, owners) {
      return {
        [discover]: (args, input) => ({ pass: 'Read the listed origin.', digest: bundleHost.callDigest(discover, args),
          meta: { surface: bundleHost.surfaceOf(input.transcriptPath) } }),
        [search]: (args, input) => {
          const plan = prepareScopedSearch(args, scopeFor(foldersOf(owners)).registries)
          return 'refuse' in plan ? { deny: plan.refuse } : { ask: plan.question, digest: digest(plan),
            meta: { surface: bundleHost.surfaceOf(input.transcriptPath) } }
        },
      }
    },
    ticketDigest(name, args, owners) {
      if (name !== search) return bundleHost.callDigest(name, args)
      const plan = prepareScopedSearch(args, scopeFor(foldersOf(owners)).registries)
      if ('refuse' in plan) return 'unavailable'
      const value = digest(plan)
      checked.set(args, value)
      return value
    },
    async serveOwners(owners, { name, args }) {
      const tools = scopedTools({ hostName, addCommand, ...scopeFor(foldersOf(owners)),
        approveSearch: async plan => checked.get(args) === digest(plan) })
      const tool = tools.find(tool => tool.name === name)
      if (!tool) return { isError: true, text: 'No permitted plugin lists a destination for this tool.' }
      return tool.run(args, { meta: {}, protocol: '2025-11-25', canElicit: false, elicit: async () => ({ action: 'cancel' }) })
    },
  }
}

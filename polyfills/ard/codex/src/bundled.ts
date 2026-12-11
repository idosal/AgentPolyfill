// The owner and its eligible peers supply all the origins and registries for this helper.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBundleKit, defineFamily, type BundleMember, type CodexOptions } from '../../../events/codex/src/bundle-kit/index'
import { createInventory } from '../../../events/codex/src/bundle-kit/inventory'
import { threadOf } from '../../../events/codex/src/meta'
import { findCodex } from '../../../events/codex/src/waker'
import { readList } from '../../../events/core/src/bundle/settings'
import { serveBundle, type BundleServer } from '../../../files/codex/src/bundle-transport'
import { isMain, useCodexHost } from '../../../server-cards/codex/src/host'
import { version } from '../package.json'
import { mergeScopes, scopedTools, type ScopedOptions } from './scoped/tools'

const family = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery', off: 'ARD_DISCOVERY_DISABLED',
  marker: 'mcp-ard-codex', askDefault: true, names: { choices: 'bundled-ard', claims: 'ard-claims' },
})
const options: CodexOptions = {
  findCodex: env => findCodex({ PATH: env.PATH, HOME: env.HOME, APPDATA: env.APPDATA, MCP_EVENTS_CODEX_BIN: env.CODEX_CLI_PATH }),
  launcherEnv: ['CODEX_CLI_PATH', family.off], directChoiceVersion: '0.1.5',
}
const kit = createBundleKit(family, options)
// Fixed consent applies to every candidate before the kit elects a leader.
const inventory = createInventory(family, options, {
  ...kit, bundleSettings: entry => ({ ...kit.bundleSettings(entry), ask: true }),
})

function memberScope(member: BundleMember) {
  const launcher = kit.launcherFile(member.servers[member.name + '-ard'], true)!
  const settings = join(member.root, dirname(launcher), 'bundle.json')
  return { id: member.id, origins: readList(settings, 'origins', 64), registries: readList(settings, 'registries', 3) }
}

// Codex accepts a streamable HTTP remote and an optional bearer-token environment name on the CLI.
const addCommand: ScopedOptions['addCommand'] = plan => {
  if (plan.transport !== 'http' || plan.url.includes('${') || plan.headers.length > 1) return
  const quote = (value: string) => process.platform === 'win32'
    ? "'" + value.replace(/['\u2018-\u201b]/gu, c => "'" + c) + "'"
    : "'" + value.replaceAll("'", "'\\''") + "'"
  const args = ['codex mcp add', quote(plan.name), '--url', quote(plan.url)]
  const [header] = plan.headers
  if (header) {
    const token = /^Bearer \$\{([A-Z0-9_]+)\}$/.exec(header.value)
    if (header.name.toLowerCase() !== 'authorization' || !token) return
    args.push('--bearer-token-env-var', quote(token[1]))
  }
  return args.join(' ')
}

const toolsFor = (members: ReturnType<typeof memberScope>[]) =>
  scopedTools({ ...mergeScopes(members), hostName: 'Codex', addCommand })

const refused = (text: string) => ({ text, isError: true })
function service(entry: string, home: string, env: NodeJS.ProcessEnv) {
  const plan = inventory.bundlePlan(entry, home, env)
  if (!plan?.members.length) return
  const { owner } = plan
  const members = (plan.follower ? [owner] : plan.members).map(memberScope)
  const tools = toolsFor(members)
  if (!tools.length) return
  const claims = new kit.ServiceClaims(home, owner.id)
  const ids = members.map(member => member.id)
  const gate = plan.pending && kit.pendingChoice(kit.choiceFile(home, owner.id), owner.name, entry,
    'Codex can look up listed origins and, with your approval each time, send your search words to the registries this plugin lists.')
  const call: BundleServer['call'] = async (name, args, ctx, askChoice) => {
    if (!tools.some(tool => tool.name === name)) return refused('This ARD copy does not offer that tool.')
    const thread = threadOf(ctx.meta)
    if (!thread) return refused('ARD needs the Codex thread ID on this call.')
    const held = await claims.acquire(thread, ids, Boolean(plan.follower || plan.wait))
    if (!held.size) return claims.elsewhere(thread, owner.id)
    const allowed = held.size === members.length ? tools : toolsFor(members.filter(member => held.has(member.id)))
    const tool = allowed.find(tool => tool.name === name)
    if (!tool) return refused('The plugins served here do not declare a destination for this tool.')
    let notice: string | undefined
    if (gate) {
      const why = await gate(ctx.meta, askChoice, message => { notice = message })
      if (why) return refused(why)
    }
    if (ctx.signal?.aborted) return refused('The ARD call was cancelled.')
    const result = await tool.run(args, {
      meta: ctx.meta, signal: ctx.signal, protocol: ctx.revision, canElicit: !!askChoice,
      elicit: async (message, schema) => {
        const answer = await ctx.ask(message, schema, 'confirm')
        return 'unavailable' in answer ? { action: 'cancel' } : answer
      },
    })
    return notice ? { ...result, content: [{ type: 'text', text: notice }] } : result
  }
  return { name: owner.name + '-ard', tools: plan.follower ? [] : tools.map(({ run, ...spec }) => spec), call,
    instructions: plan.follower ? 'Use ' + plan.members[0].name + '-ard first.' :
      'Show ARD discovery and search results as text. Ask before sending each search.' }
}

async function start() {
  const entry = realpathSync(fileURLToPath(import.meta.url))
  const env = { ...process.env }
  if (/^(true|on|yes)$/i.test(env.ARD_DISCOVERY_DISABLED ?? '')) env.ARD_DISCOVERY_DISABLED = '1'
  const home = env.CODEX_HOME?.trim() || join(env.HOME || homedir(), '.codex')
  const args = process.argv.slice(2)
  if (['--choice', '--reset-choice'].includes(args[0])) await inventory.accountElection(entry, home, env)
  const message = kit.handleChoiceCommand(entry, home, env, args)
  if (message !== undefined) { console.log(message); return }
  const bundled = args[0] === '--bundled' || kit.requiresBundle(entry) || kit.requiresBundle(process.argv[1])
  await kit.sweepClaims(home)
  useCodexHost()
  let active: ReturnType<typeof service>
  await serveBundle({
    ...inventory.bundleStreams(entry, home, env, version), get name() { return active?.name ?? 'bundled-ard' },
    title: family.label, version, instructions: () => active?.instructions ?? '', tools: () => active?.tools ?? [],
    onInitialize(client) {
      if (!bundled || client !== 'codex-mcp-client') return
      try { active = service(entry, home, env) }
      catch (error) { console.error('ARD:', (error as Error).message) }
    },
    call: async (...params) => active ? active.call(...params) : refused('ARD is inactive.'),
    onDeclared() {}, scrub: text => text, log: line => console.error(line),
  })
}

if (isMain(import.meta.url)) start().catch(error => { console.error(error.message); process.exitCode = 1 })

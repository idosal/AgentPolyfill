// The installed Codex helper serves the origins of the plugins it holds for this thread.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBundleKit, defineFamily } from '../../../events/codex/src/bundle-kit/index'
import { serve, type ServerOptions } from '../../../events/codex/src/mcp-server'
import { threadOf } from '../../../events/codex/src/meta'
import { findCodex } from '../../../events/codex/src/waker'
import { readList } from '../../../events/core/src/bundle/settings'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { version } from '../package.json'
import { isMain, useCodexHost } from './host'
import { mergeOrigins, scopedTools, type ScopedOptions } from './scoped/tools'

const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-codex', askDefault: false,
  names: { choices: 'bundled-cards', claims: 'cards-claims' },
})

const kit = createBundleKit(family, {
  findCodex: env => findCodex({ PATH: env.PATH, HOME: env.HOME, APPDATA: env.APPDATA, MCP_EVENTS_CODEX_BIN: env.CODEX_CLI_PATH }),
  launcherEnv: ['CODEX_CLI_PATH'], directChoiceVersion: '0.1.4',
})

// Codex's add command takes a streamable HTTP URL and an optional bearer token environment name.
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

const inactive: ServerOptions = {
  name: 'bundled-cards', title: family.label, version, instructions: '', tools: () => [],
  call: async () => ({ text: 'Server Cards is inactive.', isError: true }), onClose() {},
}

async function bundleOptions(entry: string, home: string): Promise<ServerOptions> {
  await kit.sweepClaims(home)
  const plan = kit.bundlePlan(entry, home, process.env)
  if (!plan?.members.length) return inactive
  const { owner } = plan
  const members = (plan.follower ? [owner] : plan.members).map(member => {
    const launcher = kit.launcherFile(member.servers[member.name + '-cards'], true)!
    const settings = resolve(member.root, dirname(launcher), 'bundle.json')
    return { ...member, origins: readList(settings, 'origins', 64) }
  })
  const scope = (group: typeof members): ScopedOptions => ({
    origins: mergeOrigins(group.map(m => m.origins)), hostName: 'Codex', addCommand,
  })
  const [tool] = scopedTools(scope(members))
  if (!tool) return inactive
  const { name, description, annotations, inputSchema } = tool
  const claims = new kit.ServiceClaims(home, owner.id)
  const ids = members.map(m => m.id)
  const permission = plan.pending && kit.pendingChoice(kit.choiceFile(home, owner.id), owner.name, entry,
    'Codex can then look up public Server Cards on the origins this plugin lists and show you their add commands.')
  const notified = new Set<string>()
  return {
    ...inactive, name: owner.name + '-cards',
    instructions: plan.follower ? 'Use ' + plan.members[0].name + '-cards first.' : description,
    tools: () => [{ name, description, annotations, inputSchema }],
    async call(called, args, meta, ask, setNotice) {
      if (called !== name) return { text: 'Unknown Server Cards tool.', isError: true }
      const thread = threadOf(meta)
      if (!thread) return { text: 'Server Cards needs the Codex thread ID on this call.', isError: true }
      const held = await claims.acquire(thread, ids, Boolean(plan.follower || plan.wait))
      if (!held.size) return claims.elsewhere(thread, owner.id)
      const allowed = members.filter(m => held.has(m.id))
      const describe = createScopedDescribe(scope(allowed))
      if (!describe) return { text: 'The plugins served here list no origins.', isError: true }
      const denied = permission && await permission(meta, ask, setNotice)
      if (denied) return { text: denied, isError: true }
      const notices = []
      for (const member of allowed) {
        if (member.defaultEntry && !notified.has(member.id)) {
          notices.push(kit.onNotice(member.name, member.defaultEntry))
          notified.add(member.id)
        }
      }
      if (notices.length) setNotice?.(notices.join('\n'))
      const result = await describe(typeof args.domain === 'string' ? args.domain : '')
      return 'text' in result ? { text: result.text } : { text: result.error, isError: true }
    },
  }
}

async function start() {
  const entry = realpathSync(fileURLToPath(import.meta.url))
  const home = process.env.CODEX_HOME?.trim() || join(process.env.HOME || homedir(), '.codex')
  const args = process.argv.slice(2)
  if (['--choice', '--reset-choice'].includes(args[0])) await kit.accountElection(entry, home, process.env)
  const message = kit.handleChoiceCommand(entry, home, process.env, args)
  if (message !== undefined) return console.log(message)
  useCodexHost()
  const streams = kit.bundleStreams(entry, home, process.env, version)
  const connection = serve({ ...inactive, initialize: async client => {
    if (client !== 'codex-mcp-client' || !(args[0] === '--bundled' || kit.requiresBundle(entry) || kit.requiresBundle(process.argv[1]))) return inactive
    try { return await bundleOptions(entry, home) }
    catch (error) { console.error('Server Cards:', (error as Error).message); return inactive }
  } }, streams.input, streams.output)
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.once(signal, () => {
    connection.close()
    process.stdin.destroy()
  })
}

if (isMain(import.meta.url)) {
  try { await start() }
  catch (error) { console.error((error as Error).message); process.exitCode = 1 }
}

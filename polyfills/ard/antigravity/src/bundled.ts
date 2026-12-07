import { realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleHost } from '../../../events/antigravity/src/bundle-host'
import { createBundleKit, defineFamily, type Host, type View } from '../../../events/antigravity/src/bundle-kit/index'
import { hostProcess } from '../../../events/antigravity/src/bundle-kit/host-process'
import { serve } from '../../../events/codex/src/mcp-server'
import { readSettings } from '../../../events/core/src/bundle/index'
import { useAntigravityHost } from '../../../server-cards/antigravity/src/host'
import { isMain } from '../../../server-cards/codex/src/host'
import { ardService, detail, eagerTools, listedTools } from './bundle-tools'
import { readSettings as fixedAsk } from './fixed-ask'

const family = defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery', off: 'ARD_DISCOVERY_DISABLED',
  marker: 'mcp-ard-antigravity', askDefault: true,
  names: { bundles: 'ard-discovery/bundles', settings: 'ard-discovery/settings.json', copy: 'lib/ard', version: 'version.json' },
})
const flag = '--agentpolyfill-ard-bundle'

// The kit owns the claims. Advertise just the tools those owners' lists support.
function serveListed(options: Parameters<Host['serve']>[0], entry: string, view: () => View | undefined) {
  if (options.endAfterList) return bundleHost.serve({ ...options, tools: () => [] })
  const claimed = new Set<string>()
  async function readClaims() {
    claimed.clear()
    const current = view()
    if (!current?.self.permitted) return
    for (const copy of current.copies) {
      if (current.listing ? (await current.listing.read(copy.owner))?.holder === current.owner : copy === current.self)
        claimed.add(copy.entry)
    }
  }
  const scoped = {
    ...options,
    tools() {
      const listed = options.tools()
      if (!listed.length) return []
      if (listed[0].name === 'enable') return listedTools([dirname(entry)]).length ? listed : []
      const current = view()
      if (!current?.self.permitted) return []
      const held = current.copies.filter(copy => copy.permitted && claimed.has(copy.entry) &&
        (copy === current.self || copy.combine && current.self.combine && current.listing))
      return listedTools(held.map(copy => dirname(copy.entry)))
    },
    async call(name: string, args: Record<string, unknown>) {
      const result = await options.call(name, args)
      if (name === 'enable' && !result.isError) await readClaims()
      return result
    },
  }
  return serve({ ...scoped, initialize: async () => { await readClaims(); return scoped } })
}

async function start(entry: string, args: string[]) {
  // An entry built without the ARD settings binding must never elect or serve a copy.
  if (readSettings !== fixedAsk) throw Error('Run the bundled ARD server built by build.mjs.')

  const host: Host = {
    ...bundleHost,
    readConfig(file) {
      // Only installed launcher declarations are relevant to ARD. Never open personal MCP configuration.
      try {
        const installs = realpathSync(join(dirname(bundleHost.configPath()), 'plugins')) + sep
        if (file.startsWith(installs) && realpathSync(file) === file) return bundleHost.readConfig(file)
      } catch { /* No installed declaration. */ }
      return { config: { mcpServers: {} } }
    },
    serve(options) {
      const parent = hostProcess()
      const app = join(dirname(dirname(host.configPath())), 'antigravity/plugin_data')
      const allowAsked = parent.attended || !!process.env.PLUGIN_DATA && dirname(process.env.PLUGIN_DATA) === app
      return serveListed(options, entry, () => kit.bundleView(entry, allowAsked, process.env, parent.pid))
    },
  }
  const kit = createBundleKit({
    family, serverKey: 'ar', flag, tools: eagerTools, questionDetail: () => detail, appDetail: () => detail,
  }, host)
  if (kit.isChoice(entry, args)) return kit.setChoice(entry, args)
  if (args[0] !== flag) return
  useAntigravityHost()
  const service = ardService()
  if (args[1] === '--hook' && !listedTools([dirname(entry)]).length) {
    const input = await host.readHookInput() as Parameters<typeof kit.hook>[3]
    const parent = hostProcess()
    const { view, reasons } = kit.inspect(entry, parent.attended || host.surfaceOf(input?.transcriptPath) === 'app', process.env, parent.pid)
    // An empty publisher has nothing to offer. Stop and workspace hooks still revoke old tickets.
    if (view && (args[2] === 'start' || input?.toolCall?.name === 'mcp_' + view.owner + '_ar_enable')) {
      view.self.ask = false
    }
    return kit.hook(service, view, args[2], input, parent.attended, async out => { process.stdout.write(JSON.stringify(out) + '\n') }, reasons[0])
  }
  return kit.run(entry, args, service)
}

if (isMain(import.meta.url)) await start(fileURLToPath(import.meta.url), process.argv.slice(2))

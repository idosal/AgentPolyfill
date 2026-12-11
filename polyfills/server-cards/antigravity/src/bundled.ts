import { realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleHost } from '../../../events/antigravity/src/bundle-host'
import { hostProcess } from '../../../events/antigravity/src/bundle-kit/host-process'
import { createBundleKit, defineFamily, type HookInput, type Host, type Service } from '../../../events/antigravity/src/bundle-kit/index'
import { isMain } from '../../codex/src/host'
import { createScopedDescribe } from '../../claude-code/mod/hooks/scoped/describe'
import { version } from '../version.json'
import { hasOrigins, scopeForFolders, serveWithOrigins } from './bundle-tools'
import { TICKET_ARG } from './gate'
import { useAntigravityHost } from './host'

export const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-antigravity', askDefault: false,
  names: {
    bundles: 'mcp-server-cards/bundles', settings: 'mcp-server-cards/settings.json',
    copy: 'lib/server-cards', version: 'version.json',
  },
})
const flag = '--agentpolyfill-server-cards-bundle'
const lookup = 'cards_discover_mcp_servers'
const detail = 'Antigravity can read public Server Cards on the origins this plugin lists and show their add commands.'

async function start(entry: string, args: string[]) {
  const folder = dirname(entry)
  const host: Host = {
    ...bundleHost,
    // The kit checks the plugin launchers. This family consumes no personal MCP declarations.
    readConfig(file) {
      try {
        const installs = realpathSync(join(dirname(bundleHost.configPath()), 'plugins')) + sep
        if (file.startsWith(installs) && realpathSync(file) === file) return bundleHost.readConfig(file)
      } catch { /* The plugin or its declaration is absent. */ }
      return { config: { mcpServers: {} } }
    },
    serve(options) {
      const parent = hostProcess()
      const appData = join(dirname(dirname(host.configPath())), 'antigravity/plugin_data')
      const allowAsked = parent.attended || !!process.env.PLUGIN_DATA && dirname(process.env.PLUGIN_DATA) === appData
      return serveWithOrigins(options, entry, () => kit.bundleView(entry, allowAsked, process.env, parent.pid))
    },
  }
  const kit = createBundleKit({
    family, serverKey: 'sc', flag, tools: [{
      name: lookup, description: detail, annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: {
        type: 'object', required: ['domain'], additionalProperties: false,
        properties: { domain: { type: 'string', description: 'A listed domain or a page URL on it.' },
          [TICKET_ARG]: { type: 'string', description: "Set by the plugin's gate hook. Leave it out." } },
      },
    }],
    appDetail: () => detail, questionDetail: () => detail,
  }, host)
  if (kit.isChoice(entry, args)) return kit.setChoice(entry, args)
  if (args[0] !== flag) return
  useAntigravityHost()
  const service: Service = {
    version, instructions: detail,
    handlers: () => ({
      [lookup]: (args, input) => ({ pass: 'Read the listed origin.', digest: host.callDigest(lookup, args),
        meta: { surface: host.surfaceOf(input.transcriptPath) } }),
    }),
    async serveOwners(owners, call) {
      const describe = createScopedDescribe(scopeForFolders(owners.map(owner => owner.copyFolder)))
      if (!describe) return { text: 'No permitted plugin serves that lookup.', isError: true }
      const result = await describe(typeof call.args.domain === 'string' ? call.args.domain : '')
      return 'text' in result ? { text: result.text } : { text: result.error, isError: true }
    },
  }
  if (args[1] === '--hook' && !hasOrigins(folder)) {
    const parent = hostProcess()
    const input = await host.readHookInput() as HookInput
    const { view, reasons } = kit.inspect(entry, parent.attended || host.surfaceOf(input?.transcriptPath) === 'app', process.env, parent.pid)
    // There is nothing to offer for this publisher until it declares a usable origin.
    if (view && (args[2] === 'start' || input?.toolCall?.name === 'mcp_' + view.owner + '_sc_enable')) view.self.ask = false
    return kit.hook(service, view, args[2], input, parent.attended, output => new Promise<void>((resolve, reject) =>
      process.stdout.write(JSON.stringify(output) + '\n', error => error ? reject(error) : resolve())), reasons[0])
  }
  await kit.run(entry, args, service)
}

if (isMain(import.meta.url)) await start(fileURLToPath(import.meta.url), process.argv.slice(2))

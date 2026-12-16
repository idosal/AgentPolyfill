import { scopedTools } from '../../polyfills/server-cards/codex/src/scoped/tools'
import { serve } from '../../polyfills/server-cards/codex/src/mcp'
import { owner, settings, unchanged, version } from './scope'

const tools = scopedTools({ origins: settings.origins, hostName: 'Cursor / Grok Bot', addCommand: () => undefined })
serve({ name: owner + '-server-cards', version, tools: tools.map(tool => ({
    ...tool, async run(args, context) {
        if (!unchanged()) return { isError: true, text: 'Reload the updated plugin.' }
        return tool.run(args, context)
    }
})) })

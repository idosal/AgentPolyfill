import { homedir } from 'node:os'
import { join } from 'node:path'
import { FilesApp } from '../../polyfills/files/core/src/app'
import { keepSecret, settings } from '../../polyfills/files/core/src/settings'
import { serve } from '../../polyfills/files/codex/src/mcp-server'
import { secrets } from '../../polyfills/tasks/core/src/untrusted'
import { digest, owner, publishers, root, version } from './scope'

const name = owner + '-files'
const base = join(homedir(), '.agentpolyfill', 'files', digest(root))
const log = () => {}
const options = settings(process.env, base, log)
const table = { servers: publishers(), skipped: {} }
const allowed = (label: string) => Object.hasOwn(table.servers, label) && Object.hasOwn(publishers(), label)
const scrub = (s: string) => secrets.scrub(s)
keepSecret(table, options.downloads)
const app = new FilesApp({
    ...options, table, host: 'Cursor / Grok Bot', clientInfo: { name, version }, scrub,
    off: process.env.MCP_FILES_OFF === '1' || !Object.keys(table.servers).length,
    ownCheck: server => 'Review this transfer to or from ' + server + ' before allowing it.',
    verifyServer: async label => allowed(label)
})
const stopped = serve({
    name, title: 'MCP Files', version, instructions: () => app.instructions(), tools: () => app.tools(),
    onDeclared: (caps, where) => app.declared(caps, where), scrub,
    call: (tool, args, ctx) => app.call(tool, args, { ...ctx, serverAllowed: allowed }),
    input: process.stdin, output: process.stdout, log
})
await stopped
await app.stop()

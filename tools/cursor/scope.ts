// One stdio process belongs to one plugin. Never consult personal or workspace MCP settings.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UpstreamConfig } from '../../polyfills/events/core/src/upstream'
import { securePublisher } from '../muse-grok/config'

export const version = '0.1.0'
export const folder = dirname(fileURLToPath(import.meta.url))
export const root = realpathSync(join(folder, '../../..'))
export const digest = (data: string) => createHash('sha256').update(data).digest('hex')

function local(name: string) {
    let path = root
    for (const part of name.replace(/^(\.\/)+/, '').split('/')) {
        if (!part || /[\\:\0]/.test(part) || part === '..' || part === '.') throw Error('Invalid plugin path.')
        path = join(path, part)
        if (lstatSync(path).isSymbolicLink()) throw Error('Expected a regular plugin file.')
    }
    if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(root + sep)) throw Error('Expected a plugin file.')
    return path
}
const read = (name: string) => JSON.parse(readFileSync(local(name), 'utf8'))
const config = () => JSON.parse(readFileSync(join(folder, 'bundle.json'), 'utf8'))
export const settings = config()
export const owner: string = settings.owner
const binding = digest(JSON.stringify(settings))
if (!/^[\w-]{1,64}$/.test(owner) || settings.combine !== false || settings.ask) throw Error('Invalid publisher settings.')

function declarations() {
    if (digest(JSON.stringify(config())) !== binding) throw Error('Reload the updated plugin.')
    const manifest = read('.cursor-plugin/plugin.json')
    if (manifest.name !== owner) throw Error('Wrong publisher.')
    if (typeof manifest.mcpServers === 'object') return manifest.mcpServers
    const files = ['.mcp.json', 'mcp.json'].filter(name => existsSync(join(root, name)))
    if (manifest.mcpServers === undefined && files.length !== 1) throw Error('Ambiguous server declarations.')
    return read(manifest.mcpServers ?? files[0]).mcpServers
}
export function unchanged() {
    try { return Boolean(declarations()) } catch { return false }
}
export function publishers(): Record<string, UpstreamConfig> {
    const result: Record<string, UpstreamConfig> = Object.create(null)
    try {
        const entries = declarations()
        for (const [name, hash] of Object.entries(settings.publishers ?? {})) {
            if (!Object.hasOwn(entries, name) || !/^[\w-]{1,64}$/.test(name)) continue
            const server = entries[name]
            if (digest(JSON.stringify(server)) !== hash) continue
            if (typeof server.url === 'string' && securePublisher(server.url)) {
                result[name] = { url: server.url }
            } else if (server.command === 'node' && server.args?.length === 1) {
                const match = /^\$\{(?:CLAUDE|CURSOR)_PLUGIN_ROOT\}\/([\w./-]+\.(?:js|cjs|mjs))$/.exec(server.args[0])
                if (match && !match[1].startsWith('lib/agentpolyfill/')) {
                    result[name] = { command: process.execPath, args: [local(match[1])], cwd: root }
                }
            }
        }
    } catch { return {} }
    return result
}
export const names = Object.keys(publishers())
export const source = { type: 'string', enum: names }
export function target(name: unknown) {
    const current = publishers()
    if (typeof name !== 'string' || !names.includes(name) || !Object.hasOwn(current, name)) throw Error('Choose an enabled publisher in this plugin.')
    return current[name]!
}

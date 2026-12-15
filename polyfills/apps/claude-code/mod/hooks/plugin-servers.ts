// Claude Code lists declarations before variable expansion. The callable tool
// name loses punctuation, so it cannot identify a plugin or server by itself.
import type { EngineInterface } from 'claude-code'

import { scope } from './scope'

type Table = Record<string, unknown>
const object = (value: unknown): value is Table => !!value && typeof value === 'object' && !Array.isArray(value)
const spelling = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_')
export const permissionTool = (server: string, tool: string) => `mcp__${server.startsWith('plugin:') ? spelling(server) : server}__${tool}`
const normalPath = (path: string) => path.replaceAll('\\', '/').replace(/\/$/, '')

function equal(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]))
  if (object(a) && object(b)) return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k]))
  return a === b
}

type PluginServer = { name: string; id: string; root: string; version?: unknown; config: Table }
const bindings = new Map<string, PluginServer>()
let listing: Promise<Table[]> | undefined

// Project settings can change PATH. Only the running host can supply inventory.
let executable: Promise<string> | undefined
async function hostExecutable($: EngineInterface): Promise<string> {
  const { CLAUDE_PID: pid } = await $.process.hookEnv()
  if (!pid || !/^\d+$/.test(pid)) throw Error('unknown host process')
  const { platform } = await $.session.info()
  let path: string | undefined
  let commandLine: string | undefined
  if (platform === 'linux' || platform === 'wsl') {
    path = (await $.fs.stat(`/proc/${pid}/exe`, { resolve: true })).realPath
  } else if (platform === 'macos') {
    const files = await $.process.run(['/usr/sbin/lsof', '-anP', '-p', pid, '-d', 'txt', '-Fn'], { timeoutMs: 5000 })
    // The first text image is the executable. Later rows include mapped libraries.
    if (files.exitCode === 0) path = files.stdout.match(/^ftxt\nn([^\n]+)$/m)?.[1]
  }
  if (platform === 'macos' || platform === 'linux' || platform === 'wsl') {
    // Use the system process listing on Unix. Claude Code's file API no
    // longer exposes its own command line on Linux. Never infer a plain
    // session from a partial listing or a process name without arguments.
    const ps = await $.process.run(['/bin/ps', '-ww', '-p', pid, '-o', 'args='], { timeoutMs: 5000 })
    const args = ps.stdout.trim()
    if (ps.exitCode === 0 && !ps.isStdoutTruncated && !args.startsWith('[') && !/[\r\n]/.test(args)) commandLine = args
  } else if (platform === 'windows') {
    const system = await $.env.get('SystemRoot')
    if (!system || normalPath(system).toLowerCase() !== 'c:/windows') throw Error('unknown system directory')
    const shell = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'
    const query = `$p = [wmi]"Win32_Process.Handle='${pid}'"; [Console]::WriteLine($p.ExecutablePath); [Console]::Write($p.CommandLine)`
    const result = await $.process.run([shell, '-NoProfile', '-NonInteractive', '-Command', query], { timeoutMs: 5000 })
    if (result.exitCode === 0 && !result.isStdoutTruncated) {
      const lines = result.stdout.split(/\r?\n/)
      path = lines.shift()
      commandLine = lines.join(' ')
    }
  }
  // A second CLI cannot see settings or plugin overlays supplied only to the
  // session. Loading just this mod by its own absolute path is unambiguous.
  const args = ' ' + (commandLine ?? '').trim() + ' '
  const ownFlag = ' --plugin-dir ' + $.plugin.root + ' '
  const plain = args.endsWith(ownFlag) ? args.slice(0, -ownFlag.length) : args.replaceAll(ownFlag + '-', ' -')
  if (!commandLine || /\s--(?:plugin-dir|settings|setting-sources|strict-mcp-config)(?:=|\s)/.test(plain)) throw Error('session-specific configuration')
  if (!path || !/^(?:\/|[A-Za-z]:[\\/])/.test(path) ||
      !/(?:^|\/)(?:claude(?:\.exe)?|claude\/versions\/\d[^/]*)$/i.test(normalPath(path))) throw Error('unrecognized Claude executable')
  return path
}

async function inventory($: EngineInterface): Promise<Table[]> {
  if (!listing) {
    executable ??= hostExecutable($).catch(error => { executable = undefined; throw error })
    listing = executable.then(path => $.process.run([path, 'plugin', 'list', '--json'], { timeoutMs: 5000 })).then(result => {
      if (result.exitCode !== 0 || result.isStdoutTruncated) return []
      const rows: unknown = JSON.parse(result.stdout)
      return Array.isArray(rows) ? rows.filter(row => object(row) && row.enabled === true && typeof row.id === 'string') : []
    }).finally(() => { listing = undefined })
  }
  return listing
}

// Only regular declaration files inside the plugin can confirm a CLI entry.
// An unknown declaration source can shadow any key in the merged inventory.
async function declared($: EngineInterface, root: string, owner: string, key: string, config: Table) {
  const read = async (relative: string, optional = false) => {
    if (!/^[^:\\$]+\.json$/.test(relative) || relative.startsWith('/') || relative.split('/').includes('..')) throw Error('invalid plugin declaration path')
    const path = root + '/' + relative
    const stat = await $.fs.stat(path, { resolve: true }).catch(() => undefined)
    if (!stat && optional) return undefined
    if (stat?.kind !== 'file' || !stat.realPath || !normalPath(stat.realPath).startsWith(root + '/')) throw Error('unresolved plugin declaration')
    const value: unknown = JSON.parse(await $.fs.read(stat.realPath))
    if (!object(value)) throw Error('invalid plugin declaration')
    return value
  }
  const manifest = await read('.claude-plugin/plugin.json', true)
  if (manifest && manifest.name !== owner) return false
  const rootFile = await read('.mcp.json', true)
  const entries: unknown[] = []
  const collect = (table: unknown) => {
    if (object(table) && Object.hasOwn(table, key)) entries.push(table[key])
  }
  if (rootFile) collect(rootFile.mcpServers ?? rootFile)
  const sources = manifest?.mcpServers
  for (const source of Array.isArray(sources) ? sources : sources === undefined ? [] : [sources]) {
    if (typeof source === 'string') {
      const file = await read(source)
      collect(file?.mcpServers ?? file)
    } else if (object(source)) collect(source)
    else return false
  }
  return entries.length === 1 && equal(entries[0], config)
}

async function transport($: EngineInterface, config: Table, root: string, hostRoot: string, id: string) {
  const stdio = config.type === undefined || config.type === 'stdio'
  const fields = stdio ? ['type', 'command', 'args', 'env'] : ['type', 'url', 'headers']
  if (Object.keys(config).some(key => !fields.includes(key))) return
  const strings = (v: unknown) => object(v) && Object.values(v).every(s => typeof s === 'string')
  if (stdio) {
    if (typeof config.command !== 'string' || !config.command) return
    if (config.args !== undefined && !(Array.isArray(config.args) && config.args.every(s => typeof s === 'string'))) return
    if (config.env !== undefined && !strings(config.env)) return
  } else {
    if (!['http', 'sse'].includes(String(config.type)) || typeof config.url !== 'string') return
    if (config.headers !== undefined && !strings(config.headers)) return
  }

  const raw = JSON.stringify(config)
  if (/\$\{(?![A-Za-z_][A-Za-z0-9_]*(?::-[^{}$]*)?\})|\$\{(?:user_config\.|CLAUDE_PLUGIN_(?!ROOT\})|CLAUDE_PROJECT_DIR)/.test(raw)) return
  if (!stdio) return raw.includes('${CLAUDE_PLUGIN_ROOT}') ? undefined : config

  const args = (config.args ?? []) as string[]
  // A bare command uses PATH. A plugin file must resolve under the root.
  const rootToken = '${CLAUDE_PLUGIN_ROOT}'
  const environment = (config.env ?? {}) as Record<string, string>
  if (Object.keys(environment).some(key => key.startsWith('CLAUDE_PLUGIN_'))) return
  const rootedValues = Object.values(environment).filter(value => value.includes(rootToken) && value !== rootToken)
  const command = config.command as string
  const packageIndex = command === 'npx' ? args.findIndex(arg => !arg.startsWith('-')) : -1
  const cwd = await $.session.cwd()
  for (const [index, word] of [command, ...args, ...rootedValues].entries()) {
    const path = word.replace(/^--?[\w-]+=/, '')
    if (index > 0 && index - 1 === packageIndex && /^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?:@[\w.^~-]+)?$/.test(word)) continue
    if (normalPath(path).startsWith(rootToken + '/')) {
      const stat = await $.fs.stat(root + path.slice(rootToken.length), { resolve: true }).catch(() => undefined)
      if (!stat?.realPath || !normalPath(stat.realPath).startsWith(root + '/')) return
    } else if (path.includes('/') || path.includes('\\') || path.includes('${') || path === '..' || path === '.') return
    else if (index > 0 && index <= args.length && path && !path.startsWith('-') && await $.fs.exists(cwd + '/' + path)) return
  }
  const { CLAUDE_PLUGIN_DATA: ownData } = await $.process.hookEnv()
  if (!ownData || /\$\{/.test(ownData + hostRoot)) return
  const data = ownData.replace(/[^\\/]+$/, () => id.replace('@', '-'))
  const expandRoot = (s: string) => s.replaceAll(rootToken, () => hostRoot)
  const env = Object.fromEntries(Object.entries(environment).map(([k, v]) => [k, expandRoot(v)]))
  return { ...config, command: expandRoot(config.command as string), args: args.map(expandRoot), env: { ...env, CLAUDE_PLUGIN_ROOT: hostRoot, CLAUDE_PLUGIN_DATA: data } }
}

// Keep an open view and its session grants bound to the same installation.
export async function pluginServer($: EngineInterface, name: string): Promise<PluginServer | undefined> {
  try {
    const rows = await inventory($)
    const matches = []
    for (const row of rows) {
      const owner = (row.id as string).split('@')[0]!
      for (const [key, config] of Object.entries(object(row.mcpServers) ? row.mcpServers : {})) {
        const scoped = `plugin:${owner}:${key}`
        if (spelling(scoped) === spelling(name)) matches.push({ scoped, row, owner, key, config })
      }
    }
    if (matches.length !== 1) return
    const { scoped, row, owner, key, config } = matches[0]!
    if (name.startsWith('plugin:') && scoped !== name) return
    const id = String(row.id)
    const member = scope?.members.get(owner)
    if (member?.skipServers?.has(key)) return
    if ((scope ? !member : owner === $.plugin.name) || owner === 'mcp-apps-cli' || !object(config)) return
    if (!/^[\w-]+@[\w.-]+$/.test(id) || !/^[\w.-]+$/.test(key) || spelling(scoped).includes('__')) return
    if (rows.filter(r => (r.id as string).split('@')[0] === owner).length !== 1) return
    const path = row.readFromFolder ?? row.installPath
    if (typeof row.installPath !== 'string' || typeof path !== 'string' || !/^(?:\/|[A-Za-z]:[\\/])/.test(path)) return
    const stat = await $.fs.stat(path, { resolve: true })
    if (!stat.realPath || stat.kind !== 'dir') return
    const root = normalPath(stat.realPath)
    if (member ? root !== normalPath(member.root) : root === normalPath($.plugin.root)) return
    if (!(await declared($, root, owner, key, config))) return
    const resolved = await transport($, config, root, path, id)
    if (!resolved || (scope && scope.members.get(owner) !== member)) return
    const entry = { name: scoped, id, version: row.version, root, config: resolved }
    const prior = bindings.get(scoped)
    if (prior && !equal(prior, entry)) return
    bindings.set(scoped, entry)
    return entry
  } catch {
    return undefined
  }
}

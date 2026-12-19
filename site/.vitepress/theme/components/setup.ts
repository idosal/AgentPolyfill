// An installer can include fewer features than the host supports.
// Keep the diagram, clipboard contents and example instructions in agreement.
import { data } from '../../../compatibility.data.js'

export type Mode = 'bundle' | 'install'

export type Installer = {
  id: string
  name: string
  command?: string
  includes?: string[]
  note: string
}

const codexPlugins = ['Events', 'Skills', 'Server Cards', 'Tasks']
const codexCommands = [
  'codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills',
  ...codexPlugins.map(name => 'codex plugin add mcp-' + name.toLowerCase().replaceAll(' ', '-') + '@agent-polyfill'),
]

export const installers: Installer[] = [
  {
    id: 'claude-code', name: 'Claude Code',
    command: '/plugin install agent-polyfill --marketplace idosal/AgentPolyfill',
    includes: ['Apps', 'Events', 'Server Cards'],
    note: 'Run in Claude Code 2.1.329+ and start a new session.',
  },
  {
    id: 'codex', name: 'Codex',
    command: codexCommands.join('\n'),
    includes: codexPlugins,
    note: 'Terminal · Codex 0.170+ · Node.js 20+',
  },
  {
    id: 'pi', name: 'Pi',
    command: 'pi install git:github.com/idosal/AgentPolyfill',
    includes: ['Apps', 'Events', 'Skills', 'Server Cards', 'Tasks'],
    note: 'Run in a terminal with Pi 1.6.0 and Node.js 22+.',
  },
  { id: 'opencode', name: 'OpenCode', note: 'Choose plugins for the terminal or desktop. Both use the same OpenCode configuration.' },
  { id: 'muse-code', name: 'Muse Code', note: 'Add the local marketplace once, then install and approve each plugin you want.' },
  { id: 'grok-bot', name: 'Grok Bot', note: 'Add Skills or Tasks through Connect apps. For Events, connect a watcher to a Grok routine.' },
  { id: 'cursor-ide', name: 'Cursor IDE', note: 'Install Server Cards as a local editor plugin. Cursor also renders MCP Apps natively.' },
  { id: 'antigravity', name: 'Google Antigravity', note: 'Install plugins with the Antigravity CLI. The App and CLI share installed plugins.' },
  { id: 'github-copilot-cli', name: 'Copilot CLI', note: 'Register a local marketplace and select your plugins. Events, Files and the Tasks fallback use experimental mode.' },
  { id: 'hermes-agent', name: 'Hermes Agent', note: 'Install the plugins on the Hermes gateway and choose the servers each one may use.' },
  { id: 't3-code', name: 'T3 Code', note: 'Choose your thread provider. Codex threads have an Events adapter, and Pi threads can use Tasks.' },
]

export const defaultFeatureLabel = (mode: Mode) => mode === 'bundle' ? 'Auto-detect' : 'Default setup'
export const needsProbeConfig = (agent: string) => agent === 'pi' || agent === 'opencode'

export function requirements(host: Installer, feature?: string) {
  return host.id === 'codex' && feature === 'files'
    ? 'Terminal · Codex 0.172+ · Node.js 20.3+'
    : host.note
}

export const agentGuide = (id: string) => '/guide/getting-started#' + id

// Reuse the matrix's manifest-backed results, including mixed native/plugin support.
export const coverage = data.rows.map(row => ({
  ...row,
  features: data.columns.map((column, index) => ({ ...column, ...row.cells[index] })),
}))

export const features = data.columns

export const fullDemoAgents = 'Claude Code and Codex'


export function selectionUrl(path: string, mode: Mode, agent: string, feature: string) {
  const params = new URLSearchParams()
  if (agent) params.set('agent', agent)
  if (mode === 'bundle' && (agent || path === '/compatibility')) params.set('view', 'bundle')
  // Filtering the matrix must not change the setup path used by its Back link.
  if (path === '/compatibility' && agent && mode === 'bundle') params.set('setup', 'bundle')
  if (feature === 'guided') params.set('guided', '1')
  else if (feature) params.set('feature', feature)
  return params.size ? path + '?' + params : path
}

const claudeNative: Record<string, string> = {
  skills: 'Claude Code 2.1.332+ supports Skills natively in beta.',
  tasks: 'Eligible Claude Code profiles support Tasks natively.',
  files: 'Claude Code supports Files in beta for directory connectors.',
}

// Use the host ID from the bundle manifest, which can differ from its guide anchor.
export function bundleCommand(agent: string, feature: string) {
  const row = coverage.find(item => item.anchor === agent)
  // Cursor bundles currently require the checkout CLI. npm has no --host cursor.
  if (row?.id === 'cursor') return
  const named = feature === 'guided' ? '' : feature
  if (row && !row.features.some(f => f.bundle && (!named || named === f.id))) return
  const args = ['npx agentpolyfill add']
  if (!feature) args.push('--auto')
  else if (named) args.push(named)
  if (row) args.push('--host', row.id)
  if (!feature && needsProbeConfig(agent)) args.push('--probe-config', 'dev.json')
  return args.join(' ')
}

export function previewFeature(mode: Mode, host: Installer, id: string, agent = '') {
  const feature = features.find(item => item.id === id)
  if (!feature) return
  const { name } = feature
  const cell = coverage.find(row => row.anchor === host.id)?.features.find(f => f.id === id)
  const nativeNote = host.id === 'claude-code' ? claudeNative[id] : undefined
  if (cell?.label === 'Native + plugin' && (mode === 'install' || agent)) {
    return { id, name, seated: false, status: 'Built in on desktop · Terminal plugin', advice: 'OpenCode Desktop supports Apps with its experimental flag. The terminal needs the Apps plugin.' }
  }
  if (mode === 'bundle') {
    const command = bundleCommand(agent, id)
    if (!command) {
      if (cell?.bundle) return { id, name, seated: false, status: 'Source guide',
        advice: 'Bundle ' + name + ' using the CLI in the AgentPolyfill repository.' }
      const advice = cell?.builtin
        ? nativeNote ?? host.name + ' supports ' + name + ' natively.'
        : name + ' can’t be bundled for ' + host.name + '.'
      return { id, name, seated: false, status: cell?.builtin ? 'Built in' : 'No bundle', advice,
        unavailable: !cell || cell.label === '—', separate: cell && !cell.builtin && cell.label !== '—' }
    }
    const count = coverage.filter(row => row.features.some(f => f.id === id && f.bundle)).length
    return {
      id, name, seated: true, status: agent && cell?.builtin ? 'Built in + bundle' : 'Can bundle',
      advice: 'Bundle ' + name + ' for ' + (agent ? host.name : count + ' agents') + '.',
      command, includes: [name],
    }
  }
  if (!cell || cell.label === '—') {
    return { id, name, seated: false, status: 'No integration', unavailable: true, advice: 'No documented ' + name + ' integration for ' + host.name + '.' }
  }
  // Codex has a separate plugin per feature. Files and ARD are opt-in.
  if (host.id === 'codex') {
    const plugin = id === 'ard' ? 'ard-discovery' : 'mcp-' + id
    return {
      id, name, seated: true, status: 'Plugin',
      advice: 'Add the marketplace once, then install ' + name + '.',
      command: codexCommands[0] + '\ncodex plugin add ' + plugin + '@agent-polyfill',
      includes: [name],
    }
  }
  if (host.includes?.includes(name)) {
    const advice = cell.builtin ? 'Claude Code handles supported events natively. The plugin adds webhooks.'
      : name + ' is included in the ' + host.name + ' setup.'
    return { id, name, seated: true, status: cell.builtin ? 'Built in + plugin' : 'Included', advice,
      command: host.command, includes: host.includes }
  }
  if (cell.builtin) {
    return { id, name, seated: false, status: cell.bundle ? 'Built in + bundle' : 'Built in',
      advice: nativeNote ?? (cell.bundle ? host.name + ' supports some ' + name + ' natively. A plugin covers additional cases.'
        : host.name + ' has built-in support for ' + name + '. Check version and setup requirements.') }
  }
  const needsBundle = host.id === 'cursor-ide' && id !== 'server-cards'
  const advice = needsBundle ? 'For Cursor IDE, use a plugin that bundles ' + name + '.'
    : cell.label === 'Pi' || cell.label === 'Codex' ? 'Use the ' + cell.label + ' provider in ' + host.name + '.'
    : 'Follow the ' + host.name + ' guide to set up ' + name + ' separately.'
  return { id, name, seated: false, status: needsBundle ? 'Bundle only' : 'Separate setup', needsBundle, advice }
}

export type Preview = ReturnType<typeof previewFeature>

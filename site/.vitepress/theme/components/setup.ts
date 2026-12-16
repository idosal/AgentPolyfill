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
    note: 'Run in a terminal with Codex 0.172+ and Node.js 20+.',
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

export const agentGuide = (id: string) => '/guide/getting-started#' + id

// Reuse the matrix's manifest-backed results, including mixed native/plugin support.
export const coverage = data.rows.map(row => ({
  ...row,
  features: data.columns.map((column, index) => ({ ...column, ...row.cells[index] })),
}))

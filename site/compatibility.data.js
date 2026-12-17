// VitePress runs this at build time. The README and Markdown export use the
// same rows. Publisher support comes from the files the setup CLI ships.
import { existsSync, readFileSync } from 'node:fs'

const features = ['Skills', 'Events', 'Tasks', 'Apps', 'Files', 'Server Cards', 'ARD']
const hosts = [
  { name: 'Claude Code', native: ['Skills', 'Events', 'Tasks', 'Files'] },
  { name: 'Codex' },
  { name: 'Pi' },
  { name: 'OpenCode', native: ['Events', 'Apps'], separate: { Apps: 'Plugin' } },
  { name: 'Copilot CLI', id: 'copilot', anchor: 'github-copilot-cli', native: ['Skills', 'Tasks'] },
  { name: 'Hermes', anchor: 'hermes-agent', native: ['Events'] },
  { name: 'Antigravity', native: ['Apps'] },
  { name: 'Muse Code', id: 'muse' },
  { name: 'Cursor IDE', id: 'cursor', publisher: 'cursor-grok-build-and-grok-bot', native: ['Apps'] },
  { name: 'T3 Code', id: 't3', native: ['Apps'], separate: { Events: 'Codex', Tasks: 'Pi', Files: 'Pi' } },
  { name: 'Grok Bot', publisher: 'cursor-grok-build-and-grok-bot', separate: { Skills: 'Connector', Events: 'Cloud / watcher', Tasks: 'Connector', 'Server Cards': 'Connector', ARD: 'Connector' } },
]

const slug = (name) => name.toLowerCase().replaceAll(' ', '-')

export function load() {
  const columns = features.map((name) => ({ name, id: slug(name) }))
  const rows = hosts.map(({ name, id = slug(name), anchor = slug(name), publisher = slug(name), native = [], separate = {} }) => {
    const cells = columns.map(({ name: feature, id: extension }) => {
      const file = new URL(`../polyfills/${extension}/${id}/bundle-manifest.json`, import.meta.url)
      const bundle = existsSync(file)
      if (bundle) {
        const manifest = JSON.parse(readFileSync(file, 'utf8'))
        if (manifest.host !== id || manifest.extension !== extension) throw new Error(`Mismatched bundle: ${file}`)
      }
      const builtin = native.includes(feature)
      const label = bundle ? (builtin ? 'Both' : 'Bundle')
        : builtin ? (separate[feature] ? 'Native + plugin' : 'Native')
        : separate[feature] ?? '—'
      return { label, bundle, builtin }
    })
    return { id, name, anchor, publisher, cells }
  })
  return { columns, rows }
}

export function markdownTable(guide) {
  const { columns, rows } = load()
  const line = (values) => '| ' + values.join(' | ') + ' |'
  return [
    line(['Host', ...columns.map(({ name, id }) => `[${name}](${guide}/${id})`)]),
    line(['---', ...columns.map(() => ':---:')]),
    ...rows.map(({ name, anchor, cells }) => line([
      `[${name}](${guide}/getting-started#${anchor})`, ...cells.map((cell) => cell.label),
    ])),
  ].join('\n')
}

export default { load }

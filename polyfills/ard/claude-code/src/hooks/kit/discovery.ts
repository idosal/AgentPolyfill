import type { BundleHost } from './host'
import { parseSettings } from './policy.js'

export async function loadedSettings($: BundleHost, moduleDir: string | undefined, entry: string, askDefault: boolean) {
  const uncertain = { ask: true, combine: false }
  if (!moduleDir) return uncertain
  try {
    const folder = (await $.fs.stat(moduleDir + '/..', { resolve: true })).realPath
    const root = (await $.fs.stat($.plugin.root, { resolve: true })).realPath
    if (!root || !folder) return uncertain
    const loaded = folder.replaceAll('\\', '/') + '/hooks/' + entry
    const stack = [{ path: root.replaceAll('\\', '/'), depth: 0 }]
    let entries = 0, found = false
    while (stack.length) {
      const { path, depth } = stack.pop()!
      const children = await $.fs.list(path)
      entries += children.length
      if (entries > 512) return uncertain
      for (const child of children) {
        const file = path + '/' + child.name
        if (child.isLink) return uncertain
        if (child.kind === 'dir') {
          if (depth >= 6) return uncertain
          stack.push({ path: file, depth: depth + 1 })
        } else if (child.name === entry && path.endsWith('/hooks')) {
          if (file !== loaded || child.kind !== 'file') return uncertain
          found = true
        }
      }
    }
    if (!found) return uncertain
    const file = (await $.fs.list(folder)).find(entry => entry.name === 'bundle.json')
    if (!file) return { ...parseSettings({}, askDefault), folder }
    if (file.kind !== 'file' || file.size > 65536) return uncertain
    const raw = await $.fs.read(folder + '/bundle.json')
    if (raw.length > 65536) return uncertain
    return { ...parseSettings(JSON.parse(raw), askDefault), folder }
  } catch {
    return uncertain
  }
}

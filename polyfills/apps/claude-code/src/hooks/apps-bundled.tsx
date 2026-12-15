import type { On } from 'claude-code'
import { register as render } from './register'
import { createBundle, registerBundle } from './kit/bundle'
import { version } from './release'
import { apps, layout } from './family'
import { useScope, type AppsScope } from './scope'

const moduleDir = (import.meta as ImportMeta & { dir?: string }).dir
const scope: AppsScope = {
  folder: moduleDir + '/..', store: apps.names.store!, version, renderer: '', data: '', session: '', members: new Map(),
}
const copy = createBundle(apps, {
  moduleDir, layout, toolNames: [],
  questionDetail: owner => `Claude Code can display app views from the MCP servers declared by ${owner}.`,
  start: ($, member) => $.startApps(member),
  stop: ($, member) => $.stopApps(member),
  tools: () => [],
  call: () => ({ deny: 'Apps has no tools.' }),
})

export function registerHooks(on: On) {
  useScope(scope)
  registerBundle(on, copy)
  render(on, {})
}
export function sessionPlugins(names: readonly string[], inventory?: import('./kit/bundle').StartupInventory) { copy.sessionPlugins(names, inventory) }
export function register(on: On) {
  registerHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) sessionPlugins(e.plugins)
    return next(e)
  })
}

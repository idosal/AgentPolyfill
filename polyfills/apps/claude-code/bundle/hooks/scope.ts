// Each installed copy has its own hook module. Only the full plugin has no member table.
export type AppsMember = { name: string; root: string; skipServers?: Set<string> }
export type AppsScope = {
  version: string
  folder: string
  store: string
  data: string
  renderer: string
  session: string
  members: Map<string, AppsMember>
}
export let scope: AppsScope | undefined
export function useScope(copy: AppsScope) { scope = copy }

export const serverOwner = (name: string) => /^plugin:([\w-]+):/.exec(name)?.[1] ?? ''
export function publisher(server: string) {
  const owner = serverOwner(server)
  const member = scope?.members.get(owner)
  return member?.skipServers?.has(server.slice(`plugin:${owner}:`.length)) ? undefined : member
}
export const serves = (server: string) => !scope || !!publisher(server)

// A callable name loses punctuation. This prefilter excludes unrelated calls;
// pluginServer still requires one unambiguous, verified declaration.
export function candidate(name: string) {
  return !scope || [...scope.members.keys()].some(owner => name.startsWith('plugin_' + owner + '_'))
}

export const storeKey = (key: string, owner = scope?.renderer) =>
  scope ? scope.store + '/' + owner + '/' + key : key
export const elementKey = (key: string) => scope ? 'apps-' + scope.renderer + '-' + key : key

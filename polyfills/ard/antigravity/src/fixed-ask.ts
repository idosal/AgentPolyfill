// The ARD build binds the bundle core's settings export to this reader.
// The kit uses the same policy for each candidate, including peers and moved copies.
import { readSettings as settings } from '../../../events/core/src/bundle/settings'

export { parseSettings, readList } from '../../../events/core/src/bundle/settings'
export function readSettings(file: string) {
  return { ...settings(file, { ask: true }), ask: true }
}

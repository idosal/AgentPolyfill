import { parseSettings as readSettings } from './hooks/kit/policy.js'
export { bundleInventory, defineFamily, familyOff } from './hooks/kit/policy.js'

/** Both the loaded hook and the peer election use ARD's fixed startup question. */
export function parseSettings(value: unknown) {
  return { ...readSettings(value, true), ask: true }
}

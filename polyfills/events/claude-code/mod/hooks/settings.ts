import { events } from './family.js'
import { parseSettings as parse } from './kit/policy.js'

export function parseSettings(value: unknown): { ask: boolean; combine: boolean } {
  return parse(value, events.askDefault)
}

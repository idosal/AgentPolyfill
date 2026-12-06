import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createOpenCodeBundle, type Terminal } from '../../../events/opencode/src/bundle-kit/index.ts'
import { disabled, family, hasDestinations, options } from './bundle-family.ts'

const folder = dirname(fileURLToPath(import.meta.url))
const kit = createOpenCodeBundle(family, options(import.meta.url))

export function withARDTerminal(previous: Terminal | undefined, owner: string): Terminal {
  const terminal = kit.withTerminal(previous, owner)
  return {
    ...terminal,
    setup: ctx => disabled() || !hasDestinations(folder) ? previous?.setup(ctx) : terminal.setup(ctx),
  }
}

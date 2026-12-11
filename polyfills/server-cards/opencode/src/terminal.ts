import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withTerminal, type Terminal } from '../../../events/opencode/src/bundle-kit/terminal.ts'
import { disabled, family, kitOptions, originsIn } from './bundle-family.ts'

const folder = dirname(fileURLToPath(import.meta.url))
const options = kitOptions(import.meta.url)

export function withCardsTerminal(previous: Terminal | undefined, owner: string): Terminal {
  const terminal = withTerminal(family, options, previous, owner)
  return {
    ...terminal,
    setup: ctx => disabled() || !originsIn(folder).length ? previous?.setup(ctx) : terminal.setup(ctx),
  }
}

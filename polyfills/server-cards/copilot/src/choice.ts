import { runChoice } from '../../../events/copilot/src/bundle-kit/index.ts'
import { cards } from './cards-family'

await runChoice(cards, import.meta.url)

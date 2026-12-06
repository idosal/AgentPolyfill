import { runClaims } from './hooks/kit/claims.mjs'
import { cards, layout } from './hooks/family'

await runClaims(cards, layout)

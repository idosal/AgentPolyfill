import type { CallContext, Tool } from '../../../../server-cards/codex/src/mcp'
import { askPerson } from '../../../../server-cards/codex/src/tools'
import { scopedTools as hookTools, type ScopedOptions as HookOptions, type ScopedSearch } from '../../../claude-code/mod/hooks/scoped/tools'

export { mergeScopes, normalizeRegistries, prepareScopedSearch } from '../../../claude-code/mod/hooks/scoped/tools'
export type { ScopedSearch } from '../../../claude-code/mod/hooks/scoped/tools'

export type ScopedOptions = HookOptions & {
  /** Antigravity's approval hook redeems its ticket for this call's query and endpoints. */
  approveSearch?: (plan: ScopedSearch, args: Record<string, unknown>, ctx: CallContext) => Promise<boolean>
}

export function scopedTools(options: ScopedOptions, fetchImpl?: typeof fetch): Tool[] {
  const { hostName, approveSearch } = options
  return hookTools(options, fetchImpl).map(tool => ({
    ...tool,
    run: (args, ctx) => tool.run(args, async plan => {
      if (hostName === 'Antigravity') return await approveSearch?.(plan, args, ctx) === true
      const answer = await askPerson(ctx, plan.question, { value: 'search', title: 'Send the search' }, { value: 'no', title: "Don't send it" })
      return 'ok' in answer
    }),
  }))
}

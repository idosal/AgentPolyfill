// Both shipped kit entries use the same fixed startup policy, including during election.
import { bundleSettings as settings } from '../../../events/opencode/src/bundle-kit/settings.ts'
export * from '../../../events/opencode/src/bundle-kit/settings.ts'

export const bundleSettings = (...args: Parameters<typeof settings>) => ({ ...settings(...args), ask: true })

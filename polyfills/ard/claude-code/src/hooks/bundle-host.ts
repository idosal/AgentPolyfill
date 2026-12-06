import type { EngineInterface } from 'claude-code'

export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      if (name === 'ARD_DISCOVERY_DISABLED') return $.env.get('ARD_DISCOVERY_DISABLED')
    } },
  }
}

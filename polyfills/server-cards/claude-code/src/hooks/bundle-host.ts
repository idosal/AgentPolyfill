import type { EngineInterface } from 'claude-code'

export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      if (name === 'MCP_SERVER_CARDS_DISABLED') return $.env.get('MCP_SERVER_CARDS_DISABLED')
    } },
  }
}

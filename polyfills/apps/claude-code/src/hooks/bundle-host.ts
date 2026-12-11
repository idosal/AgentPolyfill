import type { EngineInterface } from 'claude-code'
import { memberData } from './kit/bundle'
import { apps } from './family'
import { scope, type AppsMember } from './scope'
import { state } from './state'
import { restoreViews, loadRowsSeen } from './views'
import { forgetViews } from './view-state'
import { releaseOwner } from './helper'

export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      if (name === 'MCP_APPS_OFF') return $.env.get('MCP_APPS_OFF')
    } },
    async startApps(member: AppsMember) {
      const copy = scope!
      const env = await $.process.hookEnv()
      if (!env.CLAUDE_PLUGIN_DATA || !env.CLAUDE_CODE_SESSION_ID) throw Error('Missing Apps session or data folder.')
      const root = (await $.fs.stat(member.root, { resolve: true })).realPath
      if (!root) throw Error('Missing Apps publisher directory.')
      if (copy.session !== env.CLAUDE_CODE_SESSION_ID) state.helperProblemShown = false
      copy.renderer = $.plugin.name
      copy.data = memberData(apps, env.CLAUDE_PLUGIN_DATA, copy.renderer)
      copy.session = env.CLAUDE_CODE_SESSION_ID
      copy.members.set(member.name, { name: member.name, root })
      if (state.isActive) {
        await loadRowsSeen($)
        await restoreViews($, member.name)
      }
    },
    async stopApps(member: AppsMember) {
      scope!.members.delete(member.name)
      await releaseOwner($, member.name)
      await forgetViews($, member.name)
    },
  }
}

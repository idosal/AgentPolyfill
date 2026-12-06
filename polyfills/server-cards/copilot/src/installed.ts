import { installedPlugins as readInstalled } from '../../../events/copilot/src/bundle-kit/index.ts'
import { copilotCandidates } from './copilot'

// Copilot tells its MCP children which executable started them.
export function installedPlugins() {
  if (process.platform === 'win32') return readInstalled()
  const [cli] = copilotCandidates()
  if (!cli) throw Error('Copilot CLI is unavailable.')
  return readInstalled([cli])
}

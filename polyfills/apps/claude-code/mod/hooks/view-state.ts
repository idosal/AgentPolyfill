import type { EngineInterface } from 'claude-code'
import type { SavedView } from '../types'

const SAVED = { plugin: 'mcp-apps-cli', key: 'views' } as const
export function readViews($: EngineInterface, _owner?: string) { return $.state.get(SAVED) }
export function writeViews($: EngineInterface, views: SavedView[]) {
  return $.state.set(SAVED, { version: 1, views })
}

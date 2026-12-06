import type { EngineInterface } from 'claude-code'
import type { SavedView } from '../types'
import { scope, serverOwner, storeKey } from './scope'

// Claude requires a literal owner for $.state. The plugin store belongs to the
// renderer and can address each publisher and conversation by name.
const key = (owner: string) => storeKey('sessions/' + scope!.session + '/views', owner)
const writes = new Map<string, Promise<unknown>>()

export async function readViews($: EngineInterface, owner?: string) {
  if (!owner) return { value: undefined }
  return { value: await $.store.get(key(owner)) as { version: number; views: SavedView[] } | undefined }
}

export async function writeViews($: EngineInterface, views: SavedView[]) {
  await Promise.all([...scope!.members.keys()].map(async owner => {
    const address = key(owner)
    const saved = { version: 1, views: views.filter(v => serverOwner(v.server) === owner) }
    const prior = writes.get(address)
    const write = (prior ?? Promise.resolve()).catch(() => {}).then(() => $.store.set(address, saved))
    writes.set(address, write)
    try { await write } finally { if (writes.get(address) === write) writes.delete(address) }
  }))
}

export async function forgetViews($: EngineInterface, owner: string) {
  const address = key(owner)
  await writes.get(address)?.catch(() => {})
  await $.store.delete(address)
}

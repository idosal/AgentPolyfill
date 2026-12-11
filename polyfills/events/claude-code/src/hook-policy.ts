import { parseSettings as coreSettings } from '../../core/src/bundle/settings.ts'

export type InventoryRow = { id: string; enabled: boolean; root?: string }

/** Only installation identities and roots cross into the claims process. */
export function bundleInventory(full: string, stdout?: string): { full: boolean; rows: InventoryRow[] } {
  if (stdout) try {
    const rows = JSON.parse(stdout)
    if (Array.isArray(rows)) {
      if (rows.some(r => typeof r?.id === 'string' && r.id.split('@')[0] === full && r.enabled !== false)) {
        return { full: true, rows: [] }
      }
      if (rows.length <= 128 && rows.every(r => typeof r?.id === 'string' && typeof r.enabled === 'boolean')) {
        return { full: false, rows: rows.map(r => ({ id: r.id, enabled: r.enabled, root: r.readFromFolder ?? r.installPath })) }
      }
    }
  } catch { /* An incomplete listing can only identify this copy. */ }
  return { full: false, rows: [] }
}

export function parseSettings(value: unknown, askDefault = false): { ask: boolean; combine: boolean } {
  return coreSettings(value, { ask: askDefault })
}

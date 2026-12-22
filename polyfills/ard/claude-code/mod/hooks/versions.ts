// Which of several versions of one catalog entry is the latest: AI Catalog's
// Multi-Version Entries, and ARD v1.0 §4.6. The server-cards and ard plugins
// each carry this file, and it is the same in both.

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const byNumber = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)

/** Semantic Versioning 2.0.0 precedence (§11); build metadata doesn't count. */
const bySemver = (a: RegExpExecArray, b: RegExpExecArray): number => {
  for (const i of [1, 2, 3]) {
    const d = byNumber(a[i]!, b[i]!)
    if (d) return d
  }
  // A version without a pre-release is later than one with it.
  if (!a[4] || !b[4]) return Number(!a[4]) - Number(!b[4])
  const [p, q] = [a[4].split('.'), b[4].split('.')]
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    const [x, y] = [p[i]!, q[i]!]
    const [n, m] = [/^\d+$/.test(x), /^\d+$/.test(y)]
    const d = n && m ? byNumber(x, y) : n !== m ? (n ? -1 : 1) : x < y ? -1 : x > y ? 1 : 0
    if (d) return d
  }
  return p.length - q.length
}

const instant = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/i.test(v) ? Date.parse(v) : NaN)

export type Versioned = { version?: unknown; updatedAt?: unknown }

/**
 * The latest: by `version` when each is a semantic version, else by `updatedAt`
 * when each has a date-time with an offset. Where neither orders them, the first.
 */
export const latestVersion = <T extends Versioned>(list: readonly T[]): T => {
  const semver = list.map(e => (typeof e.version === 'string' ? SEMVER.exec(e.version) : null))
  const dates = list.map(e => instant(e.updatedAt))
  const later = semver.every(v => v !== null)
    ? (i: number, j: number) => bySemver(semver[i]!, semver[j]!) > 0
    : dates.every(d => !Number.isNaN(d)) ? (i: number, j: number) => dates[i]! > dates[j]! : () => false
  let latest = 0
  for (let i = 1; i < list.length; i++) if (later(i, latest)) latest = i
  return list[latest]!
}

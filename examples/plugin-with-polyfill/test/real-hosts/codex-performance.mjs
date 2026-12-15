// Run serially. Each sample gets its own home, marketplace, plugin and publisher.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const benchmark = fileURLToPath(new URL('./codex-benchmark.mjs', import.meta.url))
const count = Number(process.argv[2] ?? 5)
assert.ok(Number.isInteger(count) && count >= 3 && count <= 100, 'Supply 3 to 100 runs per layout.')
const samples = { dual: [], unified: [] }
for (let i = 0; i < count; i++) {
  for (const mode of i % 2 ? ['unified', 'dual'] : ['dual', 'unified']) {
    const output = execFileSync(process.execPath, [benchmark, '--' + mode], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 120000
    })
    const row = JSON.parse(output)
    assert.equal(row.unified, mode === 'unified')
    samples[mode].push(row)
  }
}
function percentiles(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b)
  const p = n => sorted[Math.ceil(sorted.length * n) - 1]
  return { p50: p(0.50), p95: p(0.95) }
}
const report = {}
for (const [mode, runs] of Object.entries(samples)) {
  report[mode] = {
    coldMs: percentiles(runs.map(r => r.catalogMs)),
    repeatMs: percentiles(runs.map(r => r.repeat.ms)),
    configReads: percentiles(runs.map(r => r.initialGets)),
    runs
  }
}
console.log(JSON.stringify(report, null, 2))
// Allow independent reads when requests do not overlap on a busy machine.
// The deterministic same-thread test also forces overlap on every build.
assert.equal(report.unified.configReads.p50, 1, 'unified discovery repeatedly looked up the same server')
assert.equal(report.dual.configReads.p50, 2)

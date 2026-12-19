<script setup>
import { computed, ref, onBeforeUnmount, onMounted, watch } from 'vue'
import { data } from '../../../compatibility.data.js'

const views = { all: 'All support', bundle: 'Can bundle', builtin: 'Built in' }
const view = ref('all')
const feature = ref('')
const agent = ref('')
const bundling = ref(false)
const guided = ref(false)
const current = computed(() => data.rows.find(row => row.anchor === agent.value))
const chosen = computed(() => data.columns.find(col => col.id === feature.value))
const setupLink = computed(() => {
  const query = new URLSearchParams()
  if (current.value) {
    query.set('agent', agent.value)
    if (bundling.value) query.set('view', 'bundle')
  }
  if (feature.value) query.set('feature', feature.value)
  else if (guided.value && (bundling.value || !current.value)) query.set('guided', '1')
  return '/' + (query.size ? '?' + query : '') + '#setup'
})

function readFilters() {
  if (typeof location === 'undefined') return
  const query = new URL(location.href).searchParams
  bundling.value = query.get('setup') === 'bundle'
  guided.value = query.get('guided') === '1'
  const filter = query.get('view')
  view.value = filter && Object.hasOwn(views, filter) ? filter : 'all'
  feature.value = data.columns.find(col => col.id === query.get('feature'))?.id ?? ''
  agent.value = data.rows.find(row => row.anchor === query.get('agent'))?.anchor ?? ''
}
onMounted(() => {
  readFilters()
  window.addEventListener('popstate', readFilters)
})
onBeforeUnmount(() => window.removeEventListener('popstate', readFilters))
watch([view, feature, agent], () => {
  if (typeof location === 'undefined') return
  const url = new URL(location.href)
  if (!agent.value) url.searchParams.delete('setup')
  for (const [name, value] of [['view', view.value === 'all' ? '' : view.value], ['feature', feature.value], ['agent', agent.value]]) {
    if (value) url.searchParams.set(name, value)
    else url.searchParams.delete(name)
  }
  if (url.href !== location.href) history.replaceState(history.state, '', url)
})
const columns = computed(() => data.columns.filter(c => !feature.value || c.id === feature.value))
const rows = computed(() => data.rows.flatMap(row => {
  const cells = row.cells.filter((_, i) => !feature.value || data.columns[i].id === feature.value)
    .map(cell => {
      if (view.value === 'all') return cell.label === 'Both' ? 'Native + bundle' : cell.label
      if (!cell[view.value]) return '—'
      return view.value === 'bundle' ? 'Bundle' : 'Native'
    })
  const href = view.value === 'bundle'
    ? '/guide/plugin-authors#' + row.publisher
    : '/guide/getting-started#' + row.anchor
  const pinned = row.anchor === agent.value
  if (cells.every(label => label === '—') && !(pinned && view.value === 'all')) return []
  return [{ name: row.name, href, cells, pinned }]
}).sort((a,b) => Number(b.pinned) - Number(a.pinned)))
</script>

<template>
  <section class="matrix" aria-label="Host compatibility">
    <div v-if="current || feature || view === 'bundle'" class="back">
      <a :href="setupLink"><span class="vpi-arrow-right" aria-hidden="true" /> {{ current && !bundling ? current.name + ' setup' : 'Plugin setup' }}</a>
      <span v-if="current && chosen && current.cells[data.columns.indexOf(chosen)].label === '—'">No documented {{ chosen.name }} integration for {{ current.name }}.</span>
      <button v-if="current" type="button" @click="agent = ''">Clear agent</button>
    </div>
    <div class="tools">
      <div role="group" aria-label="Support type" class="switch">
        <button v-for="(name, key) in views" :key="key" type="button" :aria-pressed="view === key" @click="view = key">
          {{ name }}
        </button>
      </div>
      <label class="picker">
        <select v-model="feature" aria-label="Filter by feature">
          <option value="">All features</option>
          <option v-for="col in data.columns" :key="col.id" :value="col.id">{{ col.name }}</option>
        </select>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </label>
    </div>
    <div class="summary" aria-live="polite" aria-atomic="true">
      {{ rows.length }} {{ rows.length === 1 ? 'host' : 'hosts' }}
      <template v-if="view === 'bundle'"> · Select a host for publisher instructions.</template>
      <template v-else-if="view === 'builtin'"> · Check the host notes for version and setup requirements.</template>
      <template v-else> · Select a host for setup or a feature for its guide.</template>
    </div>
    <div v-if="rows.length" class="scroll" :tabindex="feature ? undefined : 0" role="region" aria-label="Support by host and feature">
      <table :class="{ focused: feature }">
        <thead>
          <tr>
            <th scope="col">Host</th>
            <th v-for="col in columns" :key="col.id" scope="col">
              <a :href="'/guide/' + col.id">{{ col.name }}</a>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.name" :class="{ pinned: row.pinned }">
            <th scope="row"><a :href="row.href">{{ row.name }}</a></th>
            <td v-for="(label, i) in row.cells" :key="columns[i].id" :data-support="label">
              {{ label }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="empty">
      No hosts listed for {{ columns[0].name }} in this view.
      <button type="button" @click="view = 'all'">Show all support</button>
    </div>
  </section>
</template>

<style scoped>
/* The matrix gets the full documentation canvas. Keep the prose at reading width. */
:global(.ap-compatibility .VPDoc:not(.has-sidebar) .container),
:global(.ap-compatibility .VPDoc:not(.has-sidebar) .content) {
  max-width: 1240px;
  min-width: 0;
}
:global(.ap-compatibility .vp-doc p),
:global(.ap-compatibility .vp-doc ul) {
  max-width: 76ch;
}
.matrix {
  --native: #275c66;
  margin: 28px 0 20px;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
.dark .matrix { --native: #94dbda; }
.tools, .switch { display: flex; align-items: center; }
.tools { gap: 12px; flex-wrap: wrap; justify-content: space-between; }
.switch { border: 1px solid var(--ap-rule); border-radius: 8px; }
.switch button, .picker select {
  min-height: 42px;
  padding: 0 16px;
  font-weight: 550;
  font-size: 14px;
  line-height: 20px;
  border-radius: 7px;
  cursor: pointer;
}
.switch button[aria-pressed="true"] {
  color: white;
  background: var(--ap-active);
}
.switch button:not([aria-pressed="true"]):hover { background: var(--vp-c-default-soft); }
.switch button:first-child { border-radius: 7px 0 0 7px; }
.switch button:nth-child(2) { border-radius: 0; }
.switch button:last-child { border-radius: 0 7px 7px 0; }
.switch button:focus-visible { z-index: 1; }

.picker { position: relative; }
.picker select {
  appearance: none;
  min-height: 42px;
  min-width: 158px;
  padding-right: 38px;
  border: 1px solid var(--ap-rule);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
}
.picker select:hover { border-color: var(--vp-c-brand-1); }
.picker svg { position: absolute; pointer-events: none; right: 14px; top: calc(50% - 7px); }
.summary { margin: 12px 0 8px; font-size: 13px; line-height: 20px; }
.scroll, .empty {
  border-block: 1px solid var(--ap-rule);
  overflow-x: auto;
}
.matrix table {
  display: table;
  width: 100%;
  margin: 0;
  border-spacing: 0;
  border-collapse: separate;
  font-size: 14px;
  line-height: 18px;
}
.matrix tr, .matrix tr:nth-child(2n) { background: var(--vp-c-bg); border: 0; }
.matrix tbody tr:is(:hover, :focus-within) { background: var(--vp-c-bg-alt); }
.matrix th, .matrix td {
  padding: 15px 10px;
  text-align: center;
  border: none;
  background: inherit;
  white-space: nowrap;
}
.matrix tbody :is(th, td) { border-top: 1px solid var(--vp-c-divider); }
.matrix thead tr { background: var(--vp-c-bg-alt); }
.matrix thead th { font-size: 14px; }
.matrix thead th a { font-weight: 700; }
.matrix td { font-variant-numeric: tabular-nums; }
.matrix tbody tr:hover th, .matrix tbody tr:focus-within th { background: var(--vp-c-bg-alt); }

.matrix th:first-child {
  position: sticky;
  left: 0;
  padding-left: 18px;
  text-align: left;
  border-right: 1px solid var(--vp-c-divider);
}
.matrix a {
  font-weight: 600;
  text-decoration: none;
  color: var(--vp-c-text-1);
}
.matrix a:hover, .matrix a:focus-visible, .empty button {
  text-decoration: underline;
  color: var(--vp-c-brand-1);
}
.matrix .back { display: flex; gap: 4px 16px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
.back .vpi-arrow-right { transform: rotate(180deg); }
.matrix .back a, .matrix .back button { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; color: var(--vp-c-brand-1); }
.back button { margin-left: auto; }
.back button:hover { text-decoration: underline; }
.matrix tbody tr.pinned { background: color-mix(in srgb, var(--vp-c-brand-1) 9%, var(--vp-c-bg)); }
.matrix .pinned th a { color: var(--vp-c-brand-1); }
.matrix td[data-support="Bundle"] { color: var(--vp-c-brand-1); font-weight: 550; }
.matrix td[data-support="Native"] { color: var(--native); font-weight: 550; }
.matrix td[data-support="Native + bundle"] {
  color: var(--vp-c-text-1);
  font-weight: 600;
  background: var(--vp-c-brand-soft);
}
.matrix td[data-support="—"] { color: var(--vp-c-text-3); }
.matrix .focused th:first-child { width: 50%; }
.empty { padding: 32px; text-align: center; }
@media (max-width: 600px) {
  .switch, .picker, .picker select { width: 100%; }
  .switch button { flex: 1 0 auto; font-size: 13px; padding: 0 6px; min-height: 44px; }
  .matrix th, .matrix td { font-size: 13px; padding: 14px 9px; min-width: 0; }
  .matrix .focused td { white-space: normal; }
  .matrix thead th a { font-size: 13px; }
  .matrix th:first-child { padding-left: 12px; }
}
</style>

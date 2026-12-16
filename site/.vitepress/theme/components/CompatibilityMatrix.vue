<script setup>
import { computed, ref } from 'vue'
import { data } from '../../../compatibility.data.js'

const views = { all: 'All support', bundle: 'Can bundle', builtin: 'Built in' }
const view = ref('all')
const feature = ref('')
const columns = computed(() => data.columns.filter(c => !feature.value || c.id === feature.value))
const rows = computed(() => data.rows.flatMap(row => {
  const cells = row.cells.filter((_, i) => !feature.value || data.columns[i].id === feature.value)
    .map(cell => {
      if (view.value === 'all') return cell.label
      if (!cell[view.value]) return '—'
      return view.value === 'bundle' ? 'Bundle' : 'Native'
    })
  const href = view.value === 'bundle'
    ? '/guide/plugin-authors#' + row.publisher
    : '/guide/getting-started#' + row.anchor
  return cells.every(label => label === '—') ? [] : [{ name: row.name, href, cells }]
}))
</script>

<template>
  <section class="matrix" aria-label="Host compatibility">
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
          <tr v-for="row in rows" :key="row.name">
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
.matrix td[data-support="Bundle"] { color: var(--vp-c-brand-1); font-weight: 550; }
.matrix td[data-support="Native"] { color: var(--native); font-weight: 550; }
.matrix td[data-support="Both"] {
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

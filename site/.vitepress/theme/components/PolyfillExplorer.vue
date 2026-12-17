<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { agentGuide, coverage, type Installer, type Mode, type Preview } from './setup'
import home from '../../../home.json'
import media from '../../../media.json'
import LaunchVideo from './LaunchVideo.vue'
import CopyCommand from './CopyCommand.vue'

type Entry = {
  name: string
  link: string
  line: string
  cut?: string
  alt?: string
  spec?: string
  note?: string
  hosts?: string[]
  example?: string
  recording?: { src: string; poster: string; seconds: number; width: number; height: number }
}
const entries: Entry[] = [
  {
    name: 'Full demo',
    link: '/guide/introduction',
    line: 'Watch Claude Code and Codex run an app, report an error, load a skill and discover MCP servers.',
  },
  ...home.polyfills, ...home.beyond,
]
const props = defineProps<{ host: Installer; mode: Mode; preview: Preview; matrix: string }>()
const featureId = defineModel<string>('feature', { required: true })
const indexFor = (id: string) => Math.max(0, entries.findIndex(entry => entry.link === '/guide/' + id))
const selected = ref(indexFor(featureId.value))
watch(featureId, id => { selected.value = indexFor(id) })
const hydrated = ref(false)
const stacked = ref(false)
let layout: MediaQueryList
function updateLayout() {
  stacked.value = layout.matches
  if (!stacked.value && selected.value < 0) selected.value = indexFor(featureId.value)
}
onMounted(() => {
  hydrated.value = true
  layout = matchMedia('(max-width: 899px)')
  updateLayout()
  layout.addEventListener('change', updateLayout)
})
onBeforeUnmount(() => layout?.removeEventListener('change', updateLayout))

const feature = computed(() => entries[selected.value]?.name)
const support = computed(() => coverage.map(row => ({
  name: row.name, id: row.anchor,
  cell: row.features.find(item => item.name === feature.value),
})))
const groups = computed(() => [
  { title: 'Can bundle', rows: support.value.filter(row => row.cell?.bundle) },
  { title: 'Built in', rows: support.value.filter(row => row.cell?.builtin) },
  { title: 'Separate setup', rows: support.value.filter(row => row.cell &&
    (!row.cell.bundle && !row.cell.builtin && row.cell.label !== '—' || row.cell.label === 'Native + plugin')) },
].filter(group => group.rows.length))

async function showExample() {
  selected.value = indexFor(featureId.value)
  await nextTick()
  const button = document.getElementById('choice-' + selected.value)
  button?.focus({ preventScroll: true })
  const anchor = stacked.value ? button : document.getElementById('polyfills')
  anchor?.scrollIntoView({ block: 'start' })
  document.querySelector<HTMLButtonElement>('#example-' + selected.value + ' .play')?.click()
}
defineExpose({ showExample })

function duration(entry: Entry) {
  const seconds = entry.recording?.seconds ?? (entry.cut ? media.cuts.find(c => c.name === entry.cut)?.seconds : media.launch.seconds)
  return seconds ? Math.round(seconds) + ' s' : ''
}

async function choose(index: number, event: MouseEvent) {
  const button = event.currentTarget as HTMLButtonElement
  selected.value = stacked.value && selected.value === index ? -1 : index
  if (selected.value >= 0) featureId.value = index ? entries[index].link.split('/').pop()! : ''
  await nextTick()
  // On narrow screens the newly opened example follows its button. If the
  // previous example collapsed above it, keep the new selection in view.
  if (button.getBoundingClientRect().top < (document.querySelector('.VPNav')?.clientHeight ?? 0)) {
    button.scrollIntoView({ block: 'start' })
  }
}
</script>

<template>
  <section class="explorer" aria-labelledby="polyfills">
    <div class="heading">
      <h2 id="polyfills">Explore the polyfills</h2>
      <a :href="matrix">View compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
    </div>
    <div class="examples" :style="{ '--count': entries.length }">
      <template v-for="(entry, index) in entries" :key="entry.link">
        <h3 class="choice">
          <a v-if="!hydrated" :href="entry.link">{{ entry.name }} <span class="vpi-arrow-right" aria-hidden="true" /></a>
          <button v-else
            :id="'choice-' + index" type="button"
            :aria-expanded="selected === index" :aria-disabled="!stacked && selected === index ? true : undefined" :aria-controls="'example-' + index"
            @click="choose(index, $event)"
          >
            <span>{{ entry.name }} <small v-if="entry.example">Experimental</small><small v-else-if="entry.name === 'ARD'">Separate protocol</small></span>
            <span v-if="selected === index" class="vpi-arrow-right" aria-hidden="true" />
            <span v-else class="length">{{ entry.example ? 'Example' : duration(entry) }}</span>
          </button>
        </h3>
        <div
          v-show="selected === index" :id="'example-' + index" class="example"
          role="region" :aria-labelledby="'choice-' + index"
        >
          <div v-if="entry.example" class="request">
            <h3>Try a file download</h3>
            <p>With a server that supports MCP Files, ask your agent for an export.</p>
            <blockquote>{{ entry.example }}</blockquote>
            <p>Check the server, tool and destination before approving the download.</p>
            <a href="/guide/files#try-it">Try the test server <span class="vpi-arrow-right" aria-hidden="true" /></a>
          </div>
          <LaunchVideo v-else-if="selected === index" :cut="entry.cut" :recording="entry.recording" :alt="entry.alt" />
          <div class="description">
            <p>{{ entry.line }}</p>
            <a :href="entry.link">{{ index ? entry.name + ' guide' : 'Introduction' }} <span class="vpi-arrow-right" aria-hidden="true" /></a>
          </div>
          <details v-if="entry.hosts && selected === index">
            <summary>{{ mode === 'bundle' && preview?.command ? 'Bundle ' + entry.name + ' in your plugin' : entry.name + ' in ' + host.name }}</summary>
            <CopyCommand v-if="mode === 'bundle' && preview?.command" :command="preview.command" :label="'Bundle ' + entry.name + ' in your plugin'" />
            <p v-else class="advice">
              {{ preview?.advice }}
              <a :href="agentGuide(host.id)">{{ host.name }} setup <span class="vpi-arrow-right" aria-hidden="true" /></a>
            </p>
            <dl class="coverage">
              <div v-for="group in groups" :key="group.title">
                <dt>{{ group.title }}</dt>
                <dd>{{ group.rows.map(row => row.name).join(', ') }}</dd>
              </div>
            </dl>
            <p v-if="entry.note">{{ entry.note }}</p>
            <p class="spec">{{ entry.spec }}</p>
            <a href="#setup" class="to-setup">Back to setup <span class="vpi-arrow-right" aria-hidden="true" /></a>
          </details>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.explorer { margin: 0 3.6%; padding-block: 2.5cqw 5cqw; }
.heading, .description { display: flex; align-items: center; justify-content: space-between; gap: 1.6cqw; }
.heading { margin-bottom: 2.35cqw; }
#polyfills { scroll-margin-top: calc(var(--vp-nav-height) + 14px); }
.to-setup { margin-top: 12px; min-height: 36px; }
.to-setup span { transform: rotate(-90deg); }
.heading::after { content: ''; flex: 1; border-top: 1px solid var(--ap-rule); }
.heading a { order: 1; }
h2 {
  font-size: clamp(30px,3.03cqw,52px);
  font-weight: 800;
  letter-spacing: -0.035em;
  line-height: 1.12;
}
a {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  font-weight: 600;
  letter-spacing: -0.015em;
  white-space: nowrap;
  color: var(--vp-c-brand-1);
}
a:hover, summary:hover { text-decoration: underline; text-underline-offset: 4px; }
.examples {
  display: grid;
  grid-template-columns: 35% minmax(0,1fr);
  grid-template-rows: repeat(var(--count), minmax(0,auto));
  column-gap: 5cqw;
  align-items: stretch;
}
.choice { grid-column: 1; border-top: 1px solid var(--ap-rule); }
.choice:last-of-type { border-bottom: 1px solid var(--ap-rule); }
.choice > a, .choice button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  height: 100%;
  min-height: clamp(59px,4.75cqw,80px);
  padding: 6px 2.4%;
  gap: 10px;
  font-size: clamp(20px,1.75cqw,30px);
  font-weight: 635;
  line-height: 1.2;
  letter-spacing: -0.028em;
  text-align: left;
  transition: color 0.16s;
}
.choice > a { color: var(--vp-c-text-1); }
.choice button[aria-expanded='true'], .choice button:hover { color: var(--vp-c-brand-1); }
.length, small {
  font: 500 clamp(12px,0.9cqw,15px)/1.3 var(--vp-font-family-mono);
  color: var(--vp-c-text-2);
  letter-spacing: 0;
}
small { margin-left: 0.4em; }
.example {
  grid-column: 2;
  grid-row: 1 / -1;
  min-width: 0;
  font-size: clamp(16px,1.23cqw,20px);
  line-height: 1.55;
}
.description { align-items: baseline; margin-top: 1.4em; }
.description p { max-width: 60ch; text-wrap: pretty; }
.example a { font-size: 0.94em; }
details { margin-top: 18px; font-size: 15px; color: var(--vp-c-text-2); }
details p, details .ap-cmd { margin-top: 12px; }
.coverage { margin-top: 16px; font-size: 14px; line-height: 1.5; }
.coverage div { display: grid; grid-template-columns: 8.5em 1fr; padding: 8px 0; border-block-start: 1px solid var(--vp-c-divider); }
.coverage dt { font-weight: 630; color: var(--vp-c-text-1); }
.coverage dd { margin: 0; }
.advice a { margin-left: 4px; }
.spec { font-size: 13px; }
summary { cursor: pointer; color: var(--vp-c-brand-1); font-weight: 560; }
.request {
  display: grid;
  align-content: center;
  gap: 1em;
  background: var(--vp-c-bg-alt);
  border: 1px solid var(--ap-rule);
  border-radius: 10px;
  padding: 5%;
  min-height: min(30cqw,510px);
}
.request h3 { font-size: 1.25em; font-weight: 720; }
.request blockquote { font-family: var(--vp-font-family-mono); font-size: 0.93em; padding: 1em; background: var(--vp-c-bg); }
@media (max-width: 899px) {
  .explorer { padding: 42px 0 48px; margin: 0 5%; }
  .heading { margin-bottom: 22px; }
  .examples { display: block; }
  .choice > a, .choice button { min-height: 56px; padding-inline: 0; scroll-margin-top: calc(var(--vp-nav-height) + 12px); }
  .choice .vpi-arrow-right { transform: rotate(90deg); }
  .example { padding: 2px 0 24px; }
  .description { margin-top: 16px; }
  .request { padding: 18px; }
  .coverage div { grid-template-columns: 1fr; gap: 2px; }
}
@media (max-width: 620px) {
  .heading, .description { align-items: flex-start; flex-direction: column; gap: 12px; }
  .heading::after { display: none; }
}
</style>

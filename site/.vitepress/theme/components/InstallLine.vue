<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import CopyCommand from './CopyCommand.vue'
import { agentGuide, coverage, requirements, type Installer, type Mode, type Preview } from './setup'

const props = defineProps<{ agent: string; host: Installer; preview: Preview; matrix: string; command?: string }>()
defineEmits<{ review: []; choose: [] }>()
const modes = [
  { id: 'bundle', name: 'Bundle in a plugin', href: '/guide/plugin-authors' },
  { id: 'install', name: 'Install in an agent', href: '/guide/getting-started#install' },
] as const
const mode = defineModel<Mode>('mode', { required: true })
const hydrated = ref(false)
onMounted(() => (hydrated.value = true))

const bundle = computed(() => mode.value === 'bundle')
const publisher = computed(() => coverage.find(row => row.anchor === props.agent)?.publisher)
const guide = computed(() => {
  if (!bundle.value) return agentGuide(props.host.id)
  return modes[0].href + (publisher.value ? '#' + publisher.value : '')
})
const guideName = computed(() => bundle.value
  ? (props.agent ? props.host.name + ' author guide' : 'Plugin author guide')
  : props.host.name + ' guide')
const review = computed(() => props.command?.includes('\n'))
const hint = computed(() => {
  if (!props.command) return props.preview?.advice || (bundle.value
    ? 'Use a separate install for ' + props.host.name + '.' : props.host.note)
  return bundle.value ? 'Plugin folder · Node.js 18+' : requirements(props.host, props.preview?.id)
})
const includes = computed(() => {
  if (bundle.value || !props.command) return ''
  const names = props.preview?.includes ?? props.host.includes
  if (!names?.length) return ''
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
  return (review.value ? 'Marketplace + ' : 'Includes ') + list
})
const individual = computed(() => {
  const feature = props.preview?.id
  if (!feature || !includes.value || review.value) return
  if (props.host.id === 'claude-code') return '/guide/' + feature + '#install'
  if (props.host.id === 'pi') return feature === 'apps' ? '/guide/apps#pi' : '/guide/getting-started#individual-pi-extensions'
})

function onModeKey(event: KeyboardEvent) {
  const other = mode.value === 'bundle' ? 'install' : 'bundle'
  const keys = { ArrowRight: other, ArrowLeft: other, Home: 'bundle', End: 'install' } as const
  if (!Object.hasOwn(keys, event.key)) return
  event.preventDefault()
  mode.value = keys[event.key as keyof typeof keys]
  nextTick(() => document.getElementById('install-mode-' + mode.value)?.focus())
}
</script>

<template>
  <div id="setup" class="ap-install">
    <div v-if="!hydrated" class="modes">
      <a v-for="entry in modes" :key="entry.id" :href="entry.href">{{ entry.name }}</a>
    </div>
    <div v-else class="modes" role="tablist" aria-label="Set up AgentPolyfill" @keydown="onModeKey">
      <button v-for="entry in modes" :id="'install-mode-' + entry.id" :key="entry.id"
        type="button" role="tab" :aria-selected="entry.id === mode"
        aria-controls="setup-result" :tabindex="entry.id === mode ? 0 : -1"
        @click="mode = entry.id">{{ entry.name }}</button>
    </div>
    <div id="setup-result" :role="hydrated ? 'tabpanel' : undefined"
      :aria-labelledby="hydrated ? 'install-mode-' + mode : undefined">
      <CopyCommand v-if="command" :command="command" :label="bundle ? 'Bundle in your plugin' : host.name + ' setup'">
        <template v-if="review" #summary>
          <button class="inspect" type="button" aria-haspopup="dialog" @click="$emit('review')">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m3 4 6 6-6 6m8-1h7" /></svg>
            <span class="wide-label">Review commands</span>
            <span class="compact-label">View {{ command.split('\n').length }} commands</span>
          </button>
        </template>
      </CopyCommand>
      <div v-else class="notice">
        <p>{{ hint }}<template v-if="preview?.unavailable && preview.id === 'files'"> Files is experimental.</template></p>
        <div v-if="preview?.unavailable" class="alternatives">
          <button type="button" @click="$emit('choose')" aria-haspopup="dialog">Choose another agent</button>
          <a :href="'/compatibility?feature=' + preview.id">See {{ preview.name }} support <span class="vpi-arrow-right" aria-hidden="true" /></a>
        </div>
        <button v-else-if="bundle && (!preview || preview.separate)" type="button" @click="mode = 'install'">Install in {{ host.name }}</button>
        <button v-else-if="preview?.needsBundle" type="button" @click="mode = 'bundle'">Bundle in a plugin</button>
        <a v-else :href="agentGuide(host.id)">{{ host.name }} guide <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
      <span role="status" class="visually-hidden">{{ preview?.advice || hint }} {{ includes }}</span>
    </div>
    <div v-if="!preview?.unavailable" class="help">
      <div class="meta">
        <button v-if="agent" type="button" class="change-agent" aria-haspopup="dialog"
          :aria-label="host.name + ', change agent'" @click="$emit('choose')">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <use :href="'/agents.svg#' + agent" width="24" height="24" />
          </svg>
          {{ host.name }}
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 7h14l-4-4M17 13H3l4 4"/>
          </svg>
        </button>
        <span v-if="command">{{ hint }}</span>
        <span v-if="preview?.id === 'files'">Experimental</span>
        <span v-else-if="preview?.id === 'ard'">Separate protocol</span>
      </div>
      <div class="context">
        <span v-if="includes" class="scope">{{ includes }}<template v-if="preview?.id === 'events' && host.id === 'claude-code'"> · Adds webhooks</template></span>
        <a v-if="individual" :href="individual">Install {{ preview?.name }} only <span class="vpi-arrow-right" aria-hidden="true" /></a>
        <a v-else-if="command" :href="guide">{{ guideName }}
          <span class="vpi-arrow-right" aria-hidden="true" />
        </a>
        <a v-if="!command" :href="matrix">Compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ap-install {
  display: grid;
  grid-template-columns: 43% minmax(0,1fr);
  column-gap: 5cqw;
  align-items: center;
  scroll-margin-top: calc(var(--vp-nav-height) + 12px);
  padding-block: clamp(16px, 1.55cqw, 26px);
  border-block: 1px solid var(--ap-rule);
}
.modes { display: flex; gap: clamp(16px, 2.6cqw, 46px); align-items: center; }
.modes :is(button,a) {
  position: relative;
  min-height: 44px;
  display: flex;
  align-items: center;
  color: var(--vp-c-text-2);
  font-size: clamp(15px, 1.55cqw, 25px);
  line-height: 1.14;
  font-weight: 590;
  letter-spacing: -.028em;
  padding-block: 8px;
}
.modes [role=tab][aria-selected=true], .modes a:first-child { color: var(--vp-c-text-1); font-weight: 715; }
.modes [aria-selected=true]::after, .modes a:first-child::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 3px;
  background: var(--ap-safety);
}
.modes :is(button,a):hover { color: var(--vp-c-brand-1); }
#setup-result { min-width: 0; }
.ap-install :deep(.ap-cmd) {
  border: 1px solid var(--vp-c-border);
  border-radius: 10px;
  background: var(--vp-c-default-soft);
  font-size: clamp(15px, 1.4cqw, 21px);
  padding: 6px 6px 6px clamp(12px,1.4cqw,24px);
  flex-wrap: nowrap;
  position: relative;
}
.ap-install :deep(code) { line-height: 1.38; letter-spacing: -.025em; padding-right: 4px; }
.ap-install :deep(.ap-cmd:has(.error)) { flex-wrap: wrap; }
.ap-install :deep(.ap-cmd .copy-command) {
  min-height: 44px;
  min-width: 44px;
  border-radius: 6px;
  padding: 0 clamp(12px,1.4cqw,24px);
  font-size: clamp(14px,1.06cqw,18px);
  line-height: 1.25;
  font-weight: 650;
  color: white;
  background: var(--ap-active);
  white-space: nowrap;
}
.ap-install :deep(.ap-cmd .copy-command:hover) { background: #a93400; }
.ap-install :deep(.ap-cmd .copy-command:active) { transform: translateY(1px); }
.ap-install :deep(.ap-cmd.long code) { font-size: clamp(13px,1.06cqw,17px); }
.ap-install .ap-cmd .inspect {
  padding: 0;
  margin-right: auto;
  text-align: left;
  line-height: 1.2;
  font-size: clamp(15px,1.24cqw,20px);
  letter-spacing: -.016em;
  color: var(--vp-c-text-1);
  font-weight: 600;
}
.ap-install .ap-cmd .inspect:hover { background: transparent; color: var(--vp-c-brand-1); }
.notice, .meta, .context { display: flex; align-items: center; flex-wrap: wrap; gap: 0 16px; }
.meta { align-content: center; }
.alternatives { display: flex; flex-wrap: wrap; align-items: center; column-gap: 16px; font-size: clamp(14px, 1.08cqw, 17px); }
.notice .alternatives a { color: var(--vp-c-text-2); }
.alternatives button { font-weight: 660; }
.context { justify-content: flex-end; }
.scope { margin-right: auto; color: var(--vp-c-text-1); }
.change-agent { color: var(--vp-c-text-1); white-space: nowrap; }
.change-agent svg:last-child, .notice button { color: var(--vp-c-brand-1); }
.notice { font-size: clamp(16px, 1.2cqw, 20px); line-height: 1.4; min-height: 58px; }
.notice p { flex: 1 1 220px; }
.help {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  font-size: clamp(14px,1.02cqw,17px);
  color: var(--vp-c-text-2);
  line-height: 1.38;
  padding-top: 6px;
}
.help a, .help button, .notice a, .notice button {
  display: inline-flex;
  align-items: center;
  gap: .48em;
  font-weight: 550;
  min-height: 40px;
}
.help a, .notice a { color: var(--vp-c-brand-1); }
.help :is(a,button):hover, .notice :is(a,button):hover { text-decoration: underline; text-underline-offset: 3px; }
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .ap-install { grid-template-columns: minmax(0,1fr); border-top: 0; padding: 0 0 12px; gap: 8px; }
  .modes { justify-content: space-between; gap: 10px; }
  .modes :is(button,a) { font-size: clamp(14px,4.18vw,20px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(14px,4.15vw,18px); }
  .help { display: flex; flex-wrap: wrap; align-items: center; padding: 0; gap: 0 12px; font-size: 13px; }
  .meta, .context { gap: 0 12px; }
  .meta:empty { display: none; }
  .context { justify-content: flex-start; }
  .help:has(.scope) { display: grid; grid-template-columns: 1fr auto; row-gap: 3px; }
  .help:has(.scope) :is(.context,.meta) { display: contents; }
  .help:has(.scope) .change-agent { grid-area: 1 / 1; justify-self: start; }
  .help:has(.scope) .context a { grid-area: 1 / 2; }
  .help:has(.scope) .meta span, .scope { grid-column: 1 / -1; }
  .scope { grid-row: 2; text-wrap: pretty; }
}
@media (max-width: 360px) {
  .ap-install { gap: 4px; }
  .help:has(.scope) { column-gap: 6px; }
  .help:has(.scope) .context a { text-align: right; justify-content: flex-end; }
}
.compact-label { display: none; }
@media (max-width: 1040px) {
  .wide-label { display: none; }
  .compact-label { display: inline; }
  .ap-install :deep(.copy-command span) { display: none; }
  .ap-install :deep(.ap-cmd .copy-command) { padding-inline: 10px; }
}
@media (min-width:560px) and (max-width:899px) and (orientation:landscape) {
  .ap-install { column-gap: 3cqw; grid-template-columns: 47% minmax(0,1fr); padding-block: 6px; }
  .modes { justify-content: space-between; gap: 4px; }
  .modes :is(button,a) { font-size: clamp(12px,2.1vw,16px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(13px,2.15vw,16px); padding: 3px 4px 3px 10px; }
  .help { padding: 0; }
  .ap-install :deep(.ap-cmd.long code) { line-height: 1.25; padding-block: 0; }
}
</style>

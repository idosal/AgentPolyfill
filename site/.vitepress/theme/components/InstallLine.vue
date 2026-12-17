<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import CopyCommand from './CopyCommand.vue'
import { agentGuide, installers, type Installer, type Mode, type Preview } from './setup'

const props = defineProps<{ host: Installer; preview: Preview; matrix: string }>()
defineEmits<{ example: [] }>()
const modes = [
  { id: 'bundle', name: 'Bundle in a plugin', href: '/guide/plugin-authors' },
  { id: 'install', name: 'Install in an agent', href: '/guide/getting-started#install' },
] as const
const mode = defineModel<Mode>('mode', { required: true })
const selected = defineModel<string>('selected', { required: true })
const hydrated = ref(false)
onMounted(() => (hydrated.value = true))

const codex = computed(() => props.host.id === 'codex')
const command = computed(() => props.preview ? props.preview.command : props.host.command)
const included = computed(() => props.preview ? props.preview.includes : props.host.includes)
const contents = computed(() => included.value?.join(', '))
const overview = computed(() => {
  if (!codex.value) return
  return included.value?.length === 1 ? 'Marketplace + 1 plugin' : 'Marketplace + ' + included.value?.length + ' plugins'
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
      <button
        v-for="entry in modes" :id="'install-mode-' + entry.id" :key="entry.id"
        type="button" role="tab" :aria-selected="entry.id === mode"
        :aria-controls="'install-panel-' + entry.id" :tabindex="entry.id === mode ? 0 : -1"
        @click="mode = entry.id"
      >{{ entry.name }}</button>
    </div>
    <div v-show="mode === 'bundle'" id="install-panel-bundle"
      :role="hydrated ? 'tabpanel' : undefined" :aria-labelledby="hydrated ? 'install-mode-bundle' : undefined">
      <CopyCommand :command="preview?.command ?? 'npx agentpolyfill add'" :label="preview ? 'Bundle ' + preview.name : 'Bundle polyfills with your plugin'" />
      <p class="requirements">Run in your plugin folder with <strong>Node.js 18+</strong>.</p>
      <div class="next-step">
        <span v-if="!preview">Choose features in the terminal.</span>
        <a v-else class="setup-link" :href="matrix">{{ preview.advice }} <span class="vpi-arrow-right" aria-hidden="true" /></a>
        <a class="setup-link" href="/guide/plugin-authors">Plugin author guide <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
    </div>

    <div v-if="hydrated" v-show="mode === 'install'" id="install-panel-install" role="tabpanel" aria-labelledby="install-mode-install">
      <label class="host">
        <span>Agent</span>
        <select v-model="selected">
          <option v-for="entry in installers" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select>
        <span class="vpi-chevron-down" aria-hidden="true" />
      </label>
      <div aria-live="polite" class="instructions">
        <CopyCommand v-if="command" :key="host.id" :command="command"
          :label="host.name + ' setup for ' + contents"
          :overview="overview">
          <template v-if="codex" #details>
            <p>{{ contents }}</p>
            <p>{{ preview?.id === 'files' ? 'Terminal · Codex 0.172+ · Node.js 20.3+' : host.note }}</p>
          </template>
        </CopyCommand>
        <p v-if="preview && !command" class="note">{{ preview.advice }}</p>
        <p v-else-if="!codex" class="note">
          <strong v-if="contents">Includes {{ contents }}. </strong>{{ host.note }}
        </p>
        <a class="setup-link" :href="agentGuide(host.id)">
          {{ codex && !preview ? 'Choose individual plugins in the Codex guide' : host.name + ' setup' }}
          <span class="vpi-arrow-right" aria-hidden="true" />
        </a>
      </div>
    </div>
    <div v-if="preview" class="preview-links">
      <button type="button" class="setup-link" @click="$emit('example')">
        {{ preview.name }} {{ preview.id === 'files' ? 'example' : 'demo' }}
        <span class="vpi-arrow-down" aria-hidden="true" />
      </button>
      <span v-if="preview.id === 'files'">Experimental</span>
      <span v-else-if="preview.id === 'ard'">Separate protocol</span>
      <a v-if="mode === 'install'" :href="matrix" class="setup-link">Check compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
    </div>
  </div>
</template>

<style scoped>
.ap-install { scroll-margin-top: calc(var(--vp-nav-height) + 16px); }
.preview-links {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 18px;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
.preview-links .setup-link { min-height: 42px; }
@media (max-width: 440px) {
  .ap-install:has(.preview-links) #install-panel-bundle :deep(.ap-cmd code) { font-size: clamp(13px, 3.85vw, 16px); }
  #install-panel-bundle :deep(.ap-cmd) { gap: 4px; }
  .preview-links { gap: 0 12px; }
}
.modes {
  display: flex;
  border-bottom: 1px solid var(--ap-rule);
  margin-bottom: 12px;
}
.modes a { display: grid; place-items: center; text-align: center; }
.modes a:hover { text-decoration: underline; }
.modes :is(button, a) {
  min-height: 44px;
  flex: 1;
  padding: 8px 3px;
  margin: 0 -1px -1px 0;
  font-size: clamp(14px, 1.35cqw, 23px);
  font-weight: 560;
  letter-spacing: -0.015em;
  line-height: 1.2;
  border: 1px solid var(--ap-rule);
  border-radius: 0.55em 0.55em 0 0;
  transition: background-color 150ms, color 150ms;
}
.modes :is(button, a):hover { background: var(--vp-c-default-soft); }
.modes a:first-child, .modes button[aria-selected='true'] {
  position: relative;
  font-weight: 700;
  color: white;
  border-color: transparent;
  background: var(--ap-active);
}
.modes :is(button, a):focus-visible { z-index: 1; }
.ap-install :deep(.ap-cmd) {
  position: relative;
  background: transparent;
  border-color: color-mix(in srgb, var(--vp-c-text-1) 40%, var(--ap-rule));
  padding: 4px 6px 4px max(12px, 1.5cqw);
  min-height: max(54px, 4cqw);
  font-size: clamp(16px, 1.5cqw, 25px);
}
.ap-install :deep(.ap-cmd button) {
  position: relative;
  min-width: 21%;
  min-height: 44px;
  font-size: clamp(14px, 1.12cqw, 19px);
}
.ap-install :deep(.ap-cmd button)::before {
  content: '';
  position: absolute;
  left: -1px;
  height: 62%;
  border-left: 1px solid var(--ap-rule);
}
.requirements, .next-step, .note {
  font-size: clamp(14px, 1.06cqw, 17px);
  line-height: 1.45;
  color: var(--vp-c-text-2);
}
.requirements strong, .note strong { font-weight: 600; color: var(--vp-c-text-1); }
.requirements strong { white-space: nowrap; }
.next-step {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
}
.setup-link {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  font-size: clamp(15px, 1.15cqw, 20px);
  line-height: 1.45;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--vp-c-brand-1);
}
.setup-link:hover { text-decoration: underline; text-underline-offset: 4px; }
.setup-link span { flex: none; }
.host {
  display: flex;
  align-items: center;
  position: relative;
  gap: 14px;
  font-size: max(15px, 1.06cqw);
  font-weight: 580;
}
.host select {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 40px 0 12px;
  border: 1px solid var(--ap-rule);
  border-radius: 7px;
  background: var(--vp-c-bg);
  cursor: pointer;
  font: inherit;
  color: inherit;
  appearance: none;
}
.host select:hover { border-color: var(--vp-c-text-2); }
.host .vpi-chevron-down { pointer-events: none; position: absolute; right: 14px; }
#install-panel-install :deep(.ap-cmd) {
  align-items: flex-start;
  font-size: clamp(13px, 0.98cqw, 16px);
  padding-left: 12px;
}
#install-panel-install :deep(code) { padding-block: 10px; }
#install-panel-install :deep(.ap-cmd:not(.multiple) code) { font-size: clamp(13px, 0.93cqw, 16px); }
#install-panel-install :deep(button) { min-width: 44px; padding-inline: 10px; }
#install-panel-install :deep(.multiple button) {
  font-size: clamp(13px, 1.06cqw, 16px);
  font-weight: 620;
  white-space: nowrap;
}
#install-panel-install :deep(.multiple) { align-items: center; gap: 4px 8px; }
#install-panel-install :deep(.multiple .details) {
  flex-basis: 100%;
  font: 14px/1.45 var(--vp-font-family-base);
  color: var(--vp-c-text-2);
  padding-bottom: 6px;
}
.instructions > * + * { margin-top: 10px; }
/* White on the brighter orange needs a bold label of at least 18.67px. */
@container (min-width: 1384px) {
  .modes :is(button, a)[aria-selected='true'] { background: #e34a00; }
}
@media (min-width: 900px), (min-width: 560px) and (orientation: landscape) {
  /* The tabs and the command share the first row beneath the assembly. */
  .ap-install {
    display: grid;
    grid-template-columns: 44% 1fr;
    column-gap: 5cqw;
    row-gap: clamp(12px, 1.1cqw, 18px);
    align-items: start;
  }
  .modes {
    grid-area: 1 / 1;
    z-index: 1;
    min-height: max(54px, 4cqw);
    margin: 0;
  }
  #install-panel-bundle, #install-panel-install {
    display: grid;
    grid-area: 1 / 1 / 3 / 3;
    grid-template-columns: subgrid;
    grid-template-rows: subgrid;
    align-self: stretch;
    align-items: center;
  }
  .requirements, .host { grid-area: 2 / 1; }
  #install-panel-bundle :deep(.ap-cmd) { grid-area: 1 / 2; }
  .next-step { grid-area: 2 / 2; }
  #install-panel-install {
    grid-template-rows: max(54px, 4cqw) auto;
    row-gap: inherit;
    align-items: start;
  }
  .instructions { grid-area: 1 / 2 / 3; }
  .note:first-child { font-size: clamp(16px,1.2cqw,20px); }
}
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .modes :is(button, a) { font-size: clamp(13px, 3.7vw, 17px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(15px, 4.35vw, 20px); }
  .host { font-size: 16px; }
  .requirements { margin-block: 10px 4px; }
  .instructions { margin-top: 10px; }
  .next-step .setup-link { min-height: 32px; }
}
@media (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  .ap-install { grid-template-columns: 47% 1fr; column-gap: 3cqw; }
  .modes button { font-size: clamp(12px, 2cqw, 15px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(13px, 2.2cqw, 16px); }
}
@media (max-width: 480px), (min-width: 560px) and (max-width: 1350px) {
  .ap-install :deep(.ap-cmd:not(.multiple) button) { min-width: 44px; }
  #install-panel-install :deep(.ap-cmd:not(.multiple) button span) { display: none; }
}
@media (max-width: 430px), (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  #install-panel-bundle :deep(button span) { display: none; }
}
@media (max-width: 479px) and (max-height: 660px) {
  .modes { margin-bottom: 8px; }
  .instructions { margin-top: 8px; }
  #install-panel-install :deep(code) { padding-block: 4px; }
}
@media (min-width: 560px) and (orientation: landscape) and (max-height: 490px) {
  .ap-install { row-gap: 6px; }
  .modes { min-height: 44px; }
  #install-panel-install { grid-template-rows: 44px auto; }
  .ap-install :deep(.ap-cmd) { padding-block: 2px; min-height: 50px; }
  #install-panel-install :deep(code) { padding-block: 4px; }
}
</style>

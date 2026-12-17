<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  agentGuide, coverage, defaultFeatureLabel, features, installers, previewFeature, requirements, type Installer, type Mode,
} from './setup'
import CopyCommand from './CopyCommand.vue'

type Panel = 'agent' | 'feature' | 'commands'
const props = defineProps<{
  mode: Mode; agent: string; host: Installer; command?: string; matrix: string
}>()
const selected = defineModel<string>('selected', { required: true })
const feature = defineModel<string>('feature', { required: true })
const dialog = ref<HTMLDialogElement>()
const panel = ref<Panel>('agent')
const titles = { agent: 'Choose an agent', feature: 'Choose a polyfill', commands: 'Install in Codex' }
type Option = { id: string; name: string; note: string }
type Group = { title: string; options: Option[] }
const groups = computed<Group[]>(() => {
  if (panel.value === 'feature') {
    const options = features.map(item => {
      const status = props.agent ? previewFeature(props.mode, props.host, item.id, props.agent)?.status : ''
      const note = [item.id === 'files' ? 'Experimental' : item.id === 'ard' ? 'Separate protocol' : '', status]
      return { ...item, note: note.filter(Boolean).join(' · ') }
    })
    return [{ title: '', options: [{ id: '', name: defaultFeatureLabel(props.mode), note: '' }, ...options] }]
  }
  const bundle = props.mode === 'bundle'
  const available: Option[] = bundle ? [{ id: '', name: 'Auto-detect', note: '' }] : []
  const other: Option[] = []
  const unavailable: Option[] = []
  for (const host of installers) {
    const row = coverage.find(item => item.anchor === host.id)!
    const preview = previewFeature(props.mode, host, props.feature, host.id)
    const note = bundle && !row.features.some(item => item.bundle) ? 'Agent install only' : ''
    const options = preview?.unavailable ? unavailable : preview && !preview.command ? other : available
    options.push({ id: host.id, name: row.name, note: preview?.unavailable ? '' : preview?.status || note })
  }
  return [
    { title: props.feature ? (bundle ? 'Bundle with your plugin' : 'Install with a command') : '', options: available },
    { title: 'Built in or separate setup', options: other },
    { title: 'No documented support', options: unavailable },
  ].filter(group => group.options.length)
})
const commands = computed(() => props.command?.split('\n') ?? [])
const current = computed(() => panel.value === 'agent' ? props.agent : feature.value)

async function open(name: Panel) {
  panel.value = name
  await nextTick()
  dialog.value?.showModal()
  const recovering = name === 'agent' && props.agent &&
    previewFeature(props.mode, props.host, feature.value, props.agent)?.unavailable
  dialog.value?.querySelector<HTMLButtonElement>(recovering ? '.choices button' : 'button[aria-pressed=true]')?.focus()
}
function choose(id: string) {
  if (panel.value === 'agent') selected.value = id
  else feature.value = id
  dialog.value?.close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" aria-labelledby="setup-heading" class="chooser"
    @click.self="dialog?.close()">
    <div class="sheet">
      <header>
        <h2 id="setup-heading">{{ titles[panel] }}</h2>
        <button type="button" aria-label="Close" class="close" @click="dialog?.close()">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m4 4 12 12M4 16 16 4" stroke="currentColor" stroke-width="1.7" />
          </svg>
        </button>
      </header>
      <div v-if="panel === 'commands' && command" class="review">
        <p>{{ requirements(host, feature) }}<template v-if="!feature || feature === 'skills'"> · Skills tested on Codex 0.172</template></p>
        <h3>Add the marketplace once</h3>
        <CopyCommand :command="commands[0]" label="Add the marketplace" />
        <h3>{{ feature ? 'Install the plugin' : 'Install the plugins' }}</h3>
        <div class="plugins">
          <CopyCommand v-for="line in commands.slice(1)" :key="line" :command="line" :label="line" />
        </div>
        <a :href="agentGuide(host.id)">Codex guide <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
      <template v-else>
        <div v-for="group in groups" :key="group.title" class="choices" role="group" :aria-label="group.title || titles[panel]">
          <h3 v-if="group.title">{{ group.title }}</h3>
          <button v-for="option in group.options" :key="option.id" type="button"
            :aria-pressed="option.id === current" :data-value="option.id" @click="choose(option.id)">
            <svg v-if="panel === 'agent'" class="client-mark" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
              <use v-if="option.id" :href="'/agents.svg#' + option.id" width="24" height="24" />
              <g v-else stroke="currentColor" stroke-width="1.8" fill="none">
                <path d="m7 11 8-5m2 2v8M7 13l8 5" />
                <circle cx="5" cy="12" r="3"/><circle cx="17" cy="5" r="3"/><circle cx="17" cy="19" r="3"/>
              </g>
            </svg>
            <span>{{ option.name }}<small v-if="option.note">{{ option.note }}</small></span>
            <svg v-if="option.id === current" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m3 10 5 5 9-10" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
        </div>
        <footer>
          <span>{{ mode === 'install' ? 'Install in an agent' : 'Bundle in a plugin' }}</span>
          <a :href="matrix">Compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
        </footer>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.chooser {
  position: fixed;
  inset: 0;
  margin: auto;
  border: 1px solid var(--vp-c-border);
  width: min(560px, 94vw);
  max-width: none;
  max-height: 92dvh;
  padding: 0;
  overscroll-behavior: contain;
  color: var(--vp-c-text-1);
  background: var(--ap-paper);
  border-radius: 15px;
  box-shadow: 0 20px 72px rgb(22 13 4 / 22%);
}
.chooser::backdrop { background: rgb(15 11 8 / 52%); }
:global(html:has(.chooser[open])) { overflow: hidden; }
.sheet { padding: 18px 26px 16px; }
header, footer, .choices button { display: flex; align-items: center; justify-content: space-between; }
header { margin-bottom: 14px; }
h2 { font-size: clamp(22px, 5.5vw, 28px); line-height: 1.2; font-weight: 765; letter-spacing: -.035em; }
.close { display: grid; place-items: center; width: 44px; height: 44px; margin-right: -10px; border-radius: 50%; }
.close:hover, .choices button:hover { background: var(--vp-c-default-soft); }
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 12px; }
.choices h3 { grid-column: 1 / -1; margin: 12px 0 6px; color: var(--vp-c-text-2); font-size: 14px; }
.choices button {
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: left;
  min-height: 50px;
  padding: 10px;
  font-weight: 560;
  font-size: 16px;
  letter-spacing: -.018em;
  line-height: 1.25;
  border-radius: 7px;
}
.choices button[aria-pressed="true"] { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); }
.choices button svg { flex-shrink: 0; }
.client-mark { margin-right: .68em; }
.choices button span { flex: 1; }
.choices small { display: block; color: var(--vp-c-text-2); margin-top: 3px; font-size: 13px; font-weight: 450; }
footer { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--vp-c-divider); }
footer, .review p { font-size: 14px; color: var(--vp-c-text-2); }
a { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; min-height: 40px; font-weight: 600; color: var(--vp-c-brand-1); }
a:hover { text-decoration: underline; }
h3 { margin: 20px 0 9px; font-size: 16px; font-weight: 680; }
.review a { margin-top: 10px; }
.review :deep(.ap-cmd) { font-size: 13px; }
.review :deep(.copy-command span) { display: none; }
.plugins { border: 1px solid var(--ap-rule); border-radius: 9px; background: var(--vp-c-bg-soft); }
.plugins :deep(.ap-cmd) { background: none; border: 0; border-radius: 0; }
.plugins :deep(.ap-cmd + .ap-cmd) { border-top: 1px solid var(--vp-c-divider); }
.review :deep(.copy-command) { min-width: 44px; min-height: 44px; }
@media (max-width: 520px) {
  .sheet { padding: 12px 16px; }
  header { margin-bottom: 8px; }
  .choices { column-gap: 9px; }
  .choices button { font-size: 14px; padding: 9px 5px; }
  .client-mark { width: 17px; height: 17px; margin-right: .45em; }
  footer, a { font-size: 13px; }
  .review :deep(.ap-cmd) { padding: 3px 4px 3px 10px; gap: 4px; }
}
@media (max-width: 360px) {
  .sheet { padding-inline: 10px; }
  .choices { column-gap: 6px; }
  .choices button { padding-inline: 3px; }
  .choices button svg:last-child { width: 16px; }
}
</style>

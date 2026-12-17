<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import CopyCommand from './CopyCommand.vue'
import { agentGuide, type Installer, type Mode, type Preview } from './setup'

const props = defineProps<{ host: Installer; preview: Preview; matrix: string; command?: string }>()
defineEmits<{ review: [] }>()
const modes = [
  { id: 'bundle', name: 'Bundle in a plugin', href: '/guide/plugin-authors' },
  { id: 'install', name: 'Install in an agent', href: '/guide/getting-started#install' },
] as const
const mode = defineModel<Mode>('mode', { required: true })
const hydrated = ref(false)
onMounted(() => (hydrated.value = true))

const bundle = computed(() => mode.value === 'bundle')
const guide = computed(() => bundle.value ? modes[0].href : agentGuide(props.host.id))
const review = computed(() => props.command?.includes('\n'))
const hint = computed(() => {
  if (!props.command) return props.preview?.advice || (bundle.value
    ? 'Use a separate install for ' + props.host.name + '.' : props.host.note)
  if (bundle.value) return 'Plugin folder · Node.js 18+'
  if (review.value) return props.preview ? 'Marketplace + ' + props.preview.name : 'Marketplace + ' + props.host.includes?.length + ' plugins'
  return props.host.note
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
        <p>{{ hint }}</p>
        <a :href="bundle && !preview ? agentGuide(host.id) : guide">{{ bundle && !preview ? host.name + ' setup' : 'Guide' }}
          <span class="vpi-arrow-right" aria-hidden="true" />
        </a>
      </div>
      <span role="status" class="visually-hidden">{{ preview?.advice || hint }}</span>
    </div>
    <div class="help">
      <span v-if="command">{{ hint }}</span>
      <span v-if="preview?.id === 'files'">Experimental</span>
      <span v-else-if="preview?.id === 'ard'">Separate protocol</span>
      <a v-if="command" :href="guide">{{ bundle ? 'Plugin author guide' : host.name + ' guide' }}
        <span class="vpi-arrow-right" aria-hidden="true" />
      </a>
      <a v-if="preview || !command" :href="matrix">Compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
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
.ap-install :deep(code) { line-height: 1.38; letter-spacing: -.025em; text-wrap: balance; }
.ap-install :deep(code) { padding-right: 4px; }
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
.ap-install :deep(.ap-cmd .error) { position: absolute; top: 100%; left: 0; padding-block: 6px; }
#setup-result:has(.error) { margin-bottom: 46px; }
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
.notice, .help { display: flex; align-items: center; flex-wrap: wrap; gap: 0 18px; }
.notice { font-size: clamp(16px, 1.2cqw, 20px); line-height: 1.4; min-height: 58px; }
.notice p { flex: 1 1 220px; }
.help {
  grid-column: 1 / -1;
  font-size: clamp(14px,1.02cqw,17px);
  color: var(--vp-c-text-2);
  line-height: 1.38;
  padding-top: 6px;
}
.help a:first-of-type { margin-left: auto; }
.help a,.notice a {
  display: inline-flex;
  align-items: center;
  gap: .48em;
  font-weight: 550;
  min-height: 34px;
  color: var(--vp-c-brand-1);
}
.help a:hover,.notice a:hover { text-decoration: underline; text-underline-offset: 3px; }
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .ap-install { grid-template-columns: minmax(0,1fr); border-top: 0; padding: 0 0 12px; gap: 8px; }
  .modes { justify-content: space-between; gap: 10px; }
  .modes :is(button,a) { font-size: clamp(14px,4.18vw,20px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(14px,4.15vw,18px); }
  .help { padding: 0; gap: 0 12px; font-size: 13px; }
  .help a:first-of-type { margin-left: 0; }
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

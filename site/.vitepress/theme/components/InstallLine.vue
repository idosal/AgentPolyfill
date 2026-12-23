<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import CopyCommand from './CopyCommand.vue'
import { agentGuide, coverage, needsProbeConfig, requirements, type Installer, type Mode, type Preview } from './setup'

const props = defineProps<{ agent: string; host: Installer; preview: Preview; matrix: string; command?: string; auto: boolean }>()
defineEmits<{ review: [trigger: EventTarget | null]; choose: [trigger: EventTarget | null] }>()
const mode = defineModel<Mode>('mode', { required: true })
const hydrated = ref(false)
onMounted(() => (hydrated.value = true))

const bundle = computed(() => mode.value === 'bundle')
const checkout = computed(() => bundle.value && props.agent === 'cursor-ide')
const config = computed(() => props.auto && needsProbeConfig(props.agent))
const publisher = computed(() => coverage.find(row => row.anchor === props.agent)?.publisher)
const guide = computed(() => {
  if (!bundle.value) return agentGuide(props.host.id)
  if (config.value) return '/guide/plugin-authors#server-configuration'
  return '/guide/plugin-authors' + (publisher.value ? '#' + publisher.value : '')
})
const guideName = computed(() => {
  if (!bundle.value) return props.host.name + ' guide'
  if (config.value) return 'Set up dev.json'
  return props.agent ? props.host.name + ' author guide' : 'Plugin author guide'
})
const review = computed(() => props.command?.includes('\n'))
const hint = computed(() => {
  if (checkout.value) return props.preview?.advice || 'Use the CLI in the AgentPolyfill repository to bundle for Cursor.'
  if (!props.command) return props.preview?.advice || (bundle.value
    ? 'Use a separate install for ' + props.host.name + '.' : props.host.note)
  if (config.value) return 'List your MCP servers in dev.json.'
  if (props.auto) return 'Node.js\u00a018+'
  return bundle.value ? 'Plugin folder · Node.js\u00a018+' : requirements(props.host, props.preview?.id)
})
const discovery = 'Run in your plugin folder. It reads your servers’ code and starts none of them.'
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
</script>

<template>
  <div class="ap-install">
    <nav v-if="!hydrated" aria-label="Set up AgentPolyfill">
      <a href="/guide/plugin-authors">Bundle in a plugin</a>
      <a href="/guide/getting-started#install">Install in an agent</a>
    </nav>
    <div id="setup-result" :role="hydrated ? 'tabpanel' : undefined"
      :aria-labelledby="hydrated ? 'install-mode-' + mode : undefined">
      <CopyCommand v-if="command" :command="command" :label="bundle ? 'Bundle in your plugin' : host.name + ' setup'">
        <template v-if="review" #summary>
          <button class="inspect" type="button" aria-haspopup="dialog" @click="$emit('review', $event.currentTarget)">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m3 4 6 6-6 6m8-1h7" /></svg>
            <span class="wide-label">Review commands</span>
            <span class="compact-label">View {{ command.split('\n').length }} commands</span>
          </button>
        </template>
      </CopyCommand>
      <div v-else class="notice">
        <p>{{ hint }}<template v-if="preview?.unavailable && preview.id === 'files'"> Files is experimental.</template></p>
        <div v-if="preview?.unavailable" class="alternatives">
          <button type="button" @click="$emit('choose', $event.currentTarget)" aria-haspopup="dialog">Choose another agent</button>
          <a :href="matrix">See {{ preview.name }} support <span class="vpi-arrow-right" aria-hidden="true" /></a>
        </div>
        <a v-else-if="checkout" :href="guide">{{ guideName }} <span class="vpi-arrow-right" aria-hidden="true" /></a>
        <button v-else-if="bundle && (!preview || preview.separate)" type="button" @click="mode = 'install'">Install in {{ host.name }}</button>
        <button v-else-if="preview?.needsBundle" type="button" @click="mode = 'bundle'">Bundle in a plugin</button>
        <a v-else :href="agentGuide(host.id)">{{ host.name }} guide <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
      <span role="status" class="visually-hidden">{{ auto && command ? discovery : preview?.advice || hint }} {{ includes }}</span>
    </div>
    <div v-if="!preview?.unavailable" class="help">
      <span v-if="auto && command" class="discovery">{{ discovery }}</span>
      <div class="meta">
        <span v-if="command">{{ hint }}</span>
        <span v-if="preview?.id === 'files'">Experimental</span>
        <span v-else-if="preview?.id === 'ard'">Separate protocol</span>
      </div>
      <span v-if="includes" class="scope">{{ includes }}<template v-if="preview?.id === 'events' && host.id === 'claude-code'"> · Adds webhooks</template></span>
      <a v-if="individual" :href="individual">Install {{ preview?.name }} only <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <a v-else-if="command" :href="guide">{{ guideName }}
        <span class="vpi-arrow-right" aria-hidden="true" />
      </a>
      <a v-if="!command" :href="matrix">Compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
    </div>
  </div>
</template>

<style scoped>
.ap-install { min-width: 0; }
#setup-result { scroll-margin-bottom: 72px; }
.ap-install nav { display: flex; justify-content: space-between; gap: 12px; }
.ap-install nav a {
  display: flex;
  align-items: center;
  color: var(--vp-c-brand-1);
  min-height: 44px;
  font-weight: 620;
}
.ap-install :deep(.ap-cmd) {
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  font-size: clamp(15px, 1.35cqw, 21px);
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
.ap-install :deep(.ap-cmd.long code) { font-size: clamp(13px,1.12cqw,17px); text-wrap: balance; }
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
.notice, .meta { display: flex; align-items: center; flex-wrap: wrap; gap: 0 16px; }
.meta { flex: 1; text-wrap: pretty; }
.discovery { flex-basis: 100%; padding-top: 6px; text-wrap: balance; }
.alternatives { display: flex; flex-wrap: wrap; align-items: center; column-gap: 16px; font-size: clamp(14px, 1.08cqw, 17px); }
.notice .alternatives a { color: var(--vp-c-text-2); }
.alternatives button { font-weight: 660; }
.scope { order: 1; flex-basis: 100%; }
.notice button { color: var(--vp-c-brand-1); }
.notice { font-size: clamp(16px, 1.2cqw, 20px); line-height: 1.4; min-height: 58px; }
.notice p { flex: 1 1 220px; }
.help {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 12px;
  font-size: clamp(13px,1.03cqw,16px);
  color: var(--vp-c-text-2);
  line-height: 1.4;
  padding: 4px 2px 0;
}
.help a, .notice a, .notice button {
  display: inline-flex;
  align-items: center;
  gap: .48em;
  font-weight: 550;
  min-height: 40px;
}
.help a, .notice a { color: var(--vp-c-brand-1); }
.help a:hover, .notice :is(a,button):hover { text-decoration: underline; text-underline-offset: 3px; }
.compact-label { display: none; }
@media (max-width: 1040px) {
  .wide-label { display: none; }
  .compact-label { display: inline; }
  .ap-install :deep(.copy-command span) { display: none; }
  .ap-install :deep(.ap-cmd .copy-command) { padding-inline: 10px; }
}
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .ap-install :deep(.ap-cmd) { font-size: clamp(14px,4.15vw,18px); }
  .help { padding-top: 4px; column-gap: 8px; }
  .help:has(.scope) { row-gap: 4px; }
  .help:has(.scope) .meta { flex-basis: 100%; }
  .scope { order: 0; }
  .help:has(.scope) a { margin-top: -4px; }
}
@media (max-width: 350px) {
  .ap-install :deep(.ap-cmd) { font-size: 13px; padding-left: 9px; gap: 4px; }
  .help:not(:has(.discovery)) .meta { flex-basis: 100%; }
}
@media (max-height: 760px) {
  .discovery { padding-top: 4px; line-height: 1.25; }
}
@media (min-width:560px) and (max-width:899px) and (orientation:landscape) {
  .ap-install :deep(.ap-cmd) { font-size: clamp(13px,2.15vw,16px); padding: 3px 4px 3px 10px; }
  .help { padding: 0; }
  .ap-install :deep(.ap-cmd.long code) { line-height: 1.25; padding-block: 0; }
}
</style>

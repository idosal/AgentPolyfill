<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import {
  agentGuide, coverage, defaultFeatureLabel, features, installers, needsProbeConfig, previewFeature, requirements, type Installer, type Mode,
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
const layout = ref<'popover' | 'sheet' | 'review'>('popover')
const titles = { agent: 'Choose an agent', feature: 'Choose a polyfill', commands: 'Install in Codex' }
const commands = computed(() => props.command?.split('\n') ?? [])
const current = computed(() => panel.value === 'agent' ? props.agent : feature.value)
const bundle = computed(() => props.mode === 'bundle')
const context = computed(() => panel.value === 'agent'
  ? feature.value === 'guided' ? 'Guided setup' : features.find(f => f.id === feature.value)?.name
  : coverage.find(row => row.anchor === props.agent)?.name)

const icons: Record<string, string> = {
  auto: 'M3 8V4h5m8 0h5v4m0 8v4h-5M8 20H3v-4 M3 12h18',
  guided: 'M3 5h18v14H3z M7 9l3 3-3 3m6 0h4',
  default: 'M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  events: 'M2 12h5l3-8 4 16 3-8h5',
  skills: 'M2 5q5-2 10 1v14q-5-3-10-1z M12 6q5-3 10-1v14q-5-2-10 1',
  'server-cards': 'M4 7h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2z M6 4h12 M6 12h5M6 16h7 M17 12h.4',
  tasks: 'M10 3a9 9 0 1 0 5 .4 M8 11l4 4 9-10',
  apps: 'M3 4h18v16H3zM3 9h18 M9 9v11 M6 6.5h.1 M9 6.5h.1',
  files: 'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4',
  ard: 'M12 2.5a9.5 9.5 0 1 0 .01 0z M16.5 7.5l-3 6-6 3 3-6z',
}

type Option = { id: string; name: string; note?: string; qualifier?: string; unavailable?: boolean }
const options = computed<Option[]>(() => {
  if (panel.value === 'feature') {
    const choices = features.map(item => {
      const result = props.agent ? previewFeature(props.mode, props.host, item.id, props.agent) : undefined
      const count = coverage.filter(row => row.features.some(f => f.id === item.id && f.bundle)).length
      const qualifier = item.id === 'files' ? 'Experimental' : item.id === 'ard' ? 'Separate protocol' : ''
      return { ...item, qualifier, note: result?.status ?? count + ' agents', unavailable: result?.unavailable }
    })
    const defaults = [{ id: '', name: defaultFeatureLabel(props.mode) }]
    if (bundle.value) defaults.push({ id: 'guided', name: 'Guided setup' })
    return [...defaults, ...choices]
  }

  const available: Option[] = bundle.value ? [{ id: '', name: 'Detect from plugin' }] : []
  const other: Option[] = []
  const unavailable: Option[] = []
  for (const host of installers) {
    const row = coverage.find(item => item.anchor === host.id)!
    const result = previewFeature(props.mode, host, feature.value, host.id)
    const direct = result ? !!result.command : bundle.value ? row.features.some(f => f.bundle) : !!host.command
    const bundleNote = !direct ? 'Install only' : host.id === 'cursor-ide' ? 'Source guide'
      : !feature.value && needsProbeConfig(host.id) ? 'Needs config' : ''
    const note = result?.status ?? (bundle.value ? bundleNote : (direct ? 'Command' : 'Guide'))
    const group = result?.unavailable ? unavailable : direct ? available : other
    group.push({ id: host.id, name: row.name, note, unavailable: result?.unavailable })
  }
  return [...available, ...other, ...unavailable]
})

let trigger: HTMLElement | undefined
let listeners: AbortController | undefined

function dismiss(restore = true) {
  listeners?.abort()
  trigger?.setAttribute('aria-expanded', 'false')
  dialog.value?.close()
  if (restore) trigger?.focus({ preventScroll: true })
  trigger = undefined
}
onBeforeUnmount(() => dismiss(false))

// The caption and the physical key share a button. Keep the popover below the
// sticky header while either part is visible, even when the caption has scrolled away.
function position() {
  const box = dialog.value
  if (!box || !trigger) return
  const key = trigger.getBoundingClientRect()
  const caption = trigger.querySelector('.legend')
  const rect = caption?.getBoundingClientRect() ?? key
  const nav = document.querySelector('.VPNav')?.getBoundingClientRect().bottom ?? 0
  if (Math.max(key.bottom, rect.bottom) <= Math.max(0, nav) || Math.min(key.top, rect.top) >= innerHeight) {
    return dismiss(false)
  }

  const edge = 12
  const minTop = Math.max(edge, nav + 8)
  const width = document.documentElement.clientWidth
  const start = panel.value === 'agent' ? rect.left : rect.right - box.offsetWidth
  const left = Math.max(edge, Math.min(start, width - box.offsetWidth - edge))
  const resultTop = document.getElementById('setup-result')?.getBoundingClientRect().top ?? innerHeight
  const bottom = caption ? Math.min(innerHeight - edge, resultTop - 10) : innerHeight - edge
  const below = Math.max(minTop, rect.bottom + 8)
  const roomAbove = rect.top - minTop - 10
  const roomBelow = bottom - below
  const above = roomAbove > roomBelow && (!caption || roomBelow < 240)
  const room = above ? roomAbove : roomBelow
  box.style.left = left + 'px'
  box.style.maxHeight = Math.min(innerHeight - minTop - edge, Math.max(200, room)) + 'px'
  const top = above ? rect.top - 10 - box.offsetHeight : Math.min(below, innerHeight - edge - box.offsetHeight)
  box.style.top = Math.max(minTop, top) + 'px'
}

function outside(event: Event) {
  if (!(event.target instanceof Node) || dialog.value?.contains(event.target) || trigger?.contains(event.target)) return
  dismiss(false)
}

async function open(name: Panel, source: EventTarget | null) {
  if (!(source instanceof HTMLElement)) return
  if (dialog.value?.open) {
    const same = trigger === source
    dismiss(false)
    if (same) return
  }
  const compact = matchMedia('(max-width: 899px), (max-width: 1024px) and (pointer: coarse)')
  layout.value = compact.matches ? 'sheet' : name === 'commands' ? 'review' : 'popover'
  panel.value = name
  await nextTick()
  const box = dialog.value
  if (!box) return
  trigger = source
  trigger.setAttribute('aria-expanded', 'true')
  listeners = new AbortController()
  const { signal } = listeners
  compact.addEventListener('change', () => dismiss(), { signal })
  box.removeAttribute('style')
  if (layout.value === 'popover') {
    box.show()
    position()
    if (!box.open) return
    document.addEventListener('pointerdown', outside, { signal, capture: true })
    document.addEventListener('focusin', outside, { signal })
    window.addEventListener('resize', position, { signal })
    window.addEventListener('scroll', position, { signal, passive: true })
  } else {
    box.showModal()
  }
  const recovering = name === 'agent' && options.value.some(o => o.id === current.value && o.unavailable)
  const active = box.querySelector<HTMLButtonElement>(recovering ? '.choices button' : '[aria-pressed=true]')
  active?.focus({ preventScroll: true })
  active?.scrollIntoView({ block: 'nearest' })
}

async function choose(id: string) {
  const opener = trigger
  if (panel.value === 'agent') selected.value = id
  else feature.value = id
  dismiss()
  await nextTick()
  // The recovery action disappears once the newly selected agent works.
  if (!opener?.isConnected) document.querySelector<HTMLElement>('#setup-result :is(button,a)')?.focus({ preventScroll: true })
}

function navigate(event: KeyboardEvent) {
  const buttons = [...dialog.value!.querySelectorAll<HTMLButtonElement>('.choices button')]
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  const columns = panel.value === 'agent' ? 3 : 1
  const next: Record<string, number> = {
    ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - columns, ArrowDown: index + columns,
    Home: 0, End: buttons.length - 1,
  }
  if (!Object.hasOwn(next, event.key)) return
  event.preventDefault()
  buttons[next[event.key]]?.focus()
}

let startY = 0
function drag(event: PointerEvent) {
  if (layout.value !== 'sheet' || !dialog.value) return
  const header = event.currentTarget as HTMLElement
  if (event.type === 'pointerdown') {
    if ((event.target as Element).closest('button')) return
    header.setPointerCapture(event.pointerId)
    startY = event.clientY
  } else if (header.hasPointerCapture(event.pointerId)) {
    const offset = Math.max(0, event.clientY - startY)
    dialog.value.style.translate = event.type === 'pointermove' ? '0 ' + offset + 'px' : ''
    if (event.type === 'pointerup' && offset > 60) dismiss()
  }
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" id="setup-chooser" aria-labelledby="setup-heading" class="chooser"
    :class="[layout, panel]" @click.self="dismiss()" @cancel.prevent="dismiss()"
    @keydown.esc.stop.prevent="dismiss()">
    <div class="surface">
      <header @pointerdown="drag" @pointermove="drag" @pointerup="drag" @pointercancel="drag">
        <h2 id="setup-heading">{{ titles[panel] }}</h2>
        <button type="button" aria-label="Close" class="close" @click="dismiss()">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m4 4 12 12M4 16 16 4" stroke="currentColor" stroke-linecap="round" stroke-width="1.7" />
          </svg>
        </button>
      </header>
      <div v-if="panel === 'commands' && command" class="review-content">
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
        <div class="choices" :class="{ strategies: panel === 'feature' && bundle }" role="group" :aria-label="titles[panel]" @keydown="navigate">
          <button v-for="option in options" :key="option.id" type="button" :class="{ unavailable: option.unavailable }"
            :aria-pressed="option.id === current" :data-value="option.id" @click="choose(option.id)">
            <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
              <use v-if="panel === 'agent' && option.id" :href="'/agents.svg#' + option.id" width="24" height="24" />
              <g v-else-if="panel === 'agent'" stroke="currentColor" stroke-width="1.8" fill="none">
                <path d="m7 11 8-5m2 2v8M7 13l8 5" />
                <circle cx="5" cy="12" r="3"/><circle cx="17" cy="5" r="3"/><circle cx="17" cy="19" r="3"/>
              </g>
              <path v-else :d="icons[option.id || (bundle ? 'auto' : 'default')]" stroke="currentColor"
                stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" fill="none" />
            </svg>
            <span>{{ option.name }}<small v-if="option.qualifier">{{ option.qualifier }}</small></span>
            <small v-if="option.note" class="note">{{ option.note }}</small>
            <svg v-if="option.id === current" class="tick" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m3 10 5 5 9-10" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" />
            </svg>
          </button>
        </div>
        <footer>
          <span>{{ context ? (bundle ? 'Bundle' : 'Install') + ' · ' + context : bundle ? 'Bundle in a plugin' : 'Install in an agent' }}</span>
          <a :href="matrix">Compatibility <span class="vpi-arrow-right" aria-hidden="true" /></a>
        </footer>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.chooser {
  --inset: 16px;
  position: fixed;
  margin: auto;
  inset: 0;
  width: min(560px, 94vw);
  max-width: none;
  max-height: 90dvh;
  padding: 0;
  color: var(--vp-c-text-1);
  background: var(--ap-paper);
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  box-shadow: 0 14px 42px rgb(25 15 6 / 18%), 0 3px 8px rgb(25 15 6 / 9%);
  overflow: hidden;
}
:global(.dark .chooser) { background: var(--vp-c-bg-alt); border-color: var(--vp-c-border); box-shadow: 0 12px 48px #0008; }
.chooser::backdrop { background: rgb(15 11 8 / 46%); }
:global(html:has(.chooser:modal)) { overflow: hidden; }
.popover {
  z-index: var(--vp-z-index-nav, 30);
  margin: 0;
  inset: auto;
  width: 384px;
  transform-origin: top left;
}
.popover.feature { width: 344px; transform-origin: top right; }
.surface {
  display: flex;
  flex-direction: column;
  max-height: inherit;
}
header, footer, .choices button { display: flex; align-items: center; }
header, footer { flex: none; justify-content: space-between; padding: 0 var(--inset); gap: 10px; }
header { min-height: 50px; }
h2 { font-size: 18px; line-height: 1.2; font-weight: 725; letter-spacing: -.03em; }
.close { display: grid; place-items: center; width: 36px; height: 36px; margin-right: -8px; border-radius: 50%; color: var(--vp-c-text-2); }
.close:hover, .choices button:hover { color: var(--vp-c-text-1); background: var(--vp-c-default-soft); }
.choices, .review-content { overflow-y: auto; overscroll-behavior: contain; }
.choices { padding: 2px 8px 8px; }
.choices button {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 34px;
  text-align: left;
  font-size: 14px;
  font-weight: 580;
  letter-spacing: -.014em;
  line-height: 1.2;
  padding: 5px 9px;
  gap: 10px;
  border-radius: 8px;
  -webkit-tap-highlight-color: transparent;
}
.choices button:focus-visible { outline-offset: -2px; }
.choices button[aria-pressed=true] { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.mark { width: 19px; height: 19px; flex: none; }
.tick { flex: none; }
.choices small { display: block; color: var(--vp-c-text-2); font-size: 12px; font-weight: 460; letter-spacing: 0; }
.choices .unavailable { color: var(--vp-c-text-3); }
.feature .note { margin-left: auto; text-align: right; max-width: 46%; text-wrap: balance; }
.feature .tick { margin-left: auto; }
.feature .note + .tick { margin-left: 0; }
.feature .choices span small { font-size: 11px; font-weight: 490; margin-top: 1px; }
.strategies { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 4px; }
.strategies button { grid-column: 1 / -1; }
.strategies button:nth-child(-n+2) { grid-column: auto; gap: 7px; padding-inline: 7px; margin-bottom: 4px; }
.strategies button:nth-child(-n+2) .tick { order: -1; margin-left: 0; width: 19px; }
.strategies button:nth-child(-n+2)[aria-pressed=true] .mark { display: none; }
.agent .choices { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); grid-auto-rows: max-content; gap: 3px; }
.agent .choices span { text-wrap: balance; }
.agent .choices button { flex-direction: column; justify-content: center; text-align: center; gap: 4px; min-height: 62px; padding: 4px 3px; }
.agent .mark { width: 23px; height: 23px; }
.agent .tick { position: absolute; right: 6px; top: 6px; width: 14px; }
.agent .note { font-size: 11.5px; margin-top: -3px; text-wrap: balance; }
footer { min-height: 44px; border-top: 1px solid var(--vp-c-divider); color: var(--vp-c-text-2); font-size: 13px; line-height: 1.25; }
a { display: inline-flex; flex: none; align-items: center; gap: 5px; min-height: 42px; font-weight: 600; color: var(--vp-c-brand-1); }
a:hover { text-decoration: underline; text-underline-offset: 3px; }
.review { --inset: 24px; padding-top: 10px; }
.review h2 { font-size: 25px; }
.review-content { padding: 0 var(--inset) 10px; }
.review-content p { color: var(--vp-c-text-2); font-size: 14px; }
.review-content h3 { margin: 16px 0 8px; font-size: 16px; font-weight: 680; }
.review-content a { margin-top: 8px; font-size: 14px; }
.review-content :deep(.ap-cmd) { font-size: 13px; }
.review-content :deep(.copy-command span) { display: none; }
.plugins { border: 1px solid var(--ap-rule); border-radius: 9px; background: var(--vp-c-bg-soft); }
.plugins :deep(.ap-cmd) { background: none; border: 0; border-radius: 0; }
.plugins :deep(.ap-cmd + .ap-cmd) { border-top: 1px solid var(--vp-c-divider); }
.review-content :deep(.copy-command) { min-width: 44px; min-height: 44px; }
.sheet {
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 560px);
  max-height: min(86dvh, 100dvh - env(safe-area-inset-top) - 20px);
  border-radius: 21px 21px 0 0;
  border-bottom: 0;
}
.sheet header { padding-top: 14px; padding-bottom: 4px; position: relative; touch-action: none; user-select: none; }
.sheet header::before { content: ''; position: absolute; top: 8px; left: calc(50% - 18px); width: 36px; height: 4px; border-radius: 4px; background: var(--ap-rule); }
.sheet h2 { font-size: 21px; }
.sheet .close { width: 44px; height: 44px; margin-right: -11px; }
.sheet .choices button { min-height: 48px; font-size: 16px; }
.sheet.agent .choices button { min-height: 71px; font-size: 14px; gap: 5px; padding-block: 7px; }
.sheet .mark { width: 21px; height: 21px; }
.sheet.agent .mark { width: 25px; height: 25px; }
.sheet .note { font-size: 13px; }
.sheet.agent .note { font-size: 12px; }
.sheet footer, .sheet .review-content { padding-bottom: max(8px, env(safe-area-inset-bottom)); }
.sheet footer { padding-top: 4px; }
.sheet a { min-height: 44px; }
@media (max-height: 600px) {
  .sheet.feature .choices button { min-height: 44px; padding-block: 4px; }
}
@media (max-width: 359px) {
  .sheet { --inset: 12px; }
  .agent .choices { padding-inline: 4px; gap: 1px; }
  .sheet.agent .choices button { font-size: 13px; }
  .sheet.feature .choices button { font-size: 14px; gap: 7px; }
}
@media (prefers-reduced-motion: no-preference) {
  .popover[open] { animation: unfold .14s cubic-bezier(.2,.78,.25,1); }
  .sheet[open] { animation: slide-up .23s cubic-bezier(.2,.78,.25,1); }
  .sheet[open]::backdrop { animation: dim .18s ease-out; }
  @keyframes unfold { from { opacity: 0; transform: translateY(-4px) scale(.985); } }
  @keyframes slide-up { from { transform: translateY(100%); } }
  @keyframes dim { from { opacity: 0; } }
}
</style>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{ command: string; label: string }>()
const hydrated = ref(false)
onMounted(() => (hydrated.value = true))
const caption = computed(() => {
  const count = props.command.split('\n').length
  const verb = state.value === 'copied' ? 'Copied' : 'Copy'
  return count > 1 ? verb + ' ' + count + ' commands' : verb
})
const state = ref<'idle' | 'copied' | 'failed'>('idle')
const code = ref<HTMLElement>()
let timer: ReturnType<typeof setTimeout> | undefined

function clear() {
  clearTimeout(timer)
  state.value = 'idle'
}

watch(() => props.command, clear)
onBeforeUnmount(clear)

async function copy() {
  const command = props.command
  clear()
  try {
    await navigator.clipboard.writeText(command)
    if (command !== props.command) return
    state.value = 'copied'
    timer = setTimeout(clear, 1800)
  } catch {
    if (command !== props.command) return
    state.value = 'failed'
    await nextTick()
    if (code.value) window.getSelection()?.selectAllChildren(code.value)
  }
}
</script>

<template>
  <div class="ap-cmd" :class="{ long: command.length > 37 }">
    <slot v-if="state !== 'failed'" name="summary">
      <code ref="code">{{ command }}</code>
    </slot>
    <code v-else ref="code">{{ command }}</code>
    <button v-if="hydrated" class="copy-command" type="button" :data-copied="state === 'copied'"
      :aria-label="caption + ' · ' + label" @click="copy">
      <svg v-if="state !== 'copied'" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <rect x="5.25" y="5.25" width="8" height="8" rx="1.5" />
        <path d="M10.75 5.25V3.75a1.5 1.5 0 0 0-1.5-1.5h-5.5a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 0 1.5 1.5h1.5" />
      </svg>
      <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="M3 8.5l3.25 3.25L13 5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>{{ caption }}</span>
    </button>
    <span role="status" :class="state === 'failed' ? 'error' : 'visually-hidden'">
      {{ state === 'failed' ? 'Clipboard unavailable. Copy the selected text manually.' : state === 'copied' ? 'Copied to clipboard.' : '' }}
    </span>
  </div>
</template>

<style scoped>
.ap-cmd { flex-wrap: wrap; }
.error { width: 100%; font: 14px/1.4 var(--vp-font-family-base); }
</style>

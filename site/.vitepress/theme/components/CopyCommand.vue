<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ command: string; label: string }>()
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
    if (code.value) window.getSelection()?.selectAllChildren(code.value)
  }
}
</script>

<template>
  <div class="ap-cmd">
    <code ref="code" :aria-label="label">{{ command }}</code>
    <button type="button" :data-copied="state === 'copied'" :aria-label="state === 'copied' ? 'Copied' : 'Copy command'" @click="copy">
      <svg v-if="state !== 'copied'" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <rect x="5.25" y="5.25" width="8" height="8" rx="1.5" />
        <path d="M10.75 5.25V3.75a1.5 1.5 0 0 0-1.5-1.5h-5.5a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 0 1.5 1.5h1.5" />
      </svg>
      <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="M3 8.5l3.25 3.25L13 5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>{{ state === 'copied' ? 'Copied' : 'Copy' }}</span>
    </button>
    <span role="status" :class="state === 'failed' ? 'error' : 'visually-hidden'">
      {{ state === 'failed' ? 'Clipboard unavailable. Copy the selected command manually.' : state === 'copied' ? 'Command copied.' : '' }}
    </span>
  </div>
</template>

<style scoped>
.ap-cmd { flex-wrap: wrap; }
.error { width: 100%; font: 14px/1.4 var(--vp-font-family-base); }
</style>

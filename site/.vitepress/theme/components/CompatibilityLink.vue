<script setup lang="ts">
import { inject, type Ref } from 'vue'
import { useData } from 'vitepress'

defineProps<{ screenMenu?: boolean }>()
const { page } = useData()
const href = inject<Ref<string>>('compatibility-url')!
const closeScreen = inject<() => void>('close-screen', () => {})
</script>

<template>
  <a :href="href" :class="screenMenu ? 'VPNavScreenMenuLink' : 'VPNavBarMenuLink'"
    :aria-current="page.relativePath === 'compatibility.md' ? 'page' : undefined"
    @click="screenMenu && closeScreen()">Compatibility</a>
</template>

<style scoped>
.VPNavBarMenuLink { display: flex; align-items: center; padding-inline: 12px; line-height: var(--vp-nav-height); }
.VPNavScreenMenuLink {
  display: block;
  padding: 12px 0 11px;
  border-bottom: 1px solid var(--vp-c-divider);
  font-size: 14px;
  font-weight: 500;
  line-height: 24px;
}
a:hover, a[aria-current] { color: var(--vp-c-brand-1); }
</style>

<script setup lang="ts">
import Recording from './Recording.vue'
import home from '../../../home.json'

// Home page cards are shared with the Markdown export.
// group="beyond" shows protocol integrations outside MCP.
const props = defineProps<{ group?: 'mcp' | 'beyond' }>()
const polyfills = props.group === 'beyond' ? home.beyond : home.polyfills
</script>

<template>
  <div class="ap-cards" :class="{ single: polyfills.length === 1 }">
    <article v-for="p in polyfills" :key="p.name" class="card">
      <Recording v-bind="p.recording" :cut="p.cut" :alt="p.alt" :autoplay="false" />
      <div class="body">
        <h3><a :href="p.link">{{ p.name }}</a></h3>
        <p class="spec"><span class="whole">{{ p.spec }}</span> · <template v-for="(host, index) in p.hosts" :key="host"><span class="whole">{{ host }}</span>{{ index < p.hosts.length - 1 ? ', ' : '' }}</template></p>
        <p class="line">{{ p.line }}</p>
        <p v-if="p.note" class="note">{{ p.note }}</p>
        <a class="more" :href="p.link" :aria-label="`The ${p.name} guide`">Guide <svg class="arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h9.5M9 4.5 12.5 8 9 11.5" /></svg></a>
      </div>
    </article>
  </div>
</template>

<style scoped>
.ap-cards {
  display: grid;
  grid-template-columns: 1fr;
  gap: 40px;
  margin-top: 32px;
}
@media (min-width: 760px) {
  .ap-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 56px 40px;
  }
  /* One card alone: its video and its text side by side, in the same two
     columns as the grid above. */
  .ap-cards.single {
    grid-template-columns: 1fr;
  }
  .ap-cards.single .card {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 40px;
    align-items: start;
  }
  .ap-cards.single .body {
    padding-top: 0;
  }
}
.card {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.body {
  display: flex;
  flex-direction: column;
  flex: 1;
  padding-top: 20px;
}
h3 {
  font-size: 22px;
  line-height: 1.25;
  font-weight: 650;
  letter-spacing: -0.01em;
}
h3 a {
  color: var(--vp-c-text-1);
  transition: color 0.15s;
}
h3 a:hover {
  color: var(--vp-c-brand-1);
}
.spec {
  margin-top: 6px;
  font-size: 13px;
  color: var(--vp-c-text-3);
}
.spec .whole {
  white-space: nowrap;
}
.line {
  margin-top: 12px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
  text-wrap: pretty;
}
.note {
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--vp-c-text-3);
  text-wrap: pretty;
}
.more {
  margin-top: auto;
  padding-top: 18px;
  align-self: flex-start;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
}
.more {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.more .arrow {
  width: 14px;
  height: 14px;
}
.more:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>

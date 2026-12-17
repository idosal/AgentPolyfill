<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InstallLine from './InstallLine.vue'
import ModuleDiagram from './ModuleDiagram.vue'
import PolyfillExplorer from './PolyfillExplorer.vue'
import { agentGuide, features, installers, previewFeature, selectionUrl, type Mode } from './setup'

const mode = ref<Mode>('bundle')
const selected = ref(installers[0].id)
const host = computed(() => installers.find(entry => entry.id === selected.value) ?? installers[0])
const feature = ref('')
const preview = computed(() => previewFeature(mode.value, host.value, feature.value))
const matrix = computed(() => selectionUrl('/compatibility', mode.value, host.value, feature.value))
const explorer = ref<InstanceType<typeof PolyfillExplorer>>()
const ready = ref(false)
const featured = ['claude-code', 'codex', 'cursor-ide', 'opencode', 'pi', 'github-copilot-cli']
  .map(id => installers.find(entry => entry.id === id)!)

function readSelection() {
  const query = new URL(location.href).searchParams
  const id = query.get('agent')
  feature.value = features.find(item => item.id === query.get('feature'))?.id ?? ''
  const entry = installers.find(item => item.id === id)
  mode.value = entry ? 'install' : 'bundle'
  if (entry) selected.value = entry.id
}

async function selectAgent(id: string) {
  mode.value = 'install'
  selected.value = id
  await nextTick()
  const tab = document.getElementById('install-mode-install')
  tab?.focus({ preventScroll: true })
  const box = tab?.getBoundingClientRect()
  if (box && (box.top < 70 || box.bottom > innerHeight)) tab?.scrollIntoView({ block: 'center' })
}

onMounted(() => {
  ready.value = true
  readSelection()
  window.addEventListener('popstate', readSelection)
})
onBeforeUnmount(() => window.removeEventListener('popstate', readSelection))

// Keep the publisher URL clean and preserve unrelated query parameters and hashes.
watch([mode, selected, feature], () => {
  const url = new URL(location.href)
  if (mode.value === 'install') url.searchParams.set('agent', selected.value)
  else url.searchParams.delete('agent')
  if (feature.value) url.searchParams.set('feature', feature.value)
  else url.searchParams.delete('feature')
  if (url.href !== location.href) history.replaceState(history.state, '', url)
})
</script>

<template>
  <main class="ap-home">
    <section class="hero" aria-labelledby="hero-title">
      <span v-for="corner in ['nw','ne','sw']" :key="corner" :class="['datum', corner]" aria-hidden="true" />
      <div class="intro">
        <h1 id="hero-title">Use the latest agentic protocols wherever your users are<span>.</span></h1>
        <p v-if="mode === 'bundle'">Bundle missing protocol support with your plugin. Your users install it once.</p>
        <p v-else>Add missing protocol support to your agent without changing your plugins.</p>
      </div>
      <ModuleDiagram v-model:feature="feature" class="assembly" :mode="mode" :host="host" :preview="preview" />
    </section>
    <InstallLine v-model:mode="mode" v-model:selected="selected" :host="host"
      :preview="preview" :matrix="matrix" @example="explorer?.showExample()" />

    <nav class="agents" aria-label="Agent setup">
      <div class="agent-links">
        <span>{{ ready ? 'Choose an agent' : 'Agent setup guides' }}</span>
        <a href="/guide/getting-started#install">All {{ installers.length }} agents <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
      <component
        :is="ready ? 'button' : 'a'" v-for="agent in featured" :key="agent.id"
        :href="ready ? undefined : agentGuide(agent.id)" :type="ready ? 'button' : undefined"
        :aria-label="agent.name + ' setup'" :aria-pressed="ready ? mode === 'install' && selected === agent.id : undefined"
        @click="selectAgent(agent.id)"
      >
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24">
          <use :href="'/agents.svg#' + agent.id" />
        </svg>
        {{ agent.name }}
      </component>
    </nav>
    <PolyfillExplorer ref="explorer" v-model:feature="feature" :mode="mode" :host="host" :preview="preview" :matrix="matrix" />
    <nav class="resources" aria-label="Project resources">
      <a href="/guide/build-a-polyfill">Build a polyfill <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <a href="/guide/community">Community plugins <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <a href="/guide/spec-authors">Conformance results <span class="vpi-arrow-right" aria-hidden="true" /></a>
    </nav>
  </main>
</template>

<style scoped>
.ap-home {
  max-width: var(--ap-wide);
  margin: 0 auto;
  container-type: inline-size;
}
.hero {
  position: relative;
  display: grid;
  grid-template-columns: 45% 55%;
  align-items: center;
  padding: 0 1% 0 4.45%;
}
.datum {
  position: absolute;
  width: 1.37cqw;
  aspect-ratio: 1;
  border-radius: 50%;
  border: 1px solid;
  color: var(--vp-c-text-2);
  opacity: 0.7;
  pointer-events: none;
}
.datum::before, .datum::after {
  content: '';
  position: absolute;
  left: -78%;
  top: 50%;
  width: 256%;
  border-top: 1px solid;
}
.datum::after { transform: rotate(90deg); }
.nw { left: 2.9%; top: 2.5cqw; }
.ne { right: 2.1%; top: 2.5cqw; }
.sw { left: 2.9%; bottom: 2.5cqw; }
.intro {
  padding-block: 4.7cqw;
}
h1 {
  margin-left: -0.035em;
  font-size: min(4.96cqw, 10svh);
  letter-spacing: -0.04em;
  line-height: 1.035;
  font-weight: 825;
  text-wrap: balance;
}
h1 span { color: var(--ap-safety); }
.intro p {
  max-width: 20em;
  text-wrap: balance;
  margin-top: 1.6cqw;
  font-size: clamp(18px, 1.85cqw, 31px);
  font-weight: 430;
  line-height: 1.25;
  letter-spacing: -0.022em;
  color: var(--vp-c-text-2);
}
.assembly {
  justify-self: center;
  width: min(100%, max(360px, 132svh - 300px));
}
.ap-home .ap-install {
  margin: 1.2cqw 4.45% 2cqw;
}
.agents {
  display: grid;
  grid-template-columns: 1.33fr 1.18fr .9fr 1.1fr 1.14fr .62fr 1.17fr;
  margin-inline: 1%;
  padding: 1.26cqw 1%;
  border-block: 1px solid var(--ap-rule);
}
.agent-links {
  align-self: center;
  padding-left: 12%;
  font-size: clamp(13px, 1.03cqw, 17px);
  font-weight: 650;
  line-height: 1.4;
}
.agent-links a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--vp-c-brand-1);
  min-height: 24px;
  font-weight: 550;
}
.agent-links a:hover { text-decoration: underline; text-underline-offset: 4px; }
.agents > :is(a, button), .resources a {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  gap: 0.6em;
  position: relative;
  color: var(--vp-c-text-1);
  font-size: 1.38cqw;
  line-height: 1.2;
  letter-spacing: -0.025em;
  font-weight: 620;
  transition: color 160ms;
}
.agents > :is(a, button)::before, .resources a + a::before {
  content: '';
  position: absolute;
  left: 0;
  height: 85%;
  border-left: 1px solid var(--ap-rule);
}
.agents svg { width: 1.58em; height: 1.58em; flex: none; }
.agents > :is(a, button):first-of-type svg { color: var(--ap-safety); width: 1.76em; height: 1.76em; }
.agents > button[aria-pressed="true"] { background: var(--vp-c-brand-soft); }
.agents :is(a,button):hover, .agents > button[aria-pressed="true"], .resources a:hover { color: var(--vp-c-brand-1); }
.resources {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 0 3.6% 2cqw;
  border-top: 1px solid var(--ap-rule);
  padding-top: 2cqw;
}
.resources a { font-size: clamp(16px,1.28cqw,21px); }
.resources span { color: var(--vp-c-brand-1); }
@media (min-width: 900px) and (max-width: 1199px) {
  .agents > :is(a, button) { font-size: max(13px,1.4cqw); }
  .agent-links { padding-left: 3%; }
}
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .hero {
    display: flex;
    flex-direction: column;
    padding: 0;
    overflow: clip;
  }
  .intro {
    width: min(90%, 560px);
    padding: clamp(20px, 3.3svh, 36px) 0 0;
  }
  h1 {
    font-size: min(8.8cqw, 6.4svh, 55px);
    line-height: 1.04;
  }
  .intro p {
    margin: clamp(10px, 1.5svh, 16px) 0 0;
    font-size: clamp(16px, min(4.6cqw, 3.1svh), 23px);
    line-height: 1.32;
  }
  .assembly {
    /* Reserve room for setup even with mobile browser controls visible. */
    width: clamp(156px, 120svh - 583px, 110cqw);
    margin-block: 1svh;
  }
  .ap-home .ap-install {
    width: min(90%, 560px);
    margin: 1svh auto clamp(16px, 3svh, 36px);
  }
  .datum { width: 10px; }
  .nw, .ne { display: none; }
  .sw { bottom: 18px; left: 5%; }
}
@media (max-width: 899px) {
  .agents { grid-template-columns: repeat(3,1fr); margin: 0 3%; padding: 12px 0; row-gap: 8px; }
  .agent-links { display: flex; justify-content: space-between; align-items: center; padding-inline: 1%; grid-column: 1 / -1; font-size: 15px; }
  .agent-links a { min-height: 32px; }
  .agents > :is(a, button) { font-size: clamp(14px,2.8cqw,19px); gap: 0.48em; }
  .agents > :is(a, button):nth-of-type(3n+1)::before { display: none; }
  .agents > :is(a, button)::before { height: 60%; }
  .resources { margin: 0 5% 32px; }
}
@media (min-width: 480px) and (max-width: 899px) {
  .assembly { width: clamp(156px, 120svh - 674px, min(100cqw, 690px)); }
}
@media (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  .intro { padding-block: 2.4cqw; }
  h1 { font-size: min(4.85cqw, 8.5svh); }
  .intro p { font-size: clamp(14px, 2.1cqw, 18px); }
  .assembly { width: min(100%, max(190px, 132svh - 265px)); }
  .datum { display: none; }
}
@media (min-width: 560px) and (orientation: landscape) and (max-height: 490px) {
  .intro { padding-block: 1.25cqw; }
  h1 { font-size: min(4.65cqw, 7.4svh); }
  .intro p { font-size: clamp(14px, 2.1cqw, 17px); margin-top: 8px; }
  .assembly { width: min(100%, max(155px, 130svh - 260px)); }
  .datum { display: none; }
  .ap-home .ap-install { margin-top: 6px; }
}
@media (max-width: 479px) and (max-height: 620px) {
  .intro { padding-top: 14px; }
  .assembly { margin-block: 3px; }
}
@media (max-width: 599px) {
  .resources { display: block; padding-top: 0; }
  .resources a { justify-content: space-between; min-height: 54px; border-bottom: 1px solid var(--vp-c-divider); }
  .resources a + a::before { display: none; }
  .agents > :is(a, button) { font-size: clamp(12px,3.3cqw,17px); }
}
@media (max-width: 410px) {
  .agents { grid-template-columns: repeat(2, 1fr); row-gap: 3px; }
  .agents > :is(a, button) { font-size: 15px; }
  .agents > :is(a, button):nth-of-type(even)::before { display: block; }
  .agents > :is(a, button):nth-of-type(odd)::before { display: none; }
}
</style>

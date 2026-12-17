<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, type Ref, watch } from 'vue'
import InstallLine from './InstallLine.vue'
import ModuleDiagram from './ModuleDiagram.vue'
import PolyfillExplorer from './PolyfillExplorer.vue'
import SetupChooser from './SetupChooser.vue'
import { bundleCommand, features, installers, previewFeature, selectionUrl, type Mode } from './setup'

const mode = ref<Mode>('bundle')
const selected = ref('')
const host = computed(() => installers.find(entry => entry.id === selected.value) ?? installers[0])
const agent = computed(() => mode.value === 'install' ? host.value.id : selected.value)
const feature = ref('')
const preview = computed(() => previewFeature(mode.value, host.value, feature.value, agent.value))
const command = computed(() => {
  if (preview.value) return preview.value.command
  return mode.value === 'bundle' ? bundleCommand(agent.value, '') : host.value.command
})
const matrix = computed(() => selectionUrl('/compatibility', mode.value, agent.value, feature.value))
const headerLink = inject<Ref<string>>('compatibility-url')!
const explorer = ref<InstanceType<typeof PolyfillExplorer>>()
const chooser = ref<InstanceType<typeof SetupChooser>>()

async function applyExample(id: string) {
  feature.value = id
  await nextTick()
  const setup = document.getElementById('setup')
  if (!setup) return
  setup.querySelector<HTMLElement>('#setup-result button, #setup-result a')?.focus({ preventScroll: true })
  if (setup.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight) {
    window.scrollTo({ top: 0 })
  } else {
    setup.scrollIntoView({ block: 'center' })
  }
}

function readSelection() {
  const query = new URL(location.href).searchParams
  const id = query.get('agent')
  feature.value = features.find(item => item.id === query.get('feature'))?.id ?? ''
  const entry = installers.find(item => item.id === id)
  mode.value = entry && query.get('view') !== 'bundle' ? 'install' : 'bundle'
  selected.value = entry?.id ?? ''
}

onMounted(() => {
  readSelection()
  watch(matrix, href => { headerLink.value = href }, { immediate: true })
  window.addEventListener('popstate', readSelection)
})
onBeforeUnmount(() => {
  headerLink.value = '/compatibility'
  window.removeEventListener('popstate', readSelection)
})

// Keep the publisher URL clean and preserve unrelated query parameters and hashes.
watch([mode, selected, feature], () => {
  const url = new URL(location.href)
  const selection = new URL(selectionUrl('/', mode.value, agent.value, feature.value), url)
  for (const key of ['agent', 'view', 'feature']) {
    const value = selection.searchParams.get(key)
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  if (url.href !== location.href) history.replaceState(history.state, '', url)
})
</script>

<template>
  <main class="ap-home">
    <section class="hero" aria-labelledby="hero-title">
      <span v-for="corner in ['nw','ne','sw']" :key="corner" :class="['datum', corner]" aria-hidden="true" />
      <div class="intro">
        <h1 id="hero-title">Use the latest agentic protocols wherever your users are<span>.</span></h1>
        <p v-if="mode === 'bundle'">Bundle support for MCP Apps, Events, Skills and more with your plugin. Your users install it once.</p>
        <p v-else>Add support for MCP Apps, Events, Skills and more to your agent without changing your plugins.</p>
      </div>
      <ModuleDiagram class="assembly" v-model:mode="mode" :agent="agent" :preview="preview"
        @choose="chooser?.open($event)" @demo="explorer?.showExample()" />
    </section>
    <InstallLine v-model:mode="mode" :agent="agent" :host="host" :preview="preview" :command="command" :matrix="matrix"
      @choose="chooser?.open('agent')" @review="chooser?.open('commands')" />
    <SetupChooser ref="chooser" v-model:selected="selected" v-model:feature="feature"
      :mode="mode" :agent="agent" :host="host" :command="command" :matrix="matrix" />
    <PolyfillExplorer ref="explorer" :feature="feature" :matrix="matrix"
      :show-matrix="!!command" @apply="applyExample" />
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
  padding-block: clamp(12px, 18svh - 84px, 4.7cqw);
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
  line-height: 1.32;
  letter-spacing: -0.022em;
  color: var(--vp-c-text-2);
}
.assembly {
  justify-self: center;
  width: min(100%, max(360px, 132svh - 319px));
  margin-top: clamp(0px, 64px - 4.65cqw, 24px);
}
.ap-home .ap-install {
  margin: 1.3cqw 4.45% 0;
}
.resources a {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  gap: .6em;
  font-weight: 620;
}
.resources a:hover { color: var(--vp-c-brand-1); }
.resources {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 0 3.6% 2cqw;
  border-top: 1px solid var(--ap-rule);
  padding-top: 2cqw;
}
.resources a { font-size: clamp(16px,1.28cqw,21px); }
.resources span { color: var(--vp-c-brand-1); }

@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .hero {
    display: flex;
    flex-direction: column;
    padding: 0;
    overflow: visible;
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
    width: clamp(222px, 113svh - 466px, min(92cqw, 600px));
    margin-block: 35px 11px;
  }
  .ap-home .ap-install {
    width: min(90%, 560px);
    margin: 1svh auto clamp(16px, 3svh, 36px);
  }
  .datum { width: 10px; }
  .nw { display: none; }
  .sw { display: none; }
}
/* The short leader puts the polyfill button in the top right corner. */
@container (max-width: 1200px) {
  .ne { display: none; }
}
@media (max-width: 899px) {
  .resources { margin: 0 5% 32px; }
}
@media (min-width: 480px) and (max-width: 899px) {
  .assembly { width: clamp(228px, 120svh - 624px, min(95cqw, 644px)); }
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
  .assembly { width: min(100%, max(211px, 121svh - 200px)); margin-top: 32px; }
  .datum { display: none; }
  .ap-home .ap-install { margin-top: 6px; }
}
@media (max-width: 479px) and (max-height: 620px) {
  .intro { padding-top: 12px; }
  .assembly { margin-block: 28px 5px; }
}
@media (max-width: 599px) {
  .resources { display: block; padding-top: 0; }
  .resources a { justify-content: space-between; min-height: 54px; border-bottom: 1px solid var(--vp-c-divider); }
  .resources a + a::before { display: none; }
}
</style>

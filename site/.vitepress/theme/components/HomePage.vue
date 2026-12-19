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
// The empty choice is automatic discovery for authors and the normal agent
// install for users. Guided setup is only meaningful in the author CLI.
const choice = ref('')
const feature = computed({
  get: () => mode.value === 'install' && choice.value === 'guided' ? '' : choice.value,
  set: (id: string) => { choice.value = id },
})
const preview = computed(() => previewFeature(mode.value, host.value, feature.value, agent.value))
const command = computed(() => {
  if (preview.value) return preview.value.command
  return mode.value === 'bundle' ? bundleCommand(agent.value, feature.value) : host.value.command
})
const matrix = computed(() => selectionUrl('/compatibility', mode.value, agent.value, feature.value))
const headerLink = inject<Ref<string>>('compatibility-url')!
const chooser = ref<InstanceType<typeof SetupChooser>>()

async function applyExample(id: string) {
  feature.value = id
  await nextTick()
  const result = document.getElementById('setup-result')
  if (!result) return
  result.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true })
  // Keep the keys and the command together after returning from an example.
  if (result.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight) {
    window.scrollTo({ top: 0 })
  } else {
    result.scrollIntoView({ block: 'end' })
  }
}

function readSelection() {
  const query = new URL(location.href).searchParams
  const id = query.get('agent')
  const entry = installers.find(item => item.id === id)
  mode.value = entry && query.get('view') !== 'bundle' ? 'install' : 'bundle'
  feature.value = features.find(item => item.id === query.get('feature'))?.id
    ?? (mode.value === 'bundle' && query.get('guided') === '1' ? 'guided' : '')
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
  for (const key of ['agent', 'view', 'feature', 'guided']) {
    const value = selection.searchParams.get(key)
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  if (url.href !== location.href) history.replaceState(history.state, '', url)
})
</script>

<template>
  <main class="ap-home">
    <section id="setup" class="hero" aria-labelledby="hero-title">
      <div class="intro">
        <h1 id="hero-title">Use the latest <span>agentic protocols</span> wherever your users are<span>.</span></h1>
        <p>Bundle it into your plugin, or install it in your agent.</p>
      </div>
      <ModuleDiagram class="assembly" v-model:mode="mode" :agent="agent" :preview="preview" :guided="feature === 'guided'"
        @choose="(panel, trigger) => chooser?.open(panel, trigger)" />
      <InstallLine v-model:mode="mode" :agent="agent" :host="host" :preview="preview" :command="command" :matrix="matrix"
        :auto="mode === 'bundle' && !feature"
        @choose="chooser?.open('agent', $event)" @review="chooser?.open('commands', $event)" />
    </section>
    <PolyfillExplorer :feature="preview?.id || ''" :matrix="matrix"
      :show-matrix="!!command" @apply="applyExample" />
    <nav class="resources" aria-label="Project resources">
      <a href="/guide/build-a-polyfill">Build a polyfill <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <a href="/guide/community">Community plugins <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <a href="/guide/spec-authors">Conformance results <span class="vpi-arrow-right" aria-hidden="true" /></a>
    </nav>
  </main>
  <SetupChooser ref="chooser" v-model:selected="selected" v-model:feature="feature"
    :mode="mode" :agent="agent" :host="host" :command="command" :matrix="matrix" />
</template>

<style scoped>
.ap-home {
  max-width: var(--ap-wide);
  margin: 0 auto;
  container-type: inline-size;
}
.hero {
  display: grid;
  grid-template-columns: 48% minmax(0,1fr);
  align-items: center;
  margin: 0 4.5%;
  padding: clamp(18px, 5svh - 15px, 3cqw) 0 clamp(38px, 6svh, 6cqw);
}
.intro {
  padding-top: clamp(0px, 28svh - 142px, 7cqw);
}
h1 {
  margin-left: -.04em;
  font-size: min(4.85cqw, 9.3svh);
  letter-spacing: -.045em;
  line-height: 1.055;
  font-weight: 800;
  text-wrap: balance;
}
h1 span:first-child { white-space: nowrap; }
h1 span:last-child { color: var(--ap-safety); }
.intro p {
  max-width: 18em;
  margin-top: 1.7cqw;
  font-size: clamp(18px, 1.88cqw, 31px);
  font-weight: 430;
  line-height: 1.36;
  letter-spacing: -.025em;
  text-wrap: balance;
  color: var(--vp-c-text-2);
}
.assembly {
  justify-self: center;
  width: min(100%, max(320px, 124svh - 322px));
}
.ap-home .ap-install {
  justify-self: center;
  grid-column: 2;
  width: min(96%, 640px);
  margin-top: clamp(12px, 1.3cqw, 22px);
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
  margin: 0 4.5% 2cqw;
  border-top: 1px solid var(--vp-c-divider);
  padding-top: 2cqw;
}
.resources a { font-size: clamp(16px,1.28cqw,21px); }
.resources span { color: var(--vp-c-brand-1); }

@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .hero {
    display: flex;
    flex-direction: column;
    margin: 0 auto;
    padding: clamp(20px, 3.8svh, 48px) 0 clamp(28px, 5svh, 48px);
  }
  .intro {
    width: min(90%, 560px);
    padding-top: 0;
  }
  h1 {
    font-size: min(10.25cqw, 5.65svh, 55px);
    line-height: 1.055;
  }
  .intro p {
    margin-top: clamp(10px, 1.7svh, 16px);
    font-size: clamp(16px, min(4.8cqw, 3.1svh), 23px);
  }
  .assembly {
    /* Leave the command in view when mobile browser controls are visible. */
    width: clamp(230px, 80svh - 235px, min(94cqw, 600px));
    margin-top: clamp(32px, 10svh - 39px, 60px);
  }
  .ap-home .ap-install {
    width: min(90%, 560px);
    margin-top: clamp(12px, 6svh - 25px, 32px);
  }
}
@media (max-width: 899px) {
  .resources { margin: 0 5% 32px; }
}
@media (min-width: 480px) and (max-width: 899px) and (orientation: portrait) {
  .assembly {
    width: clamp(245px, 96svh - 440px, min(93cqw, 600px));
    margin-top: clamp(32px, 6svh - 10px, 48px);
  }
  .ap-home .ap-install { margin-top: 14px; }
}
@media (min-width: 900px) and (min-height: 491px) {
  .assembly { margin-top: clamp(0px, max(122px - 8cqw, 180px - 21svh), 24px); }
}
@media (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  h1 { font-size: min(4.85cqw, 8.5svh); }
  .intro p { font-size: clamp(14px, 2.1cqw, 18px); }
  .assembly { width: min(100%, max(200px, 132svh - 268px)); margin-top: 18px; }
}
@media (min-width: 560px) and (orientation: landscape) and (max-height: 490px) {
  .hero { padding-top: 6px; }
  h1 { font-size: min(4.65cqw, 7.4svh); }
  .intro p { font-size: clamp(14px, 2.1cqw, 17px); margin-top: 8px; }
  .assembly { width: min(100%, max(202px, 115svh - 220px)); margin-top: 26px; }
  .ap-home .ap-install { margin-top: 8px; }
}
@media (min-width: 560px) and (max-width: 680px) and (max-height: 360px) {
  .hero { grid-template-columns: 42% minmax(0,1fr); }
  .ap-home .ap-install { width: 100%; }
}
@media (max-width: 559px) and (min-aspect-ratio: 1/2), (max-width: 350px) and (max-height: 700px) {
  /* Keep discovery's trust notice in the same viewport as the copy button. */
  .hero { padding-top: clamp(10px, 8svh - 39px, 21px); }
  .intro p { margin-top: 10px; }
  .assembly { margin-top: clamp(19px, 6svh - 16px, 28px); }
  .ap-home .ap-install { margin-top: 10px; }
}
@media (max-width: 599px) {
  .resources { display: block; padding-top: 0; }
  .resources a { justify-content: space-between; min-height: 54px; border-bottom: 1px solid var(--vp-c-divider); }
  .resources a + a::before { display: none; }
}
</style>

<script setup lang="ts">
import { ref } from 'vue'
import InstallLine from './InstallLine.vue'
import ModuleDiagram from './ModuleDiagram.vue'
import PolyfillExplorer from './PolyfillExplorer.vue'

const mode = ref<'bundle' | 'install'>('bundle')
const host = ref('Claude Code')
const featured = [
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'cursor-ide', name: 'Cursor' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'pi', name: 'Pi' },
  { id: 'github-copilot-cli', name: 'Copilot' },
]
</script>

<template>
  <main class="ap-home">
    <section class="hero" aria-labelledby="hero-title">
      <span v-for="corner in ['nw','ne','sw']" :key="corner" :class="['datum', corner]" aria-hidden="true" />
      <div class="intro">
        <h1 id="hero-title">Ship new protocols<br /> with your plugin<span>.</span></h1>
        <p>Bring MCP Apps, Events, Skills and more <br />to agents that don’t support them yet.</p>
        <InstallLine v-model:mode="mode" @host="host = $event" />
      </div>
      <ModuleDiagram class="assembly" :mode="mode" :host="host" />
    </section>

    <nav class="agents" aria-label="Agent setup guides">
      <a
        v-for="agent in featured" :key="agent.id"
        :href="'/guide/getting-started#' + agent.id"
        :aria-label="agent.name + ' setup'"
      >
        <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24">
          <use :href="'/agents.svg#' + agent.id" />
        </svg>
        {{ agent.name }}
      </a>
    </nav>
    <PolyfillExplorer />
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
  min-height: 46.2cqw;
  isolation: isolate;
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
.sw { left: 1.85%; bottom: 2.55cqw; }
.intro {
  width: 44.7%;
  margin-left: 4.45%;
  padding-block: 7.7cqw 2.65cqw;
}
h1 {
  margin-left: 0.25cqw;
  font-size: 4.82cqw;
  letter-spacing: -0.04em;
  line-height: 1.035;
  font-weight: 825;
}
h1 span { color: var(--ap-safety); }
.intro p {
  max-width: 36.5cqw;
  margin: 1.4cqw 0 2.72cqw 0.45cqw;
  font-size: 1.9cqw;
  font-weight: 430;
  line-height: 1.17;
  letter-spacing: -0.022em;
  color: var(--vp-c-text-2);
}
.ap-home .ap-install { width: 34.3cqw; }
.assembly {
  position: absolute;
  right: 1.01%;
  top: 0;
  width: 61.16%;
  z-index: -1;
}
.agents {
  display: grid;
  grid-template-columns: 1.2fr .92fr .97fr 1.14fr .75fr 1fr;
  margin-inline: 1%;
  padding: 1.26cqw 1%;
  border-block: 1px solid var(--ap-rule);
}
.agents a, .resources a {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  gap: 0.6em;
  position: relative;
  color: var(--vp-c-text-1);
  font-size: 1.66cqw;
  line-height: 1.2;
  letter-spacing: -0.025em;
  font-weight: 620;
  transition: color 160ms;
}
.agents a + a::before, .resources a + a::before {
  content: '';
  position: absolute;
  left: 0;
  height: 85%;
  border-left: 1px solid var(--ap-rule);
}
.agents svg { width: 1.58em; height: 1.58em; flex: none; }
.agents a:first-child svg { color: var(--ap-safety); width: 1.76em; height: 1.76em; }
.agents a:hover, .resources a:hover { color: var(--vp-c-brand-1); }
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
  .intro { padding-top: 6.8cqw; }
  .ap-home .ap-install { width: 35.5cqw; }
  .agents a { font-size: max(16px,1.66cqw); }
  .sw { bottom: 3.4cqw; }
}
@media (max-width: 899px) {
  .intro {
    width: min(90%, 560px);
    margin-inline: auto;
    padding: clamp(36px,6.5cqw,52px) 0 0;
  }
  h1 {
    font-size: min(9.76cqw, 60px);
    line-height: 1.04;
    margin-left: -0.04em;
  }
  .intro p {
    margin: 16px 0 24px;
    max-width: none;
    font-size: clamp(17px, 4.62cqw, 23px);
    line-height: 1.32;
    text-wrap: pretty;
  }
  .intro p br { display: none; }
  .ap-home .ap-install { width: 100%; }
  .assembly { position: relative; width: min(100%,720px); margin: 20px auto 12px; right: auto; }
  .datum { width: 10px; }
  .nw { top: 12px; left: 5%; }
  .ne { top: 12px; right: 5%; }
  .sw { bottom: 18px; left: 5%; }
  .agents { grid-template-columns: repeat(3,1fr); margin: 0 3%; padding: 12px 0; row-gap: 8px; }
  .agents a { font-size: clamp(14px,2.8cqw,19px); gap: 0.48em; }
  .agents a:nth-child(4)::before { display: none; }
  .agents a + a::before { height: 60%; }
  .resources { margin: 0 5% 32px; }
}
@media (max-width: 599px) {
  .resources { display: block; padding-top: 0; }
  .resources a { justify-content: space-between; min-height: 54px; border-bottom: 1px solid var(--vp-c-divider); }
  .resources a + a::before { display: none; }
  .agents { grid-template-columns: 1.25fr 1fr 0.95fr; }
  .agents a { font-size: clamp(12px,3.42cqw,17px); }
}
@media (max-width: 544px) {
  .hero { overflow: clip; }
  .assembly { margin: 8px -6% 0; width: 112%; }
}
</style>

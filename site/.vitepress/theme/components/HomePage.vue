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
        <h1 id="hero-title">Use the latest agentic protocols wherever your users are<span>.</span></h1>
        <p>Bundle AgentPolyfill into your plugin, or install it in your agent.</p>
      </div>
      <ModuleDiagram class="assembly" :mode="mode" :host="host" />
    </section>
    <InstallLine v-model:mode="mode" @host="host = $event" />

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
  max-width: 17em;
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
  .agents a { font-size: max(16px,1.66cqw); }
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
    font-size: min(8.8cqw, 55px);
    line-height: 1.04;
  }
  .intro p {
    margin: clamp(10px, 1.5svh, 16px) 0 0;
    font-size: clamp(16px, 4.6cqw, 23px);
    line-height: 1.32;
  }
  .assembly {
    /* Reserve room for setup even with mobile browser controls visible. */
    width: clamp(190px, 120svh - 565px, 110cqw);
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
  .agents a { font-size: clamp(14px,2.8cqw,19px); gap: 0.48em; }
  .agents a:nth-child(4)::before { display: none; }
  .agents a + a::before { height: 60%; }
  .resources { margin: 0 5% 32px; }
}
@media (min-width: 480px) and (max-width: 899px) {
  .assembly { width: clamp(190px, 120svh - 655px, min(100cqw, 690px)); }
}
@media (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  .intro { padding-block: 2.4cqw; }
  h1 { font-size: min(4.85cqw, 8.5svh); }
  .intro p { font-size: clamp(14px, 2.1cqw, 18px); }
  .assembly { width: min(100%, max(190px, 132svh - 265px)); }
  .datum { display: none; }
}
@media (max-width: 479px) and (max-height: 620px) {
  .intro { padding-top: 14px; }
  .assembly { margin-block: 3px; }
}
@media (max-width: 599px) {
  .resources { display: block; padding-top: 0; }
  .resources a { justify-content: space-between; min-height: 54px; border-bottom: 1px solid var(--vp-c-divider); }
  .resources a + a::before { display: none; }
  .agents { grid-template-columns: 1.25fr 1fr 0.95fr; }
  .agents a { font-size: clamp(12px,3.42cqw,17px); }
}
</style>

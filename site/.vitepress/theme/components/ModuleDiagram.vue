<script setup lang="ts">
import { computed } from 'vue'
import moduleImage from '../assets/module.webp'
import { coverage, type Installer, type Mode } from './setup'

const props = defineProps<{ mode: Mode; host: Installer }>()
const target = computed(() => props.mode === 'install'
  ? coverage.find(row => row.anchor === props.host.id)
  : undefined)
const included = computed(() => props.mode === 'install' && props.host.includes)
const examples = computed(() => target.value
  ? target.value.features.filter(f => !f.builtin && f.label !== '—').map(f => f.name).slice(0, 3)
  : ['Apps', 'Events', 'Skills'])
const native = computed(() => target.value?.features.filter(f => f.builtin).map(f => f.name))
</script>

<template>
  <div class="drawing" aria-hidden="true">
    <svg viewBox="0 0 970 733" class="construction" fill="none" stroke="currentColor">
      <path d="M102 79h100m-50-50v100M142 270l198 60M151 276a331 331 0 0 1 390-222M418 26v346" stroke-dasharray="10 4" />
      <circle cx="152" cy="79" r="10" />
      <path d="m153 265 19 25" />
      <path class="axis" d="m857 688 73-43m-46-1 24-14 25 14v30l-25 15-24-15Zm0 0 24 15 25-15m-25-14v59" />
    </svg>
    <img :src="moduleImage" alt="" width="1254" height="1254" fetchpriority="high" decoding="async" />
    <svg viewBox="0 0 970 733" class="leaders" fill="none" stroke="currentColor">
      <g class="alignment" stroke-dasharray="4 4">
        <path d="M475 247v120m179-88v148m96-263v158"/>
      </g>
      <g class="upper-leader">
        <path d="m746 139 31-33h22"/>
        <circle cx="746" cy="139" r="4.5" />
      </g>
      <g class="gap-leader">
        <path d="m652 397 145-56h24"/>
        <circle cx="652" cy="397" r="4.5" />
      </g>
      <g class="native-leader">
        <path d="m211 405-21-16H54"/>
        <circle cx="211" cy="405" r="4.5" />
      </g>
      <g class="delivery-leader" :key="mode + host.id">
        <path d="m655 606 70-51h40" pathLength="1"/>
        <circle cx="655" cy="606" r="4.5"/>
      </g>
    </svg>
    <div class="legend upper" :key="mode + host.id">
      <b>{{ included ? 'Includes' : mode === 'bundle' ? 'MCP examples' : 'Examples' }}</b>
      <span v-for="name in included || examples" :key="name">{{ name }} <i v-if="included" /></span>
    </div>
    <div class="legend gap"><b>Open slot</b>Missing<br />support</div>
    <div class="legend native">
      <b>Native</b>
      <template v-if="native?.length">
        <span v-for="name in native" :key="name">{{ name }}</span>
      </template>
      <template v-else>Built-in<br />features</template>
    </div>
    <div class="legend delivery">
      <b>{{ mode === 'bundle' ? 'Bundle with' : 'Install in' }}</b>
      {{ mode === 'bundle' ? 'Your plugin' : host.name }}
    </div>
  </div>
</template>

<style scoped>
.drawing {
  position: relative;
  aspect-ratio: 970 / 733;
  pointer-events: none;
  container-type: inline-size;
}
.drawing svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.drawing img {
  position: absolute;
  left: 11.55%;
  top: 2.32%;
  width: 73.71%;
  height: auto;
  filter: drop-shadow(2.5cqw 2cqw 1.75cqw rgb(65 39 13 / 19%));
}
:global(.dark .drawing img) {
  filter: drop-shadow(2cqw 2cqw 2cqw rgb(0 0 0 / 50%));
}
.construction { opacity: 0.38; }
svg path, svg circle { vector-effect: non-scaling-stroke; }
.leaders path {
  stroke-width: 1px;
  filter: drop-shadow(0 1px var(--ap-paper));
}
.leaders .alignment { opacity: 0.65; }
.leaders circle { fill: var(--vp-c-text-1); stroke: var(--ap-paper); stroke-width: 1.3px; }
.legend {
  position: absolute;
  font: 500 clamp(10px, 1.35cqw, 15px)/1.3 var(--vp-font-family-mono);
  letter-spacing: 0.045em;
  text-transform: uppercase;
}
.legend b {
  display: block;
  margin-bottom: 0.45em;
  padding-bottom: 0.24em;
  border-bottom: 1px solid var(--ap-rule);
  font-weight: 700;
}
.upper { left: 83.2%; top: 12.6%; width: 15.2%; }
.upper span { display: flex; align-items: center; gap: 0.45em; text-transform: none; line-height: 1.45; white-space: nowrap; }
.upper i { width: 0.73em; height: 0.39em; border: solid currentColor; border-width: 0 0 1.4px 1.4px; transform: rotate(-45deg); margin: 0 0 0.18em auto; }
.gap { left: 85.6%; top: 43.3%; width: 11%; }
/* Anchor both lines to the leader at y = 389 in the 733-unit drawing. */
.native { left: 5.56%; top: calc(53.07% + 0.3em); }
.native span { display: block; text-transform: none; }
.native b { position: absolute; bottom: 100%; margin-bottom: 0.3em; border: none; }
.delivery { left: 79.5%; top: 73.4%; width: 17%; }
@media (prefers-reduced-motion: no-preference) {
  .delivery-leader path { stroke-dasharray: 1; animation: trace 480ms cubic-bezier(.16,1,.3,1); }
  .upper span { animation: reveal 400ms cubic-bezier(.16,1,.3,1) backwards; }
  .upper span:nth-of-type(2) { animation-delay: 40ms; }
  .upper span:nth-of-type(3) { animation-delay: 80ms; }
  .upper span:nth-of-type(4) { animation-delay: 120ms; }
  .upper span:nth-of-type(5) { animation-delay: 160ms; }
  @keyframes reveal { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
  @keyframes trace {
    from { stroke-dashoffset: 1; stroke: var(--ap-safety); }
    to { stroke-dashoffset: 0; stroke: currentColor; }
  }
}
@container (max-width: 710px) {
  .upper { width: 16.6%; }
  .upper, .gap, .delivery { letter-spacing: 0; }
}
@container (max-width: 545px) {
  .native, .native-leader, .gap, .gap-leader, .delivery, .delivery-leader,
  .upper-leader, .upper { display: none; }
  .drawing img { left: 13%; width: 74%; }
  .axis { transform: translateX(-5%); }
  .construction { opacity: 0.28; }
}
</style>

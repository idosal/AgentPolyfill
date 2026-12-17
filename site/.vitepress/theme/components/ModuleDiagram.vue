<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import moduleImage from '../assets/module.webp'
import { coverage, features, type Installer, type Mode, type Preview } from './setup'

const props = defineProps<{ mode: Mode; host: Installer; preview: Preview }>()
const feature = defineModel<string>('feature', { required: true })
const ready = ref(false)
onMounted(() => (ready.value = true))
const target = computed(() => props.mode === 'install'
  ? coverage.find(row => row.anchor === props.host.id)
  : undefined)
const included = computed(() => props.mode === 'install' &&
  (props.preview ? props.preview.includes : props.host.includes))
const examples = computed(() => target.value
  ? target.value.features.filter(f => !f.builtin && f.label !== '—').map(f => f.name).slice(0, 3)
  : ['Apps', 'Events', 'Skills'])
const native = computed(() => target.value?.features.filter(f => f.builtin).map(f => f.name))
const suggestion = computed(() => features.find(f => f.name === (included.value || examples.value)[0]) ?? features[0])
const action = computed(() => props.preview ? 'Reset preview' : 'Preview ' + suggestion.value.name)
</script>

<template>
  <div class="drawing" :class="{ seated: preview?.seated }">
    <div aria-hidden="true" class="diagram">
      <svg viewBox="0 0 970 733" class="construction" fill="none" stroke="currentColor">
        <path d="M102 79h100m-50-50v100M142 270l198 60M151 276a331 331 0 0 1 390-222M418 26v346" stroke-dasharray="10 4" />
        <circle cx="152" cy="79" r="10" />
        <path d="m153 265 19 25" />
        <path class="axis" d="m857 688 73-43m-46-1 24-14 25 14v30l-25 15-24-15Zm0 0 24 15 25-15m-25-14v59" />
      </svg>
      <!-- Two registered layers share the same image. The fixed rim occludes
           the five contacts as the module travels into the socket. -->
      <div class="assembly-art">
        <img :src="moduleImage" alt="" width="1254" height="1254" fetchpriority="high" decoding="async" draggable="false" />
        <svg viewBox="0 0 1254 1254" class="mechanism">
          <defs>
            <clipPath id="ap-switch">
              <path d="M570 0H1180V401L1020 418 982 463Q966 489 918 480V504
                C918 521 897 520 896 504V475L877 470V497C876 511 855 509 854 495V464
                L834 459V485C834 501 813 500 812 486V453L792 448V476C791 491 770 488 769 474V442
                L750 437V465C749 479 729 479 728 462V431L637 410Q596 400 599 372L598 318H570Z"/>
            </clipPath>
            <clipPath id="ap-recess">
              <path d="M0 0H1254V362L1083 546Q1084 564 1070 600L974 752Q961 778 937 781
                Q931 747 894 740L656 675Q623 661 604 688L0 690Z"/>
            </clipPath>
            <linearGradient id="ap-rail" x2="0.9" y2="0.25">
              <stop stop-color="#c5b6ad"/><stop offset=".6" stop-color="#f0dfd1"/><stop offset="1" stop-color="#d7c6bb"/>
            </linearGradient>
          </defs>
          <!-- The short length of rail behind the lifted switch is only visible in motion. -->
          <path d="M595 352L988 466L986 511L717 457Q711 427 678 422L595 403Z" fill="url(#ap-rail)"/>
          <path d="M594 379L671 397Q728 409 723 463L688 441L594 415Z" fill="#f5e5d2"/>
          <path d="M718 457L986 523" fill="none" stroke="#fff3e7" stroke-width="3"/>
          <g clip-path="url(#ap-recess)">
            <g class="travel">
              <g clip-path="url(#ap-switch)">
                <image :href="moduleImage" width="1254" height="1254"/>
              </g>
            </g>
          </g>
        </svg>
      </div>
      <svg viewBox="0 0 970 733" class="leaders" fill="none" stroke="currentColor">
        <g class="alignment" stroke-dasharray="4 4"><path d="M475 247v120m179-88v148m96-263v158"/></g>
        <g class="upper-leader">
          <path d="M777 106h22"/>
          <path class="probe" d="M746 139L777 106"/>
          <circle class="tip" cx="746" cy="139" r="4.5"/>
        </g>
        <g class="gap-leader">
          <path d="m652 397 145-56h24"/>
          <circle cx="652" cy="397" r="4.5"/>
        </g>
        <g class="native-leader">
          <path d="m211 405-21-16H54"/>
          <circle cx="211" cy="405" r="4.5"/>
        </g>
        <g class="delivery-leader" :key="mode + host.id">
          <path d="m655 606 70-51h40" pathLength="1"/>
          <circle cx="655" cy="606" r="4.5"/>
        </g>
      </svg>
      <div class="legend upper" :key="mode + host.id + feature">
        <b>{{ included ? 'Includes' : preview ? 'Preview' : mode === 'bundle' ? 'MCP examples' : 'Examples' }}</b>
        <span v-for="name in included || (preview ? [preview.name] : examples)" :key="name"
          :class="{ emphasis: preview?.name === name }">{{ name }} <i v-if="included" /></span>
      </div>
      <div class="legend gap">
        <template v-if="preview"><b>Support</b>{{ preview.status }}</template>
        <template v-else><b>Open slot</b>Missing<br />support</template>
      </div>
      <div class="legend native">
        <b>Native</b>
        <template v-if="native?.length">
          <span v-for="name in native" :key="name" :class="{ emphasis: name === preview?.name }">{{ name }}</span>
        </template>
        <template v-else-if="target">None listed</template>
        <template v-else>Built-in<br />features</template>
      </div>
      <div class="legend delivery">
        <b>{{ mode === 'bundle' ? 'Bundle with' : 'Install in' }}</b>
        {{ mode === 'bundle' ? 'Your plugin' : host.name }}
      </div>
    </div>

    <template v-if="ready">
      <label class="try-feature">
        <span class="selected-name">{{ preview?.name || 'Try a feature' }} <span class="vpi-chevron-down" aria-hidden="true"/></span>
        <select v-model="feature" aria-label="Preview a feature">
          <option value="">All features</option>
          <option v-for="item in features" :key="item.id" :value="item.id">{{ item.name }}{{ item.id === 'files' ? ' (experimental)' : '' }}</option>
        </select>
        <span v-if="preview" class="outcome">{{ preview.status }}</span>
      </label>
      <button class="switch-key" type="button" :aria-label="action" :title="action"
        @click="feature = preview ? '' : suggestion.id">
        <span class="visually-hidden">{{ action }}</span>
      </button>
      <span role="status" class="visually-hidden">{{ preview?.advice }}</span>
    </template>
  </div>
</template>

<style scoped>
.drawing {
  position: relative;
  aspect-ratio: 970 / 733;
  container-type: inline-size;
}
.diagram, .drawing svg, .assembly-art img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.assembly-art {
  position: absolute;
  left: 11.55%;
  top: 2.32%;
  width: 73.71%;
  aspect-ratio: 1;
  filter: drop-shadow(2.5cqw 2cqw 1.75cqw rgb(65 39 13 / 19%));
}
.assembly-art img {
  clip-path: polygon(0 0, 46% 0, 47.45% 28.15%, 78.6% 37.16%, 79% 36%, 100% 36%, 100% 100%, 0 100%);
}
:global(.dark .assembly-art) {
  filter: drop-shadow(2cqw 2cqw 2cqw rgb(0 0 0 / 50%));
}
/* Keep the cap aligned with the guide pins as its perspective changes. */
.travel { transform-origin: 0 0; transform-box: view-box; }
.seated .travel { transform: translate(9.85%, 31.5%) scale(.84); }
/* The leader pivots about the label while its tip follows the same point on the key. */
.probe { transform-origin: 777px 106px; }
.seated .probe { transform: scale(3.226, 6.27); }
.seated .tip { transform: translate(-69px, 174px); }
.seated .alignment { opacity: 0; }
.seated .gap-leader circle { fill: white; stroke: var(--ap-active); }
.emphasis { font-weight: 750; color: var(--vp-c-brand-1); }
.try-feature {
  position: absolute;
  top: 16%;
  left: 5.5%;
  display: flex;
  align-items: center;
  min-height: 44px;
  color: var(--vp-c-brand-1);
  font-size: clamp(14px, 2cqw, 17px);
  font-weight: 640;
  letter-spacing: -0.01em;
  line-height: 1.25;
  background: var(--ap-paper);
}
.try-feature select { cursor: pointer; position: absolute; inset: 0; height: 100%; width: 100%; opacity: 0; font-size: 16px; }
.try-feature:focus-within { outline: 2px solid currentColor; outline-offset: 3px; }
.selected-name { display: inline-flex; align-items: center; gap: .6em; padding-block: 3px; border-bottom: 1px solid currentColor; }
.selected-name span { width: .8em; height: .8em; }
.try-feature:hover .selected-name { border-bottom-width: 2px; }
.outcome { display: none; }
.switch-key {
  position: absolute;
  left: 47%;
  width: 31%;
  top: 5%;
  height: 56%;
  cursor: pointer;
  border-radius: 16%;
  -webkit-tap-highlight-color: transparent;
}
.seated .switch-key { top: 34%; width: 27%; height: 30%; min-width: 44px; min-height: 44px; }
@media (prefers-reduced-motion: no-preference) {
  .travel, .probe, .tip { transition: transform 350ms cubic-bezier(.18,.78,.22,1); }
  .seated :is(.travel, .probe, .tip) { transition: transform 480ms cubic-bezier(.45,.04,.18,1); }
  .alignment { transition: opacity 170ms; }
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .drawing:not(.seated):has(.switch-key:hover) .travel { transform: translate(.45%, 1.6%) scale(.993); transition-duration: 160ms; }
  .drawing:not(.seated):has(.switch-key:hover) .tip { transform: translateY(10px); transition-duration: 160ms; }
  .drawing:not(.seated):has(.switch-key:hover) .probe { transform: scaleY(1.303); transition-duration: 160ms; }
}
.construction { opacity: 0.38; }
svg path, svg circle { vector-effect: non-scaling-stroke; }
.leaders path {
  stroke-width: 1px;
  filter: drop-shadow(0 1px var(--ap-paper));
}
.drawing:not(.seated) .alignment { opacity: 0.65; }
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
  .assembly-art { left: 13%; width: 74%; }
  .axis { transform: translateX(-5%); }
  .construction { opacity: 0.28; }
  .try-feature { left: 8%; top: 10%; }
  .outcome { display: block; position: absolute; top: 88%; font-size: 12px; color: var(--vp-c-text-2); font-weight: 550; white-space: nowrap; }
}
@container (max-width: 380px) {
  .try-feature { top: 2%; }
}
@container (max-width: 285px) {
  .try-feature { right: 58%; left: auto; font-size: 13px; white-space: nowrap; top: 0; }
}
@container (max-width: 210px) {
  .try-feature { font-size: 12px; right: 58%; top: -4%; }
  .outcome { display: none; }
}
</style>

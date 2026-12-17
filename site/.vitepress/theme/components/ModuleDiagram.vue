<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import moduleImage from '../assets/module.webp'
import { coverage, type Mode, type Preview } from './setup'

const props = defineProps<{ agent: string; preview: Preview }>()
const mode = defineModel<Mode>('mode', { required: true })
defineEmits<{ choose: [panel: 'agent' | 'feature']; demo: [] }>()
const ready = ref(false)
const client = computed(() => coverage.find(row => row.anchor === props.agent)?.name)
onMounted(() => (ready.value = true))
</script>

<template>
  <div class="drawing" :class="{ seated: preview?.seated }">
    <div aria-hidden="true" class="diagram">
      <svg viewBox="0 0 970 733" class="construction" fill="none" stroke="currentColor">
        <path d="M102 79h100m-50-50v100M142 270l198 60M151 276a331 331 0 0 1 390-222M418 26v346" stroke-dasharray="10 4" />
        <circle cx="152" cy="79" r="10" />
        <path d="m153 265 19 25" />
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
      <svg v-show="ready" viewBox="0 0 970 733" class="leaders" fill="none" stroke="currentColor">
        <!-- Light only the face of the key being pressed. -->
        <g class="faces">
          <path class="agent-face" d="M314 318 370 239Q380 226 402 230L515 257Q543 262 534 286L480 359Q472 371 450 365L323 333Q308 330 314 318Z" />
          <path class="mode-face" d="M237 443 295 356Q302 343 323 348L446 381Q467 386 457 402L402 489Q396 501 371 495L247 462Q231 458 237 443Z" />
          <path class="demo-face" d="M415 496 469 405Q477 390 497 396L627 430Q649 436 640 454L594 536Q584 554 559 548L427 512Q410 507 415 496Z" />
        </g>
        <g class="alignment" stroke-dasharray="4 5"><path d="M495 260v120m159-81v148m84-168v58"/></g>
        <g class="agent-line">
          <path class="wide" d="M379 265 258 148H55"/>
          <path class="small" d="M379 265 203 53H23"/>
          <circle cx="379" cy="265" r="5"/>
        </g>
        <g class="mode-line">
          <path class="wide" d="M273 452 128 560H43"/>
          <path class="small" d="M273 452 119 611H23"/>
          <circle cx="273" cy="452" r="5"/>
        </g>
        <g class="feature-line">
          <path class="wide" d="M791 148H929"/>
          <path class="small" d="M792 53H946"/>
          <path class="probe wide" d="M740 176 791 148"/>
          <path class="probe small" d="M740 176 792 53"/>
          <circle class="tip" cx="740" cy="176" r="5"/>
        </g>
        <g class="demo-line">
          <path class="wide" d="M570 517 685 598H914"/>
          <path class="small" d="M570 517 742 611H946"/>
          <circle cx="570" cy="517" r="5"/>
        </g>
      </svg>
    </div>

    <!-- Each key and its external label form one hit target and one tab stop. -->
    <template v-if="ready">
      <button type="button" class="key agent-key" aria-haspopup="dialog"
        :aria-label="'Choose agent, ' + (client || 'auto-detect')" @click="$emit('choose', 'agent')">
        <span class="legend">{{ client || 'Agent' }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <button type="button" class="key switch-key" aria-haspopup="dialog"
        :aria-label="'Choose polyfill, ' + (preview?.name || 'all features')" @click="$emit('choose', 'feature')">
        <span class="legend">{{ preview?.name || 'Polyfill' }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <button type="button" class="key mode-key" role="switch"
        aria-label="Bundle in a plugin" :aria-checked="mode === 'bundle'"
        @click="mode = mode === 'bundle' ? 'install' : 'bundle'">
        <span class="legend">{{ mode === 'bundle' ? 'Bundle' : 'Install' }}
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7h14l-4-4M17 13H3l4 4"/></svg>
        </span>
      </button>
      <button type="button" class="key demo-key" @click="$emit('demo')"
        :aria-label="preview?.id === 'files' ? 'View Files example' : 'Watch ' + (preview?.name || 'full') + ' demo'">
        <span class="legend">{{ preview?.id === 'files' ? 'Example' : 'Demo' }}
          <svg v-if="preview?.id !== 'files'" viewBox="0 0 20 20" aria-hidden="true">
            <path fill="currentColor" stroke="none" d="M5 3Q5 1 7 2L18 9Q19 10 18 11L7 18Q5 19 5 17Z"/>
          </svg>
          <span v-else class="vpi-arrow-down" aria-hidden="true" />
        </span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.drawing {
  position: relative;
  aspect-ratio: 970 / 733;
  container-type: inline-size;
}
.diagram, .diagram svg, .assembly-art img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.assembly-art {
  position: absolute;
  left: 17.5%;
  top: 7.2%;
  width: 66%;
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
.probe { transform-origin: 791px 148px; }
.seated .probe { transform: scale(2.2157, 6.5714); }
.seated .tip { transform: translate(-62px, 156px); }
.alignment { opacity: .48; }
.seated .alignment { opacity: 0; }
.construction { opacity: .27; clip-path: inset(0 0 0 28%); }
.leaders .small { display: none; }
.probe.small { transform-origin: 792px 53px; }
.seated .probe.small { transform: scale(2.1923, 2.2683); }
.diagram path, .diagram circle { vector-effect: non-scaling-stroke; }
.leaders { color: var(--vp-c-text-2); }
.leaders path { stroke-width: 1px; filter: drop-shadow(0 1px var(--ap-paper)); }
.leaders circle { fill: var(--vp-c-text-1); stroke: var(--ap-paper); stroke-width: 1.4px; }
.key {
  /* Drawing coordinates, also used to anchor the corresponding caption. */
  position: absolute;
  left: var(--x);
  top: var(--y);
  width: var(--w);
  height: var(--h);
  min-height: 44px;
  min-width: 44px;
  border-radius: 18%;
  color: var(--vp-c-text-1);
  -webkit-tap-highlight-color: transparent;
}
.agent-key { --x: 32cqw; --y: 23.5cqw; --w: 22cqw; --h: 14.5cqw; }
.mode-key { --x: 24cqw; --y: 36cqw; --w: 23cqw; --h: 15cqw; }
.demo-key { --x: 42.5cqw; --y: 41cqw; --w: 24cqw; --h: 16cqw; }
.switch-key { --x: 49cqw; --y: 7cqw; --w: 27.5cqw; --h: 23cqw; }
.seated .switch-key { --x: 50.5cqw; --y: 28cqw; --w: 23cqw; --h: 15cqw; }
.key { pointer-events: none; }
.key::before, .key .legend { pointer-events: auto; }
.key::before { content: ''; position: absolute; inset: 0; }
.agent-key::before,.demo-key::before,.mode-key::before {
  clip-path: polygon(30% 0, 100% 22%, 74% 100%, 0 75%);
}
.switch-key::before { clip-path: polygon(32% 0, 100% 16%, 100% 56%, 68% 100%, 0 86%, 0 48%); }
.legend {
  position: absolute;
  display: flex;
  align-items: center;
  gap: .5em;
  white-space: nowrap;
  font-size: clamp(15px, 2.45cqw, 21px);
  font-weight: 640;
  letter-spacing: -.018em;
  line-height: 1.25;
  min-height: 44px;
  padding: .38em .45em;
  border-radius: 6px;
}
.agent-key .legend, .mode-key .legend { left: calc(4cqw - var(--x)); }
.switch-key .legend, .demo-key .legend { right: calc(var(--x) + var(--w) - 97cqw); }
.agent-key .legend, .switch-key .legend { top: calc(15cqw - var(--y)); transform: translateY(-100%); }
.mode-key .legend { top: calc(58cqw - var(--y)); }
.demo-key .legend { top: calc(62cqw - var(--y)); }
.legend :is(i,svg,span) { color: var(--vp-c-brand-1); }
.legend svg {
  width: 1.08em;
  height: 1.08em;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.85;
}
.plus { width: .82em; height: .82em; position: relative; }
.plus::before, .plus::after {
  content: '';
  width: 100%;
  left: 0;
  top: calc(50% - 1px);
  position: absolute;
  border-top: 2px solid;
}
.plus::after { transform: rotate(90deg); }
.key:focus-visible { outline: none; }
.key:focus-visible .legend { outline: 2px solid var(--vp-c-brand-1); outline-offset: 1px; }
.key:is(:hover,:focus-visible,:active) .legend { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.drawing:has(.agent-key:is(:hover,:focus-visible)) .agent-line,
.drawing:has(.mode-key:is(:hover,:focus-visible)) .mode-line,
.drawing:has(.switch-key:is(:hover,:focus-visible)) .feature-line,
.drawing:has(.demo-key:is(:hover,:focus-visible)) .demo-line { color: var(--ap-safety); }
.leaders g[class$="-line"] circle { fill: currentColor; }
.leaders .faces path { opacity: 0; stroke-width: 2px; stroke: #c84100; fill: #ff7800; fill-opacity: .2; filter: none; }
.drawing:has(.agent-key:is(:hover,:focus-visible,:active)) .agent-face,
.drawing:has(.mode-key:is(:hover,:focus-visible,:active)) .mode-face,
.drawing:has(.demo-key:is(:hover,:focus-visible,:active)) .demo-face { opacity: 1; }
.drawing:has(.key:active) .faces path { fill-opacity: .38; }
@media (prefers-reduced-motion: no-preference) {
  .travel, .probe, .tip { transition: transform 350ms cubic-bezier(.18,.78,.22,1); }
  .seated :is(.travel, .probe, .tip) { transition: transform 480ms cubic-bezier(.45,.04,.18,1); }
  .alignment { transition: opacity 170ms; }
  .legend { transition: color .15s, background .15s; }
  .faces path { transition: opacity .14s; }
}
@media (hover:hover) and (prefers-reduced-motion: no-preference) {
  .drawing:not(.seated):has(.switch-key:hover) .travel { transform: translate(.45%, 1.6%) scale(.993); transition-duration: 160ms; }
  .drawing:not(.seated):has(.switch-key:hover) .tip { transform: translateY(9px); transition-duration: 160ms; }
  .drawing:not(.seated):has(.switch-key:hover) .probe { transform: scaleY(1.322); transition-duration: 160ms; }
  .drawing:not(.seated):has(.switch-key:hover) .probe.small { transform: scaleY(1.073); }
}
@container (max-width: 575px) {
  .leaders .wide, .construction { display: none; }
  .leaders .small { display: inline; }
  .agent-key .legend, .mode-key .legend { left: calc(0px - var(--x)); }
  .switch-key .legend, .demo-key .legend { right: calc(var(--x) + var(--w) - 100cqw); }
  .legend { font-size: clamp(13px, 3.95cqw, 17px); padding-inline: .3em; }
  .agent-key .legend, .switch-key .legend { top: calc(5.4cqw - var(--y)); }
  .mode-key .legend, .demo-key .legend { top: calc(63cqw - var(--y)); }
}
@container (max-width: 315px) {
  .legend { padding-inline: 3px; gap: .35em; }
}
</style>

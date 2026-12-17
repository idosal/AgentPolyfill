<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import moduleImage from '../assets/module.webp'
import { coverage, defaultFeatureLabel, recordedIn, type Mode, type Preview } from './setup'

const props = defineProps<{ agent: string; preview: Preview }>()
const mode = defineModel<Mode>('mode', { required: true })
defineEmits<{ choose: [panel: 'agent' | 'feature']; demo: [] }>()
const ready = ref(false)
const caps = ['agent', 'mode', 'demo'] as const
const demoAgents = computed(() => props.preview && recordedIn(props.preview.id))
const destination = computed(() => mode.value === 'bundle' ? 'Install in an agent' : 'Bundle in a plugin')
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
      <!-- Keep the case and hit targets fixed. All four keytops share the
           original artwork's coordinates, including the open socket. -->
      <div class="assembly-art">
        <svg viewBox="0 0 1254 1254" class="mechanism">
          <defs>
            <image id="ap-art" :href="moduleImage" width="1254" height="1254" fetchpriority="high" />
            <clipPath id="ap-case">
              <path d="M0 0H581L596 355V396L725 434V479L921 522V485L970 477L989 459L1020 432H1254V1254H0Z"/>
            </clipPath>
            <path id="ap-agent" d="M285 520L397 365Q413 338 456 347L681 401Q729 413 706 450L606 598Q592 622 550 612L308 551Q279 544 285 520Z"/>
            <path id="ap-mode" d="M136 765L249 594Q262 569 306 579L539 643Q578 653 562 686L457 852Q443 878 397 868L156 804Q121 794 136 765Z"/>
            <path id="ap-demo" d="M486 861L590 690Q605 661 643 671L897 741Q941 752 918 790L828 949Q809 984 764 971L503 899Q473 890 486 861Z"/>
            <clipPath v-for="key in caps" :id="'ap-cut-' + key" :key="key">
              <use :href="'#ap-' + key" />
            </clipPath>
            <linearGradient id="ap-ivory" x2=".94" y2=".21">
              <stop stop-color="#ebd5bf"/><stop offset=".08" stop-color="#dac1a9"/>
              <stop offset=".58" stop-color="#d3baa2"/><stop offset=".67" stop-color="#e0c7ac"/>
              <stop offset=".74" stop-color="#b29578"/><stop offset="1" stop-color="#d9c6b2"/>
            </linearGradient>
            <radialGradient id="ap-blank">
              <stop offset=".78" stop-color="#f5e7d7"/><stop offset="1" stop-color="#f5e7d7" stop-opacity="0"/>
            </radialGradient>
            <clipPath id="ap-switch">
              <path d="M570 0H1180V401L1020 418 982 463Q966 489 918 480V504
                C918 521 897 520 896 504V475L877 470V497C876 511 855 509 854 495V464
                L834 459V485C834 501 813 500 812 486V453L792 448V476C791 491 770 488 769 474V442
                L750 437V465C749 479 729 479 728 462V431L637 410Q596 400 599 372L598 318H570Z"/>
            </clipPath>
            <clipPath id="ap-recess">
              <path d="M0 -60H1254V362L1083 546Q1084 564 1070 600L974 752Q961 778 937 781
                Q931 747 894 740L656 675Q623 661 604 688L0 690Z"/>
            </clipPath>
            <linearGradient id="ap-rail" x2="0.9" y2="0.25">
              <stop stop-color="#cbbeb7"/><stop offset=".55" stop-color="#dfd4cd"/><stop offset="1" stop-color="#d5c8bf"/>
            </linearGradient>
          </defs>
          <use href="#ap-art" clip-path="url(#ap-case)"/>
          <!-- Rebuild the narrow strip of metal hidden by the contacts. -->
          <path d="M592 354L990 465L965 499L925 524L722 480Q730 409 675 401L592 382Z" fill="url(#ap-rail)"/>
          <path d="M594 380L674 398Q727 407 719 447L703 442L594 414Z" fill="#f5e5d2"/>
          <path d="M725 452L935 504" fill="none" stroke="#fff3e7" stroke-width="1"/>
          <g v-for="key in caps" :key="key" :class="['keycap', key + '-cap']">
            <use class="wall" :href="'#ap-' + key" transform="translate(0 23)" fill="url(#ap-ivory)" />
            <g class="lift">
              <g :clip-path="'url(#ap-cut-' + key + ')'">
                <use href="#ap-art"/>
                <template v-if="key === 'agent'">
                  <!-- Continue the ivory surface behind the orange rail. -->
                  <path d="M592 368L742 392V449L592 406Z" fill="#f4e5d2"/>
                  <!-- Match the plane of the other engraved legends. -->
                  <g v-if="client">
                    <ellipse cx="492" cy="476" rx="111" ry="81" fill="url(#ap-blank)" />
                    <use class="client-mark" :href="'/agents.svg#' + agent" x="-72" y="-72"
                      width="144" height="144" transform="matrix(.91 .225 -.48 .71 494 476)"/>
                  </g>
                </template>
              </g>
              <use class="edge" :href="'#ap-' + key" fill="none" stroke="#fffaf1" stroke-opacity=".42" stroke-width="2" />
            </g>
          </g>
          <g clip-path="url(#ap-recess)" class="switch-cap">
            <g class="lift">
              <g class="travel">
                <use href="#ap-art" clip-path="url(#ap-switch)"/>
              </g>
            </g>
          </g>
        </svg>
      </div>
      <svg v-show="ready" viewBox="0 0 970 733" class="leaders" fill="none" stroke="currentColor">
        <g class="alignment" stroke-dasharray="4 5"><path d="M495 260v120m159-81v148m84-168v58"/></g>
        <g class="agent-line">
          <path class="wide" d="M379 265 258 148H29"/>
          <path class="small" d="M379 265 203 53H23"/>
          <circle cx="379" cy="265" r="5"/>
        </g>
        <g class="mode-line">
          <path class="wide" d="M273 452 128 560H43"/>
          <path class="small" d="M273 452 119 611H23"/>
          <circle cx="273" cy="452" r="5"/>
        </g>
        <g class="feature-line">
          <path class="wide" d="M791 148H954"/>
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
        :aria-label="client ? client + ', choose agent' : 'Choose agent, auto-detect'" @click="$emit('choose', 'agent')">
        <span class="legend">{{ client || 'Choose agent' }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <button type="button" class="key switch-key" aria-haspopup="dialog"
        :aria-label="preview ? preview.name + ', choose polyfill' : 'Choose polyfill, ' + defaultFeatureLabel(mode)" @click="$emit('choose', 'feature')">
        <span class="legend">{{ preview?.name || 'Choose polyfill' }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <button type="button" class="key mode-key" :aria-label="destination"
        @click="mode = mode === 'bundle' ? 'install' : 'bundle'">
        <span class="legend">{{ mode === 'bundle' ? 'Install' : 'Bundle' }}
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7h14l-4-4M17 13H3l4 4"/></svg>
        </span>
      </button>
      <button type="button" class="key demo-key" @click="$emit('demo')"
        :aria-label="preview?.id === 'files' ? 'View Files example' : 'Demo' + (demoAgents ? ' in ' + demoAgents + ', ' + preview?.name : ', watch full demo')">
        <span class="legend">
          <span>{{ preview?.id === 'files' ? 'Example' : 'Demo' }}<small v-if="demoAgents">{{ demoAgents }}</small></span>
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
.diagram, .diagram svg {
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
:global(.dark .assembly-art) {
  filter: drop-shadow(2cqw 2cqw 2cqw rgb(0 0 0 / 50%));
}
.mechanism { overflow: visible; }
.client-mark { color: #514237; }
.wall { filter: blur(4px) drop-shadow(6px 13px 12px rgb(62 33 12 / 38%)); }
.wall, .edge { opacity: 0; }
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
.key { pointer-events: none; --face: polygon(30% 0, 100% 22%, 74% 100%, 0 75%); }
.switch-key { --face: polygon(32% 0, 100% 16%, 100% 56%, 68% 100%, 0 86%, 0 48%); }
.key::before, .key::after { position: absolute; inset: 0; clip-path: var(--face); pointer-events: auto; }
.key::before { content: ''; }
.key .legend { pointer-events: auto; }
.legend {
  position: absolute;
  display: flex;
  align-items: center;
  gap: .5em;
  white-space: nowrap;
  font-size: clamp(13px, 2.13cqw, 20px);
  font-weight: 640;
  letter-spacing: -.018em;
  line-height: 1.25;
  min-height: 44px;
  padding: .38em .45em;
  border-radius: 6px;
}
.agent-key .legend, .mode-key .legend { left: calc(4cqw - var(--x)); }
.switch-key .legend, .demo-key .legend { right: calc(var(--x) + var(--w) - 97cqw); }
.agent-key .legend { left: calc(1.9cqw - var(--x)); }
.switch-key .legend { right: calc(var(--x) + var(--w) - 99.2cqw); }
.agent-key .legend, .switch-key .legend { top: calc(15cqw - var(--y)); transform: translateY(-100%); }
.mode-key .legend { top: calc(58cqw - var(--y)); }
.demo-key .legend { top: calc(62cqw - var(--y)); }
.demo-key .legend { text-align: right; }
.legend small {
  display: block;
  max-width: 9.5em;
  font-size: .8em;
  font-weight: 520;
  color: var(--vp-c-text-2);
  white-space: normal;
}
.legend :is(i,svg,.vpi-arrow-down) { color: var(--vp-c-brand-1); }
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
@media (prefers-reduced-motion: reduce), (hover: none) {
  .drawing:has(.agent-key:is(:hover,:focus-visible,:active)) .agent-cap .edge,
  .drawing:has(.mode-key:is(:hover,:focus-visible,:active)) .mode-cap .edge,
  .drawing:has(.demo-key:is(:hover,:focus-visible,:active)) .demo-cap .edge {
    opacity: 1;
    stroke: #c84100;
    fill: #ff7800;
    fill-opacity: .13;
  }
}
/* Only the cap and the end of its leader rise. The fixed hit area includes
   the original face, so the pointer can't toggle its own hover state. */
@media (prefers-reduced-motion: no-preference) {
  .drawing {
    --key-time: 175ms;
    --key-ease: cubic-bezier(.2,.78,.25,1);
    --hover-height: 0;
  }
  @media (hover: hover) {
    .drawing { --hover-height: 16; }
    .key:hover::after { content: ''; transform: translateY(-1.65cqw); }
  }
  .drawing:has(.agent-key:hover) :is(.agent-cap, .agent-line),
  .drawing:has(.mode-key:hover) :is(.mode-cap, .mode-line),
  .drawing:has(.demo-key:hover) :is(.demo-cap, .demo-line),
  .drawing:has(.switch-key:hover) :is(.switch-cap, .feature-line) { --rise: var(--hover-height); }
  .drawing:has(.agent-key:focus-visible) :is(.agent-cap, .agent-line),
  .drawing:has(.mode-key:focus-visible) :is(.mode-cap, .mode-line),
  .drawing:has(.demo-key:focus-visible) :is(.demo-cap, .demo-line),
  .drawing:has(.switch-key:focus-visible) :is(.switch-cap, .feature-line) { --rise: 16; }
  .drawing:has(.key:active) :is(.keycap, .switch-cap, .leaders g) { --rise: 0; --key-time: 65ms; }

  /* 1254 artwork units span 640.2 units of the 970-wide drawing. */
  .lift {
    transform: translateY(calc(-1.95876px * var(--rise, 0)));
    transition: transform var(--key-time) var(--key-ease);
  }
  .wall, .edge {
    opacity: min(1, var(--rise, 0));
    transition: opacity var(--key-time) var(--key-ease);
  }

  /* Scale each diagonal about its fixed elbow. The short and long versions
     use different spans. The orange key can also travel into the socket. */
  .agent-line { --elbow: 148px; --span: 117; }
  .mode-line { --elbow: 560px; --span: -108; }
  .demo-line { --elbow: 598px; --span: -81; }
  .feature-line { --span: 28; }
  .seated .feature-line { --extra: 156; }
  .agent-line .small { --elbow: 53px; --span: 212; }
  .mode-line .small { --elbow: 611px; --span: -159; }
  .demo-line .small { --elbow: 611px; --span: -94; }
  .feature-line .small { --span: 123; }
  .leaders :is(.agent-line, .mode-line, .demo-line) path { transform-origin: 0 var(--elbow); }
  .leaders :is(.agent-line, .mode-line, .demo-line) path, .probe {
    scale: 1 calc(1 - var(--rise, 0) / (var(--span) + var(--extra, 0)));
    transition: scale var(--key-time) var(--key-ease);
  }
  .leaders circle {
    translate: 0 calc(-1px * var(--rise, 0));
    transition: translate var(--key-time) var(--key-ease);
  }
  .travel, .leaders .probe, .leaders .tip {
    transition: transform 350ms cubic-bezier(.18,.78,.22,1),
      translate var(--key-time) var(--key-ease), scale var(--key-time) var(--key-ease);
  }
  .seated :is(.travel, .leaders .probe, .leaders .tip) {
    transition-duration: 480ms, var(--key-time), var(--key-time);
    transition-timing-function: cubic-bezier(.45,.04,.18,1), var(--key-ease), var(--key-ease);
  }
  .alignment { transition: opacity 170ms; }
  .legend { transition: color .15s, background .15s; }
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
  .legend small { max-width: 8em; }
}
@container (max-width: 245px) {
  .legend { font-size: 12px; }
}
</style>

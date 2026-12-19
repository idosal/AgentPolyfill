<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useData } from 'vitepress'
import moduleImage from '../assets/module.webp'
import { coverage, defaultFeatureLabel, type Mode, type Preview } from './setup'

const { theme } = useData<{ logo: { light: string } }>()
const props = defineProps<{ agent: string; preview: Preview; guided: boolean }>()
const mode = defineModel<Mode>('mode', { required: true })
defineEmits<{ choose: [panel: 'agent' | 'feature', trigger: EventTarget | null] }>()
const ready = ref(false)
const modes = [
  { id: 'bundle', name: 'Bundle', label: 'Bundle in a plugin' },
  { id: 'install', name: 'Install', label: 'Install in an agent' },
] as const
const caps = ['agent', 'bundle', 'install'] as const
const client = computed(() => coverage.find(row => row.anchor === props.agent)?.name)
onMounted(() => (ready.value = true))

function onModeKey(event: KeyboardEvent) {
  const other = mode.value === 'bundle' ? 'install' : 'bundle'
  const keys = { ArrowRight: other, ArrowLeft: other, Home: 'bundle', End: 'install' } as const
  if (!Object.hasOwn(keys, event.key)) return
  event.preventDefault()
  mode.value = keys[event.key as keyof typeof keys]
  nextTick(() => document.getElementById('install-mode-' + mode.value)?.focus({ preventScroll: true }))
}
</script>

<template>
  <div class="drawing" :class="{ seated: preview?.seated }" :data-mode="mode">
    <div aria-hidden="true" class="diagram">
      <!-- Keep the case and hit targets fixed. All four keytops share the
           original artwork's coordinates, including the open socket. -->
      <div class="assembly-art">
        <svg viewBox="0 0 1254 1254" class="mechanism">
          <defs>
            <image id="ap-art" :href="moduleImage" width="1254" height="1254" fetchpriority="high" />
            <clipPath id="ap-nameplate"><path d="M120 933l52 14-2 48-52-14Z"/></clipPath>
            <clipPath id="ap-case">
              <path d="M0 0H581L596 355V396L725 434V479L921 522V485L970 477L989 459L1020 432H1254V1254H0Z"/>
            </clipPath>
            <path id="ap-agent" d="M285 520L397 365Q413 338 456 347L681 401Q729 413 706 450L606 598Q592 622 550 612L308 551Q279 544 285 520Z"/>
            <path id="ap-bundle" d="M136 765L249 594Q262 569 306 579L539 643Q578 653 562 686L457 852Q443 878 397 868L156 804Q121 794 136 765Z"/>
            <path id="ap-install" d="M486 861L590 690Q605 661 643 671L897 741Q941 752 918 790L828 949Q809 984 764 971L503 899Q473 890 486 861Z"/>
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
            <!-- Recolour the original engraving and preserve the highlights and shadows. -->
            <filter id="ap-selected" color-interpolation-filters="sRGB">
              <feComponentTransfer>
                <feFuncR type="linear" slope=".32" intercept=".69" />
                <feFuncG type="linear" slope=".96" intercept="-.03" />
                <feFuncB type="linear" slope="1.05" intercept="-.17" />
              </feComponentTransfer>
            </filter>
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
          <!-- Continue the brushed finish across the old stamp and engrave the current mark. -->
          <g clip-path="url(#ap-nameplate)">
            <use href="#ap-art" transform="matrix(1.5 .135 0 1 -5 -1.35)"/>
          </g>
          <image :href="theme.logo.light" width="48" height="48" transform="matrix(1 .276 -.04 .96 122 935)"
            style="filter: grayscale(1) brightness(.45) sepia(.24) drop-shadow(0 1px .5px #fff4e3)"/>
          <!-- Rebuild the narrow strip of metal hidden by the contacts. -->
          <path d="M592 354L990 465L965 499L925 524L722 480Q730 409 675 401L592 382Z" fill="url(#ap-rail)"/>
          <path d="M594 380L674 398Q727 407 719 447L703 442L594 414Z" fill="#f5e5d2"/>
          <path d="M725 452L935 504" fill="none" stroke="#fff3e7" stroke-width="1"/>
          <g v-for="key in caps" :key="key" :class="['keycap', key + '-cap', { selected: key === mode }]">
            <use class="wall" :href="'#ap-' + key" transform="translate(0 23)" fill="url(#ap-ivory)" />
            <g class="lift">
              <g :clip-path="'url(#ap-cut-' + key + ')'">
                <use href="#ap-art"/>
                <use v-if="key !== 'agent'" href="#ap-art" class="lit" filter="url(#ap-selected)"/>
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
          <path class="wide" d="M379 265 228 148H29"/>
          <path class="small" d="M379 265 203 53H23"/>
          <circle cx="379" cy="265" r="5"/>
        </g>
        <g class="bundle-line">
          <path class="wide" d="M273 452 152 598H29"/>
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
        <g class="install-line">
          <path class="wide" d="M570 517 793 598H954"/>
          <path class="small" d="M570 517 742 611H946"/>
          <circle cx="570" cy="517" r="5"/>
        </g>
      </svg>
    </div>

    <!-- Each key and its external label form one hit target and one tab stop. -->
    <template v-if="ready">
      <button type="button" class="key agent-key" aria-haspopup="dialog" aria-controls="setup-chooser"
        :aria-label="client ? client + ', choose agent' : 'Choose agent, detect from plugin'" @click="$emit('choose', 'agent', $event.currentTarget)">
        <span class="legend">{{ client || 'Agent' }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <button type="button" class="key switch-key" aria-haspopup="dialog" aria-controls="setup-chooser"
        :aria-label="'Choose polyfill, ' + (preview?.name || (guided ? 'Guided setup' : defaultFeatureLabel(mode)))" @click="$emit('choose', 'feature', $event.currentTarget)">
        <span class="legend">{{ preview?.name || (guided ? 'Guided setup' : 'Polyfill') }} <i class="plus" aria-hidden="true" /></span>
      </button>
      <div role="tablist" aria-label="Set up AgentPolyfill" @keydown="onModeKey">
        <button v-for="entry in modes" :key="entry.id" :id="'install-mode-' + entry.id"
          type="button" role="tab" :class="['key', entry.id + '-key']" :aria-label="entry.label"
          :aria-selected="mode === entry.id" :tabindex="mode === entry.id ? 0 : -1"
          aria-controls="setup-result" @click="mode = entry.id">
          <span class="legend">{{ entry.name }}</span>
        </button>
      </div>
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
.wall, .edge, .lit { opacity: 0; }
.selected .lit { opacity: 1; }
.drawing[data-mode="bundle"] .bundle-line,
.drawing[data-mode="install"] .install-line,
.key[aria-selected="true"] { color: var(--vp-c-brand-1); }
/* Keep the cap aligned with the guide pins as its perspective changes. */
.travel { transform-origin: 0 0; transform-box: view-box; }
.seated .travel { transform: translate(9.85%, 31.5%) scale(.84); }
/* The leader pivots about the label while its tip follows the same point on the key. */
.probe { transform-origin: 791px 148px; }
.seated .probe { transform: scale(2.2157, 6.5714); }
.seated .tip { transform: translate(-62px, 156px); }
.alignment { opacity: .48; }
.seated .alignment { opacity: 0; }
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
.bundle-key { --x: 24cqw; --y: 36cqw; --w: 23cqw; --h: 15cqw; }
.install-key { --x: 42.5cqw; --y: 41cqw; --w: 24cqw; --h: 16cqw; }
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
  font-size: clamp(16px, 2.6cqw, 20px);
  font-weight: 600;
  letter-spacing: -.018em;
  line-height: 1.25;
  min-height: 44px;
  padding: .38em .45em;
  border-radius: 6px;
}
.agent-key .legend, .bundle-key .legend { left: calc(3cqw - var(--x) - .45em); }
.switch-key .legend, .install-key .legend { right: calc(var(--x) + var(--w) - 98.35cqw - .45em); }
.agent-key .legend, .switch-key .legend { top: calc(15cqw - var(--y)); transform: translateY(-100%); }
.bundle-key .legend, .install-key .legend { top: calc(62cqw - var(--y)); }
.legend .plus { color: var(--vp-c-brand-1); }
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
.key[aria-expanded="true"] .plus::after { transform: rotate(0); }
.key:focus-visible { outline: none; }
.key:focus-visible .legend { outline: 2px solid var(--vp-c-brand-1); outline-offset: 1px; }
.key:is(:hover,:focus-visible,:active,[aria-expanded="true"]) .legend { color: var(--vp-c-brand-1); }
.key[aria-selected="true"] .legend { font-weight: 730; }
.drawing:has(.agent-key:is(:hover,:focus-visible)) .agent-line,
.drawing:has(.bundle-key:is(:hover,:focus-visible)) .bundle-line,
.drawing:has(.switch-key:is(:hover,:focus-visible)) .feature-line,
.drawing:has(.install-key:is(:hover,:focus-visible)) .install-line { color: var(--ap-safety); }
.leaders g[class$="-line"] circle { fill: currentColor; }
@media (prefers-reduced-motion: reduce), (hover: none) {
  .drawing:has(.agent-key:is(:hover,:focus-visible,:active)) .agent-cap .edge,
  .drawing:has(.bundle-key:is(:hover,:focus-visible,:active)) .bundle-cap .edge,
  .drawing:has(.install-key:is(:hover,:focus-visible,:active)) .install-cap .edge {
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
  .lit { transition: opacity var(--key-time) var(--key-ease); }
  /* The unselected key rests higher, so changing modes depresses one and releases the other. */
  .drawing[data-mode="bundle"] :is(.install-cap, .install-line),
  .drawing[data-mode="install"] :is(.bundle-cap, .bundle-line) { --rise: 6; }
  @media (hover: hover) {
    .drawing { --hover-height: 16; }
    .key:hover::after { content: ''; transform: translateY(-1.65cqw); }
  }
  .drawing:has(.agent-key:hover) :is(.agent-cap, .agent-line),
  .drawing:has(.bundle-key:hover) :is(.bundle-cap, .bundle-line),
  .drawing:has(.install-key:hover) :is(.install-cap, .install-line),
  .drawing:has(.switch-key:hover) :is(.switch-cap, .feature-line) { --rise: var(--hover-height); }
  .drawing:has(.agent-key:focus-visible) :is(.agent-cap, .agent-line),
  .drawing:has(.bundle-key:focus-visible) :is(.bundle-cap, .bundle-line),
  .drawing:has(.install-key:focus-visible) :is(.install-cap, .install-line),
  .drawing:has(.switch-key:focus-visible) :is(.switch-cap, .feature-line) { --rise: 16; }
  /* A selected key has less travel, even with the pointer still on it. */
  .drawing:has(.bundle-key[aria-selected="true"]:is(:hover,:focus-visible)) :is(.bundle-cap, .bundle-line),
  .drawing:has(.install-key[aria-selected="true"]:is(:hover,:focus-visible)) :is(.install-cap, .install-line) {
    --rise: min(5, var(--hover-height));
  }
  .drawing:has(.agent-key:active) :is(.agent-cap, .agent-line),
  .drawing:has(.bundle-key[aria-selected]:active) :is(.bundle-cap, .bundle-line),
  .drawing:has(.install-key[aria-selected]:active) :is(.install-cap, .install-line),
  .drawing:has(.switch-key:active) :is(.switch-cap, .feature-line) { --rise: 0; --key-time: 65ms; }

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
  .bundle-line { --elbow: 598px; --span: -146; }
  .install-line { --elbow: 598px; --span: -81; }
  .feature-line { --span: 28; }
  .seated .feature-line { --extra: 156; }
  .agent-line .small { --elbow: 53px; --span: 212; }
  .bundle-line .small { --elbow: 611px; --span: -159; }
  .install-line .small { --elbow: 611px; --span: -94; }
  .feature-line .small { --span: 123; }
  .leaders :is(.agent-line, .bundle-line, .install-line) path { transform-origin: 0 var(--elbow); }
  .leaders :is(.agent-line, .bundle-line, .install-line) path, .probe {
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
  .legend { transition: color .15s; }
  .plus::after { transition: transform .15s; }
}
@container (max-width: 575px) {
  .leaders .wide { display: none; }
  .leaders .small { display: inline; }
  .agent-key .legend, .bundle-key .legend { left: calc(0px - var(--x)); }
  .switch-key .legend, .install-key .legend { right: calc(var(--x) + var(--w) - 100cqw); }
  .legend { font-size: clamp(13px, 4.1cqw, 17px); padding-inline: .3em; }
  .agent-key .legend, .switch-key .legend { top: calc(5.4cqw - var(--y)); }
  .bundle-key .legend, .install-key .legend { top: calc(63cqw - var(--y)); }
}
@container (max-width: 315px) {
  .legend { padding-inline: 3px; gap: .35em; }
}
@container (max-width: 245px) {
  .legend { font-size: 12px; }
}
</style>

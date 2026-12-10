<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useData } from 'vitepress'
import CopyCommand from './CopyCommand.vue'

const hosts = [
  {
    id: 'claude-code', name: 'Claude Code',
    command: '/plugin install agent-polyfill --marketplace idosal/AgentPolyfill',
    label: 'Install the Claude Code bundle',
    note: 'Run this at the Claude Code prompt in version 2.1.329 or newer, then start a new session.',
  },
  {
    id: 'codex', name: 'Codex',
    command: [
      'codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills',
      'codex plugin add mcp-events@agent-polyfill',
      'codex plugin add mcp-skills@agent-polyfill',
      'codex plugin add mcp-server-cards@agent-polyfill',
      'codex plugin add mcp-tasks@agent-polyfill',
    ].join('\n'),
    label: 'Install Events, Skills, Server Cards and Tasks in Codex',
    note: 'Use Codex 0.172 or newer and Node.js 20+. ARD is available separately.',
  },
  {
    id: 'pi', name: 'Pi', command: 'pi install git:github.com/idosal/AgentPolyfill',
    label: 'Install the five MCP extensions in Pi',
    note: 'Use Pi 1.6.0 and Node.js 22+ for Apps, Events, Skills, Server Cards and Tasks.',
  },
  { id: 'opencode', name: 'OpenCode', note: 'Add the plugins you need to your OpenCode configuration. The terminal and desktop share that configuration.' },
  { id: 'muse-code', name: 'Muse Code', note: 'Add the local marketplace once, then install and approve each plugin you want.' },
  { id: 'grok-bot', name: 'Grok Bot', note: 'Add Skills or Tasks through Connect apps. For Events, connect a watcher to a Grok routine.' },
  { id: 'cursor-ide', name: 'Cursor IDE', note: 'Install Server Cards as a local editor plugin. Cursor also renders MCP Apps natively.' },
  { id: 'antigravity', name: 'Google Antigravity', note: 'Install plugins with the Antigravity CLI. The App and CLI share installed plugins.' },
  { id: 'github-copilot-cli', name: 'GitHub Copilot CLI', note: 'Register a local marketplace and select your plugins. Events and the Tasks fallback use experimental mode.' },
  { id: 'hermes-agent', name: 'Hermes Agent', note: 'Install the plugins on the Hermes gateway and choose the servers each one may use.' },
  { id: 't3-code', name: 'T3 Code', note: 'Choose your thread provider. Codex threads have an Events adapter, and Pi threads can use Tasks.' },
]

// Two ways in, in the order the tagline gives them: bundle the polyfills into
// a plugin (one command for every host), or install them in an agent (a
// command for each host).
const modes = [
  { id: 'bundle', name: 'Bundle it' },
  { id: 'install', name: 'Install it' },
]
const bundleCommand = 'npx agentpolyfill add'

const { frontmatter } = useData()
const mode = ref(modes[0].id)
const selected = ref(hosts[0].id)
const host = computed(() => hosts.find(entry => entry.id === selected.value) ?? hosts[0])

// Tabs: as many hosts as fit on one row, in order, then "+N more", a menu with
// the rest. A host picked from the menu takes the row's last place, so the
// selected host always has a tab. Widths come from a hidden copy of every tab.
const row = ref<HTMLElement | null>(null)
const measure = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)
const leading = ref(5) // before the first measure: about what fits beside the logo
const menuOpen = ref(false)

const selectedIndex = computed(() => hosts.findIndex(entry => entry.id === selected.value))
const shown = computed(() => {
  const list = hosts.slice(0, leading.value)
  if (selectedIndex.value >= leading.value) list.push(hosts[selectedIndex.value])
  return list
})
const rest = computed(() => hosts.filter(entry => !shown.value.includes(entry)))

function fit() {
  if (!row.value || !measure.value) return
  const widths = [...measure.value.querySelectorAll<HTMLElement>('[data-tab]')].map(el => el.getBoundingClientRect().width)
  const more = measure.value.querySelector<HTMLElement>('[data-more]')!.getBoundingClientRect().width
  const gap = parseFloat(getComputedStyle(row.value).columnGap) || 0
  const room = row.value.clientWidth
  const span = (items: number[]) => items.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, items.length - 1)
  if (span(widths) <= room) { leading.value = hosts.length; return }
  const s = selectedIndex.value
  for (let k = hosts.length - 1; k >= 0; k--) {
    const items = widths.slice(0, k)
    if (s >= k) items.push(widths[s])
    if (span([...items, more]) <= room) { leading.value = k; return }
  }
  leading.value = 0
}

function pick(id: string) {
  selected.value = id
  menuOpen.value = false
  nextTick(() => {
    fit()
    document.getElementById(`install-tab-${id}`)?.focus()
  })
}

// The host tabs are measured while their panel shows, so fit again on the way in.
function pickMode(id: string) {
  mode.value = id
  nextTick(() => {
    fit()
    document.getElementById(`install-mode-${id}`)?.focus()
  })
}

function onModeKey(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    pickMode(modes[event.key === 'Home' ? 0 : modes.length - 1].id)
  } else if (step) {
    event.preventDefault()
    pickMode(modes[(index + step + modes.length) % modes.length].id)
  }
}

function onTabKey(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    pick(shown.value[event.key === 'Home' ? 0 : shown.value.length - 1].id)
  } else if (step) {
    event.preventDefault()
    const next = index + step
    if (next >= shown.value.length && rest.value.length) openMenu()
    else pick(shown.value[(next + shown.value.length) % shown.value.length].id)
  }
}

function openMenu() {
  menuOpen.value = true
  nextTick(() => document.querySelector<HTMLElement>('.ap-install [role="menuitemradio"]')?.focus())
}

function onMenuKey(event: KeyboardEvent) {
  const items = [...document.querySelectorAll<HTMLElement>('.ap-install [role="menuitemradio"]')]
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'Escape') {
    menuOpen.value = false
    menuButton.value?.focus()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  } else if (event.key === 'Tab') {
    menuOpen.value = false
  }
}

function onOutside(event: PointerEvent) {
  if (menuOpen.value && !(event.target as Element).closest?.('.ap-install .more-wrap')) menuOpen.value = false
}

let observer: ResizeObserver | undefined
onMounted(() => {
  fit()
  document.fonts?.ready.then(fit)
  observer = new ResizeObserver(fit)
  if (row.value) observer.observe(row.value)
  document.addEventListener('pointerdown', onOutside)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  document.removeEventListener('pointerdown', onOutside)
})
</script>

<template>
  <div v-if="frontmatter.layout === 'home'" class="ap-install">
    <div class="modes" role="tablist" aria-label="Use AgentPolyfill">
      <button
        v-for="(entry, index) in modes" :id="`install-mode-${entry.id}`" :key="entry.id"
        type="button" role="tab" class="mode" :aria-selected="entry.id === mode"
        :aria-controls="`install-mode-${entry.id}-panel`" :tabindex="entry.id === mode ? 0 : -1"
        @click="pickMode(entry.id)" @keydown="onModeKey($event, index)"
      >{{ entry.name }}</button>
    </div>
    <div v-show="mode === 'bundle'" id="install-mode-bundle-panel" role="tabpanel" aria-labelledby="install-mode-bundle">
      <CopyCommand :command="bundleCommand" label="Set your plugin up with AgentPolyfill" :wrap="false" />
      <p class="note">Run it in your plugin's folder with Node.js 18 or later. It asks which polyfills and hosts to set up. <a href="/guide/plugin-authors">Guide for plugin authors</a> · <a href="/guide/plugin-authors#set-your-plugin-up">What each host can carry</a></p>
    </div>
    <div v-show="mode === 'install'" id="install-mode-install-panel" role="tabpanel" aria-labelledby="install-mode-install">
    <div ref="row" class="host-row">
      <div class="tabs" role="tablist" aria-label="Install for">
        <button
          v-for="(entry, index) in shown" :id="`install-tab-${entry.id}`" :key="entry.id"
          type="button" role="tab" class="tab" :aria-selected="entry.id === selected"
          aria-controls="install-panel" :tabindex="entry.id === selected ? 0 : -1"
          @click="pick(entry.id)" @keydown="onTabKey($event, index)"
        >{{ entry.name }}</button>
      </div>
      <div v-if="rest.length" class="more-wrap">
        <button
          ref="menuButton" type="button" class="more" aria-haspopup="menu" :aria-expanded="menuOpen"
          aria-controls="install-more" @click="menuOpen ? (menuOpen = false) : openMenu()"
          @keydown.down.prevent="openMenu()"
        >+{{ rest.length }} more<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg></button>
        <div v-show="menuOpen" id="install-more" class="menu" role="menu" aria-label="More hosts" @keydown="onMenuKey">
          <button
            v-for="entry in rest" :key="entry.id" type="button" role="menuitemradio"
            :aria-checked="entry.id === selected" tabindex="-1" @click="pick(entry.id)"
          >{{ entry.name }}</button>
        </div>
      </div>
      <div ref="measure" class="measure" aria-hidden="true">
        <span v-for="entry in hosts" :key="entry.id" class="tab" data-tab>{{ entry.name }}</span>
        <span class="more" data-more>+{{ hosts.length }} more<svg viewBox="0 0 16 16" aria-hidden="true" /></span>
      </div>
    </div>
    <div id="install-panel" role="tabpanel" :aria-labelledby="`install-tab-${host.id}`">
      <CopyCommand v-if="host.command" :command="host.command" :label="host.label" :wrap="false" />
      <p class="note">{{ host.note }} <a :href="`/guide/getting-started#${host.id}`">{{ host.name }} setup</a> · <a href="/guide/introduction#the-polyfills">Compare all {{ hosts.length }} hosts</a></p>
    </div>
    </div>
  </div>
</template>

<style scoped>
.modes {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  margin-bottom: 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
}
.mode {
  padding: 4px 14px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  transition: color 0.2s, background-color 0.2s;
}
.mode:hover {
  color: var(--vp-c-text-1);
}
.mode[aria-selected='true'] {
  color: var(--vp-c-text-1);
  background: var(--vp-c-default-soft);
}
.mode:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 1px;
}
.host-row {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  margin-bottom: 12px;
  /* The row's rule, under the tabs: the selected tab's bar covers it. */
  box-shadow: inset 0 -1px var(--vp-c-divider);
}
.tabs {
  display: flex;
  gap: 2px;
  min-width: 0;
  overflow: hidden;
}
.tab, .more {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px 8px;
  border-bottom: 2px solid transparent;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  transition: color 0.2s, border-color 0.2s;
}
.tab:hover, .more:hover, .more[aria-expanded='true'] {
  color: var(--vp-c-text-1);
}
.tab[aria-selected='true'] {
  color: var(--vp-c-text-1);
  border-bottom-color: var(--vp-c-brand-1);
}
.more svg {
  width: 14px;
  height: 14px;
}
.more-wrap {
  position: relative;
  flex: none;
}
.menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: 4px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-3);
}
.menu button {
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 14px;
  text-align: left;
  white-space: nowrap;
  color: var(--vp-c-text-1);
}
.menu button:hover, .menu button:focus-visible {
  background: var(--vp-c-default-soft);
  outline: none;
}
.measure {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  height: 0;
  overflow: hidden;
  visibility: hidden;
  pointer-events: none;
}
.note a {
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.tab:focus-visible, .more:focus-visible, .note a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
  border-radius: 4px;
}
</style>

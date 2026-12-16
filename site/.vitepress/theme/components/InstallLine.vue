<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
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

const modes = [
  { id: 'bundle', name: 'Bundle in a plugin' },
  { id: 'install', name: 'Install in an agent' },
] as const
const mode = defineModel<'bundle' | 'install'>('mode', { default: 'bundle' })
const selected = ref(hosts[0].id)
const host = computed(() => hosts.find(entry => entry.id === selected.value) ?? hosts[0])
const emit = defineEmits<{ host: [name: string] }>()
watch(host, entry => emit('host', entry.name))

function onModeKey(event: KeyboardEvent) {
  const other = mode.value === 'bundle' ? 'install' : 'bundle'
  const keys = { ArrowRight: other, ArrowLeft: other, Home: 'bundle', End: 'install' } as const
  if (!Object.hasOwn(keys, event.key)) return
  event.preventDefault()
  mode.value = keys[event.key as keyof typeof keys]
  nextTick(() => document.getElementById('install-mode-' + mode.value)?.focus())
}
</script>

<template>
  <div class="ap-install">
    <div class="modes" role="tablist" aria-label="Set up AgentPolyfill" @keydown="onModeKey">
      <button
        v-for="entry in modes" :id="'install-mode-' + entry.id" :key="entry.id"
        type="button" role="tab" :aria-selected="entry.id === mode"
        :aria-controls="'install-panel-' + entry.id" :tabindex="entry.id === mode ? 0 : -1"
        @click="mode = entry.id"
      >{{ entry.name }}</button>
    </div>

    <div v-show="mode === 'bundle'" id="install-panel-bundle" role="tabpanel" aria-labelledby="install-mode-bundle">
      <CopyCommand command="npx agentpolyfill add" label="Bundle polyfills with your plugin" />
      <a class="setup-link" href="/guide/plugin-authors">Plugin author guide <span class="vpi-arrow-right" aria-hidden="true" /></a>
      <dl class="requirements">
        <div><dt>Run in</dt><dd>Plugin folder</dd></div>
        <div><dt>Requires</dt><dd>Node.js 18+</dd></div>
        <div><dt>License</dt><dd><a href="/about#license-and-trademarks">Apache-2.0</a></dd></div>
      </dl>
    </div>

    <div v-show="mode === 'install'" id="install-panel-install" role="tabpanel" aria-labelledby="install-mode-install">
      <label class="host">
        <span>Agent</span>
        <select v-model="selected">
          <option v-for="entry in hosts" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select>
        <span class="vpi-chevron-down" aria-hidden="true" />
      </label>
      <div aria-live="polite">
        <CopyCommand v-if="host.command" :key="host.id" :command="host.command" :label="host.label ?? host.name" />
        <p class="note">{{ host.note }}</p>
        <a class="setup-link" :href="'/guide/getting-started#' + host.id">{{ host.name }} setup <span class="vpi-arrow-right" aria-hidden="true" /></a>
      </div>
    </div>
    <noscript><a href="/guide/getting-started">Install in an agent</a></noscript>
  </div>
</template>

<style scoped>
.modes {
  display: flex;
  border-bottom: 1px solid var(--ap-rule);
  margin-bottom: 12px;
}
.modes button {
  min-height: 44px;
  flex: 1;
  padding: 8px 3px;
  margin: 0 -1px -1px 0;
  font-size: clamp(14px, 1.35cqw, 23px);
  font-weight: 560;
  letter-spacing: -0.015em;
  line-height: 1.2;
  border: 1px solid var(--ap-rule);
  border-radius: 0.55em 0.55em 0 0;
  transition: background-color 150ms, color 150ms;
}
.modes button:hover { background: var(--vp-c-default-soft); }
.modes button[aria-selected='true'] {
  position: relative;
  font-weight: 700;
  color: white;
  border-color: transparent;
  background: var(--ap-active);
}
.modes button:focus-visible { z-index: 1; }
.ap-install :deep(.ap-cmd) {
  position: relative;
  background: transparent;
  border-color: color-mix(in srgb, var(--vp-c-text-1) 40%, var(--ap-rule));
  padding: 4px 6px 4px max(12px, 1.5cqw);
  min-height: max(54px, 4cqw);
  font-size: clamp(16px, 1.5cqw, 25px);
}
.ap-install :deep(.ap-cmd button) {
  position: relative;
  min-width: 22%;
  font-size: clamp(14px, 1.12cqw, 19px);
}
.ap-install :deep(.ap-cmd button)::before {
  content: '';
  position: absolute;
  left: -1px;
  height: 62%;
  border-left: 1px solid var(--ap-rule);
}
.setup-link {
  display: inline-flex;
  align-items: center;
  gap: 0.48em;
  margin-top: 12px;
  font-size: clamp(16px, 1.4cqw, 23px);
  line-height: 1.4;
  font-weight: 500;
  letter-spacing: -0.02em;
  color: var(--vp-c-brand-1);
  border-bottom: 1px solid;
}
.setup-link:hover { color: var(--vp-c-brand-2); border-bottom-width: 2px; margin-bottom: -1px; }
.setup-link span { transform: rotate(-45deg); width: 1em; height: 1em; }
.requirements {
  margin: 0;
  padding-left: 1%;
  display: grid;
  grid-template-columns: 36% 36% 28%;
  font: 500 clamp(11px, 0.81cqw, 14px)/1.4 var(--vp-font-family-mono);
  letter-spacing: 0.02em;
}
.requirements div + div { border-left: 1px solid var(--ap-rule); padding-left: min(1.68cqw, 28px); }
.requirements dt { color: var(--vp-c-text-2); text-transform: uppercase; letter-spacing: 0.09em; }
.requirements dd { margin: 0; }
.requirements a:hover { color: var(--vp-c-brand-1); text-decoration: underline; }
.host {
  display: flex;
  align-items: center;
  position: relative;
  gap: 14px;
  font-size: max(15px, 1.06cqw);
  font-weight: 580;
}
.host select {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 40px 0 12px;
  border: 1px solid var(--ap-rule);
  border-radius: 7px;
  background: var(--vp-c-bg);
  cursor: pointer;
  font: inherit;
  color: inherit;
  appearance: none;
}
.host select:hover { border-color: var(--vp-c-text-2); }
.host .vpi-chevron-down { pointer-events: none; position: absolute; right: 14px; }
#install-panel-install :deep(.ap-cmd) {
  margin-top: 12px;
  align-items: flex-start;
  font-size: clamp(13px, 0.98cqw, 16px);
  padding-left: 12px;
}
#install-panel-install :deep(code) { padding-block: 10px; }
#install-panel-install :deep(button) { min-width: 42px; }
#install-panel-install :deep(button span) { display: none; }
.note { margin-top: 12px; color: var(--vp-c-text-2); font-size: max(14px,1.02cqw); line-height: 1.5; }
/* White on the brighter orange needs a bold label of at least 18.67px. */
@container (min-width: 1384px) {
  .modes button[aria-selected='true'] { background: #e34a00; }
}
@media (min-width: 900px), (min-width: 560px) and (orientation: landscape) {
  /* The tabs and the command share the first row beneath the assembly. */
  .ap-install {
    display: grid;
    grid-template-columns: 44% 1fr;
    column-gap: 5cqw;
    row-gap: clamp(12px, 1.1cqw, 18px);
    align-items: start;
  }
  .modes {
    grid-area: 1 / 1;
    z-index: 1;
    min-height: max(54px, 4cqw);
    margin: 0;
  }
  [role='tabpanel'] {
    display: grid;
    grid-area: 1 / 1 / 3 / 3;
    grid-template-columns: subgrid;
    grid-template-rows: subgrid;
    align-self: stretch;
    align-items: center;
  }
  .requirements, .host { grid-area: 2 / 1; }
  #install-panel-bundle :deep(.ap-cmd) { grid-area: 1 / 2; }
  #install-panel-bundle .setup-link { grid-area: 2 / 2; justify-self: start; margin-top: 0; }
  #install-panel-install [aria-live] { grid-area: 1 / 2 / 3; align-self: start; }
  #install-panel-install :deep(.ap-cmd), .note:first-child { margin-top: 0; }
}
@media (max-width: 899px) and (orientation: portrait), (max-width: 559px) {
  .modes button { font-size: clamp(13px, 3.7vw, 17px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(15px, 4.35vw, 20px); }
  .host { font-size: 16px; }
  .requirements {
    margin-top: 16px;
    padding-top: 8px;
    border-top: 1px solid var(--ap-rule);
    grid-template-columns: 37% 33% 30%;
    letter-spacing: 0;
  }
  .requirements div + div { padding-left: 10%; }
}
@media (min-width: 560px) and (max-width: 899px) and (orientation: landscape) {
  .ap-install { grid-template-columns: 47% 1fr; column-gap: 3cqw; }
  .modes button { font-size: clamp(12px, 2cqw, 15px); }
  .ap-install :deep(.ap-cmd) { font-size: clamp(13px, 2.2cqw, 16px); }
  .requirements { grid-template-columns: 38% 33% 29%; font-size: 10px; letter-spacing: 0; }
  .requirements div + div { padding-left: 5px; }
}
@media (max-width: 430px), (max-width: 899px) and (orientation: landscape) {
  .ap-install :deep(.ap-cmd button) { min-width: 44px; }
  .ap-install :deep(.ap-cmd button span) { display: none; }
}
@media (max-width: 360px) {
  .requirements { grid-template-columns: 37% 34% 29%; }
  .requirements div + div { padding-left: 6px; }
}
</style>

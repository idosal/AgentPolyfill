<script setup lang="ts">
import { computed, ref } from 'vue'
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
      'codex plugin marketplace add idosal/AgentPolyfill',
      'codex plugin add mcp-events@agent-polyfill',
      'codex plugin add mcp-skills@agent-polyfill',
      'codex plugin add mcp-server-cards@agent-polyfill',
      'codex plugin add mcp-tasks@agent-polyfill',
    ].join('\n'),
    label: 'Install Events, Skills, Server Cards and Tasks in Codex',
    note: 'Use Codex 0.172 or newer and Node.js 20+. ARD and A2A are available separately.',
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
  { id: 't3-code', name: 'T3 Code', note: 'Choose your thread provider. Codex threads have an Events adapter, and Pi threads can use Tasks and A2A.' },
]

const { frontmatter } = useData()
const selected = ref(hosts[0].id)
const host = computed(() => hosts.find(entry => entry.id === selected.value) ?? hosts[0])
</script>

<template>
  <div v-if="frontmatter.layout === 'home'" class="ap-install">
    <div class="host-picker">
      <label for="install-host">Install for</label>
      <select id="install-host" v-model="selected">
        <option v-for="entry in hosts" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
      </select>
      <a href="/guide/introduction#the-polyfills">Compare {{ hosts.length }} hosts</a>
    </div>
    <CopyCommand v-if="host.command" :command="host.command" :label="host.label" :wrap="false" />
    <p class="note">{{ host.note }} <a :href="`/guide/getting-started#${host.id}`">{{ host.name }} setup</a></p>
  </div>
</template>

<style scoped>
.host-picker {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 10px;
  font-size: 14px;
}
.host-picker label, select {
  font-weight: 600;
}
select {
  appearance: auto;
  padding: 5px 8px;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  font: inherit;
}
a {
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 3px;
}
select:focus-visible, a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}
</style>

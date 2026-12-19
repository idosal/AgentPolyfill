---
title: Compatibility
description: Compare native support, standalone adapters and publisher bundles for MCP extensions and Agentic Resource Discovery.
sidebar: false
aside: false
pageClass: ap-compatibility
---

# Compatibility

See which features each agent supports and which ones you can ship with your plugin.

<CompatibilityMatrix />

**Bundle** means a plugin can include the polyfill. **Native** means the host
provides support. **Native + bundle** (shown as **Both** in Markdown) means the polyfill covers cases the host leaves
open. **Plugin** requires a separate install. Other cells name the provider
or connector. A dash means there’s no documented integration.

## What you can ship

Bundle the adapter in the **plugin that registers your MCP server**. Users then
install one package. Adding a server URL or a stdio command alone won't load
a plugin. See the [publisher guide](./guide/plugin-authors) for setup and
[bundled copies](./guide/bundled-copies) for permissions.

[Files](./guide/files) supports uploads and downloads with approval. It follows
an experimental MCP draft. [ARD](./guide/ard) (Agentic Resource Discovery) is a
separate protocol for looking up domains and registries.

[Cursor and Grok Build bundles](./guide/plugin-authors#cursor-grok-build-and-grok-bot)
use the checkout CLI. The table shows standalone integrations for Grok Bot.
Cloud loading of publisher bundles remains unverified.

## Host notes

### OpenCode

- OpenCode handles compatible push events with native automations. The [Events plugin](./guide/events#in-opencode)
  covers polling, webhooks and push schemas that OpenCode skips. Manage native
  watches in `/automation`. Tested on OpenCode 2.4.1 and 2.5.1.
- The **Skills** plugin lists server skills in OpenCode's catalog without
  changing your prompts or system instructions. [How loading works](./guide/skills#in-opencode)
- OpenCode Desktop 2.5 can display MCP Apps with the `experimental.mcp_apps` flag.
  The terminal needs a [separate plugin](./guide/apps#opencode).

### Pi

The [Pi package](./guide/getting-started#pi) includes Apps, Events, Skills,
Server Cards and Tasks. Install Files (Pi 1.8+) and ARD separately. Publishers
can [bundle all seven](./guide/plugin-authors#pi). Enable Pi's MCP extension
for the servers your package registers.

### Claude Code

When the session exposes [`McpEvents`](./guide/events#native-events-in-claude-code),
Claude handles push and polling. The plugin can still receive webhooks.
[Skills](./guide/skills#claude-code) is native in beta from 2.1.332.
[Tasks](./guide/tasks#claude-code) requires an eligible profile.
[Files](./guide/files#claude-code) is in beta for directory connectors.

### Copilot CLI, Hermes and Antigravity

- **Copilot CLI** advertises [Skills](./guide/skills#copilot-cli). Experimental
  builds 1.0.115 and 1.0.116 can start and poll tasks. The [Tasks fallback](./guide/tasks#github-copilot-cli)
  is opt-in. Copilot displays apps in VS Code.
- **Hermes** manages webhooks for servers configured with `events: true`.
  The [Events plugin](./guide/events#in-hermes) leaves those servers to Hermes.
- **Antigravity** supports MCP Apps in its graphical client. See [App and CLI setup](./guide/getting-started#antigravity).

### T3 Code, Muse Code and Grok Bot

- **T3 Code** uses a [dedicated Events adapter for Codex threads](./guide/introduction#t3-code).
  Choose Pi for [Tasks](./guide/tasks#t3-code-with-pi) and [Files](./guide/files#pi).
- **Muse Code and Grok Bot** support domain lookup for ARD. The [Grok Bot plugin](./guide/getting-started#grok-bot)
  includes connectors for Skills, Tasks, Server Cards and ARD. Events can use
  the [Events Cloud or a local watcher](https://github.com/idosal/AgentPolyfill/tree/main/plugins/grok-bot#mcp-events).
  [Skills discovery in Grok Bot](./guide/skills#in-grok-bot) is experimental.

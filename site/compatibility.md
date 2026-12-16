---
title: Compatibility
description: Compare native support, standalone adapters and publisher bundles for MCP extensions and Agentic Resource Discovery.
sidebar: false
aside: false
pageClass: ap-compatibility
---

# Compatibility

**Bundle** adapters work on their own or inside your plugin. **Native** features
come with the host. **Both** marks partial native support with a bundle available.
**Plugin** requires a separate install. A dash indicates no documented integration.

<CompatibilityMatrix />

## What you can ship

Bundle the adapter in the **plugin that registers your MCP server**. Users then
install one package. Adding a server URL or a stdio command alone won't load
a plugin. See the [publisher guide](./guide/plugin-authors) for setup and
[bundled copies](./guide/bundled-copies) for permissions.

[Files](./guide/files) supports uploads and downloads with approval. It follows
an experimental MCP draft. [ARD](./guide/ard) (Agentic Resource Discovery) is a
separate protocol for looking up domains and registries.

## Host notes

### OpenCode

- OpenCode 2.4.1 and 2.5.1 use native automations for compatible push **Events**.
  AgentPolyfill handles polling, webhooks, replay limits and push schemas the
  host skips. Manage native watches in `/automation`. [Delivery details](./guide/events#in-opencode)
- The **Skills** plugin lists server skills in OpenCode's catalog without
  changing your prompts or system instructions. [How loading works](./guide/skills#in-opencode)
- For **Apps** in 2.5, enable `experimental.mcp_apps`. Desktop renders apps directly.
  The terminal needs a [separate experimental plugin](./guide/apps#opencode).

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
- **Muse Code and Grok Bot** support domain lookup for ARD. Grok Bot uses a
  local watcher for Events, connectors for Skills and Tasks, and local helpers
  for discovery. Skills discovery in Grok Bot is experimental.
  [Setup and limitations](./guide/introduction#muse-code-and-grok-bot)

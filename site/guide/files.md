---
title: MCP Files (experimental)
description: Experimental. Save the files your MCP servers’ tools return, outside the conversation.
---

# MCP Files

::: warning Experimental
This plugin implements a draft MCP extension that
[can change at any time, without notice](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle).
When it does, the plugin and the servers that work with it may stop working
together until both follow.
:::

Some MCP tools make a file: an export, a report, an edited document. The File
Uploads and Downloads extension lets a server hand one over by address, so its
contents don’t pass through the conversation. AgentPolyfill implements the
**download** side of
[the draft at commit `8a859b8`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md).
It doesn’t send files. The server also needs to offer the extension.

## Install

To use Files across your own servers, install it by name. The packages that
install several AgentPolyfill plugins together leave it out. A plugin can also
carry [Files for its own servers](./bundled-copies#files).

### Codex

```sh
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-files@agent-polyfill
```

Requires Codex 0.172+ and Node 20.3+. [Codex setup, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/codex).

### Pi

Pi installs a package from Git only whole, so install Files from a clone of the repository,
which has to stay:

```sh
git clone https://github.com/idosal/AgentPolyfill.git
pi install ./AgentPolyfill/polyfills/files/pi/extension
```

Requires Pi 1.8+ and Node 22+. [Pi setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/pi).

In T3 Code, the same extension works through T3's Pi provider: the question appears in T3's composer.

### OpenCode

```sh
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/files/opencode/plugin'
```

That adds it to `plugins` in your global `opencode.json`; reopen the project to load it.
Replace `main` with a commit to pin a version.

Requires OpenCode 2.4.1+. [OpenCode setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/opencode).

### Copilot CLI

```sh
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-files@agent-polyfill
copilot --experimental
```

Requires Copilot CLI 1.0.105+ in experimental mode. VS Code’s Copilot chat loads the same
install, and asks once per chat to let it run. [Copilot CLI and VS Code setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/copilot).

### Antigravity

```sh
agy plugin install https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/antigravity/plugin
```

Requires the Antigravity CLI and Git to install, and Node 20+ on Antigravity's `PATH`. The question is
Antigravity’s own approval card. [Antigravity setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/antigravity).

### Hermes

```sh
hermes plugins install idosal/AgentPolyfill/polyfills/files/hermes/plugin --enable
```

Restart Hermes. It works with every server in your `mcp_servers` that offers the extension;
`plugins.entries.mcp-files.settings.servers` limits it to the ones you name, and `skip` leaves
some out.

Requires Hermes 0.23.4+ and Node 22+. You run `/mcp-files call shop export_orders {"note":"October"}`
yourself, and answer in Hermes’s chooser: Hermes lets a plugin ask only from a command a person runs.
[Hermes setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/hermes).

### Muse Code

From the root of a clone of the repository, add AgentPolyfill’s Muse catalog, then install
and approve Files by name:

```sh
muse plugins marketplace add agent-polyfill "$PWD/muse-marketplace.json"
muse plugins install mcp-files@agent-polyfill
muse plugins approve mcp-files
```

It works with every Muse connection that offers the extension. To limit it to some, name
them: `node tools/muse-grok/select-muse-sources.mjs files shop`.

Requires Muse Code 1.4.25+ and Node 22.18+. Muse can’t put the question to you for a plugin, so you
approve a call by typing the short phrase it shows. [Muse setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/muse).

### Claude Code

There is no plugin. Claude supports the extension itself, in beta, for connectors
from its directory. [Anthropic’s requirements](https://claude.com/docs/connectors/building/files).

## Try it

Ask which of your MCP servers can return files. If one can, ask for a file from it:

> Export the October orders from shop as a file.

You are asked before the tool is called, and shown the server, the tool, its arguments
and where files go. The answer holds the path of each saved file. To try it without a
server of your own, run the [test server in the repository](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/codex#try-it).

## What it checks

- The file comes over `https` from a public address, or from the server’s own.
- Its size and, where the server gives one, its SHA-256 digest match. A file that
  doesn’t match is deleted.
- It is saved in a new private folder, without permission to run, and never over
  another file. Nothing opens it.

The digest shows that it is the file the server described, not that it is safe to open.

The plugin makes a separate connection to each server that offers the extension. That
connection cannot reuse a sign-in you made in your host.

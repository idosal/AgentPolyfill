---
title: MCP Files (experimental)
description: Send local files to MCP tools and save their downloads with your approval.
---

# MCP Files

::: warning Experimental
This plugin implements a draft MCP extension that
[can change at any time, without notice](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle).
When it does, the plugin and the servers that work with it may stop working
together until both follow.
:::

A Files tool can accept a local file, return a download, or do both. Before calling it, the plugin shows the server, tool and arguments. For each upload it shows the full local path, size and type and asks permission to send the bytes to the server or storage it designates. Small files can travel inline. Larger batches use out-of-band storage when the server offers it. The model receives a receipt and the local paths of any downloads. File bytes and storage targets stay out of the conversation. [Pinned draft](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)

## Install

A plugin can also carry Files for its own servers. [Bundled Files](./bundled-copies#files)

### Codex

```sh
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-files@agent-polyfill
```

Requires Codex 0.172+ and Node 20.3+. [Codex setup, settings and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/codex).

### Pi

Files is experimental, so the AgentPolyfill Pi package leaves it out. Install it from a
clone of the repository, which has to stay:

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

Requires Hermes 0.23.4+ and Node 22+. The model can call a Files tool when Hermes provides a session question. You can also type `/mcp-files call shop export_orders {"note":"October"}` and answer in the chooser.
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

Ask which of your MCP servers offers Files. For a tool that accepts an attachment, name the local file you want to send. For example, ask your expenses server to attach `/work/receipt.pdf` to a claim. You can also ask for a download.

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

Before asking, Files reads each regular file locally and records its SHA-256 digest. It checks the approved bytes against that digest before sending them. A local inspection error can reveal whether a path exists, its kind or a size bound, even when the host cannot show a question. UNC paths, share URLs and paths with a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path.

A separately approved call without a local file can return publisher text containing an earlier file’s contents or a storage credential that has left the session’s bounded redaction history.

The plugin makes a separate connection to each server that offers the extension. That
connection cannot reuse a sign-in you made in your host.

# ARD in this plugin

This plugin carries its own copy of Agentic Resource Discovery (ARD). It can
show you the MCP servers listed by a domain or a registry the plugin author
named. Antigravity asks before turning the copy on. The interactive CLI offers
an approval card. The App's session-start hook offers a command once. Display
of the card and notice is unconfirmed in a live session. The copy stays off
in unattended CLI sessions, which include editors connected through `agy acp`,
and in the IDE, which has no plugin hooks.

A CLI session also counts as unattended when `agy` starts in print mode, with
`--dangerously-skip-permissions` or with an option the copy doesn't recognize,
such as `--settings`. After `agy -i "<prompt>"`, Antigravity can send that
first prompt before the copy's tools are ready. They are there for your next
message.

## What it does on this machine

Antigravity starts a local Node.js server and runs short Node.js hooks at
session start, before a tool or model call, and when a turn stops. The copy
checks installed plugins with `agy plugin list --json`. It needs Node.js 20
or newer. One copy can serve the lists of several enabled plugins. The full
`ard-discovery` plugin takes over when enabled.

A lookup reads public ARD documents, AI Catalogs, page links and Server Cards
on the selected origin. The copy shows results as text, including an
`agy mcp add` command for compatible servers. You decide whether to run it.
Each registry search asks for approval again. The card shows your words and
the exact endpoints that will receive them, up to three. The copy displays
results and referrals as text and never follows them.

The copy leaves your MCP configuration alone. It keeps answers in `choices/`,
temporary approvals in `gates/`, and claims and locks under
`~/.gemini/agentpolyfill/ard-discovery/bundles/`.

## Turn it off

Run the command for your installed plugin and reopen the conversation. If the
author moved the folder, use the path to the `server.mjs` beside this README.

```sh
node "$HOME/.gemini/config/plugins/<plugin>/lib/ard/server.mjs" --choice off
```

Use `--choice on` to enable it or `--choice reset` to be asked again.
Turning it off excludes this plugin from shared copies as well. To turn off
every copy, set `"ARD_DISCOVERY_DISABLED": "1"` in
`~/.gemini/agentpolyfill/ard-discovery/settings.json` and restart Antigravity.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

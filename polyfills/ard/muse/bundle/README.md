# ARD in this plugin

The plugin that contains this folder carries its own copy of Agentic Resource
Discovery (ARD). In Muse Code, `ard_copy_discover` looks up the MCP servers
published on a domain the plugin author listed. Registry search is unavailable
on Muse Code because a plugin cannot ask before sending your words to a registry.

## What it does on this machine

Muse starts a Node process to list tools and a short Node command when you submit
a prompt. They ask Muse which plugins and capabilities are enabled. When you
request a lookup, the copy reads the selected origin’s ARD directory, AI Catalog,
page links and Server Cards. It shows the results, any listed registries and a
`muse mcp add` command for each compatible remote it can describe. You decide
whether to run a command. The lookup leaves your server configuration alone.

With the default settings, one approved copy serves the origins listed by the
plugins that carry ARD. A plugin can keep its list separate. Installing and
enabling the full `ard-discovery` plugin gives it precedence.

Muse keeps the plugin’s answer and session locks in
`~/.local/share/muse/plugins/data/<plugin>/ard-discovery/`. Copies coordinate
in `~/.local/share/muse/ard-claims/`. If set, `$XDG_DATA_HOME` replaces
`~/.local/share`. Discovery results are returned as text.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `ard help` to see what to check.

## Turn it off

In Muse Code, type `turn off ard for <plugin>` or `turn on ard for <plugin>`
using the plugin’s ID, then open a new session. Type `ard help` to see the
available phrases. If the plugin asks first, the terminal notice shows the
phrases to decline or turn it on. Unattended sessions skip copies that ask.

For every copy, set `"ARD_DISCOVERY_DISABLED": "1"` in
`~/.local/share/muse/plugins/data/ard-discovery/settings.json`. For one plugin,
set the same key in its own `ard-discovery/settings.json` data file. Remove the
key and open a new session to use the saved answer again.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

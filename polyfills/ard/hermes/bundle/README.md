# ARD in this Hermes plugin

ARD helps you find MCP servers. The plugin that contains this folder includes
its own copy from [AgentPolyfill](https://github.com/idosal/AgentPolyfill).

Hermes asks once in a local interactive session whether to turn on ARD for
this plugin. Choose **Not now** or **Turn on**. Unattended sessions cannot
enable or use the copy.

## What it does on this machine

Hermes starts a short-lived Node.js helper to read the publisher's lists in
`bundle.json` and to handle lookups. Discovery reads public ARD manifests,
catalogs and cards on a listed origin. It shows the results and a Hermes
add command for supported remotes. You decide whether to run that command.

A search shows the exact words and registry endpoints in Hermes's approval
gate before sending a query. A kept Hermes approval covers the same words,
destinations and participating plugins. Up to three listed registries can
receive the query. Results, card links and referrals appear as text. The copy
never follows a referral or a redirect.

Enabled copies can share one set of tools and combine their lists. The
installed and enabled `ard-discovery` plugin takes over from every copy.

Hermes saves your choice in the plugin's `state.json` and an
`ard-picker-offered` marker in its folder under `$HERMES_HOME/plugin-data/`.
The default profile is `~/.hermes`. The copy keeps no discovery or search
history and never reads or edits your MCP server configuration.

## Turn it off

For a plugin named `weather`, type `/weather-ard` in `hermes --tui` and
choose **Not now**. Use the same command and choose **Turn on** to enable it
again. Substitute the name of the plugin that contains this folder.

To turn ARD off for every plugin, run `export ARD_DISCOVERY_DISABLED=1` in
the shell that starts Hermes and restart Hermes there. Run
`unset ARD_DISCOVERY_DISABLED` and restart to restore your saved choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

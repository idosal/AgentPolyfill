# Skills in this Hermes plugin

This folder lets Hermes list the skills that the plugin's MCP servers offer.
Viewing a listed skill shows how to load it. Hermes asks before loading the
skill itself. To read the skill privately before deciding, use the
`show` command in the approval question.

When a session opens, a turn starts, or you use a Skills tool, a Node helper
can start the plugin's declared local server programs or contact its declared
remote servers. Listing reads names, descriptions and file manifests. Loading
reads the skill from its server and checks the files against its published
digests when available. A server can also offer generated content.

Enabled plugins that carry Skills normally share four tools. The newest copy
serves the group, and the first plugin name in alphabetical order wins a tie.
The names in Hermes's skill list identify the plugin that declared each server.
If you install and enable the full `mcp-skills` plugin, it takes over.

The helper writes short skill descriptions and loading instructions under
`$HERMES_HOME/bundled-skills/<serving-plugin>/`. That folder also holds server
history, approval records and helper error output. The copy removes its stub
folder when it stops serving. Hermes keeps your choice and a record of which
sessions loaded skills in the declaring plugin's state under
`$HERMES_HOME/plugin-data/`. The default profile is `~/.hermes`.

## Turn it off

For a plugin named `weather`, type `/weather-skills` in a local Hermes session
that asks for approval. Choose **Not now** to turn Skills off for that plugin
or **Turn on** to enable it again. Use your plugin's name in place of
`weather`. For a plugin named `mcp`, type `/mcp--skills`.

To turn off every bundled Skills copy, set `MCP_SKILLS_DISABLED=1` or
`MCP_SKILLS_OFF=1` in the environment that starts Hermes and restart it.
Unset both and restart Hermes to restore your per-plugin choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

## ARD in this plugin

ARD from AgentPolyfill lets Copilot find MCP servers on domains the plugin
author lists. Copilot starts a Node process for the copy. It briefly starts
headless Copilot to identify installed plugins and check which can participate.

When Copilot lists the tools in an open terminal, the copy asks whether to
turn on ARD for this plugin. “Not now” leaves it off. “Turn on” saves your
choice. If Copilot cannot show the form, or the session is unattended, an
unanswered copy stays off. It sends one notice with the command to turn it on.

`ard_copy_discover` reads ARD manifests, catalogs and cards on an origin
listed in `bundle.json`. It shows its findings and any supported Copilot add
command as text. `ard_copy_search` asks before every search. The form shows
your exact query and the registry endpoints that will receive it. Only
“Send the search” sends the query. Results, card links and referrals appear
as text. The copy never follows a referral or a redirect.

When a session starts, a hook runs `server.mjs --session-context`. While the
copy is on or can still ask, it tells Copilot's model which origins and
registries the two tools cover. Once the copy is off, it adds nothing.

The newest enabled copy can serve the lists of several participating
plugins. Plugin name breaks a version tie. Each plugin can list 64 origins
and three registries. A combined search uses up to three distinct endpoints.
With `"combine": false` the copy serves its own plugin alone. The enabled
full plugin, `ard-discovery`, takes over from every copy. If copies cannot
share a private claims folder, each serves its own plugin.

If Copilot cannot confirm the installed copy, the server offers no tools. It sends
an MCP log notification and writes the reason on stderr. Start Copilot with
`--log-level debug` to see that message in its host log.

## Controls and storage

From this installed folder, run `node choice.mjs off` for this plugin,
`node choice.mjs on` to enable it, or `node choice.mjs reset` to be asked
again. Restart open Copilot sessions after changing an answer. Start Copilot
with `ARD_DISCOVERY_DISABLED=1` to turn off every ARD copy.

Under `COPILOT_HOME` (normally `~/.copilot/`), `ard-choices/` holds answers,
`ard-notices/` records notices, and `ard-claims/` and `ard-locks/` coordinate
the copies. The copy needs Node 22.13 or newer with SQLite. Results stay in
memory. The copy never reads or writes your MCP server configuration.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

# What this is

The plugin you installed carries a copy of Agentic Resource Discovery (ARD) from
[AgentPolyfill](https://github.com/idosal/AgentPolyfill). It can show you the MCP servers
a publisher lists and search the registries the plugin author named in `bundle.json`.

## What it does on this machine in Codex

Codex starts a Node helper. It runs `codex plugin list` and, when needed, `codex mcp list`
to identify installed copies. The enabled `ard-discovery` plugin takes over if you install it.
The first ARD request in an interactive session asks whether to turn ARD on for this plugin.
An unattended session leaves an unanswered choice for later.

A domain lookup reads the ARD manifest, catalogs and cards on a listed origin. It shows
the results and, where Codex can add the server from the command line, a command you can run.
For each search, Codex shows your exact query and the registry endpoints. Choosing
**Send the search** sends those words to the listed registries. Results and referrals are
shown as text. The helper never follows referrals or adds a server to your configuration.

Copies you turn on can share their lists. Each search uses up to three distinct registry
endpoints. Under `CODEX_HOME` (normally `~/.codex`), `ard-claims/` records which copy
serves each plugin in a thread. The helper may run `ps` on macOS or PowerShell on Windows
to check whether a claim is still in use. Your answer and temporary question markers live
in `bundled-ard/<plugin>@<marketplace>/`. The helper does not store queries or results.

## Turn it off

From the installed copy's folder, run `node "./helper.js" --choice off` and start a new
Codex session. Use `--choice on` to enable it or `--choice reset` to ask again. The
settings command uses the same Codex home as the enabled plugin.

For all ARD copies, quit Codex, run `export ARD_DISCOVERY_DISABLED=1`, and start Codex
from that terminal. Use `unset ARD_DISCOVERY_DISABLED` and restart to allow ARD again.
In PowerShell, use `$env:ARD_DISCOVERY_DISABLED = '1'` and `Remove-Item Env:ARD_DISCOVERY_DISABLED`.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)

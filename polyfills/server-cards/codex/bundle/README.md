# Server Cards in this plugin

The plugin you installed carries a copy of Server Cards from
[AgentPolyfill](https://github.com/idosal/AgentPolyfill). When you ask about a site the
plugin lists, Codex can show you its MCP Server Cards and the commands you can run to
add the servers. You decide whether to run a command.

## What it does on this machine

Codex starts a Node helper. It runs `codex plugin list --json` and, for copies that can
combine, `codex mcp list --json` to identify the installed launchers. The author lists
the sites in `bundle.json` beside this file. A lookup reads public documents on the
selected origin, refuses redirects and shows add commands as text. The helper never
starts the servers in a card or reads or writes your personal server configuration.

When several plugins allow it, one copy handles their listed origins together. A plugin
can ask before its first lookup. In a turn you start in the TUI or composer, choose
**Not now** to keep it off or **Turn on** to continue. An unattended turn cannot answer.
The full Server Cards plugin takes over when enabled.

Your Codex home is `~/.codex` unless you set `CODEX_HOME`. The helper uses
`cards-claims/` there to record which copy serves a plugin in each thread. It may
check a process with `ps` on macOS or PowerShell on Windows. Your answer lives in
`bundled-cards/<plugin>@<marketplace>/choice`, with temporary question markers beside it.
Card lookups leave no cache on disk.

## Turn it off

Open a terminal in this installed folder and run `node "./helper.js" --choice off`.
Use `--choice on` to turn it on or `--choice reset` to restore the author's default.
Use the same Codex home as the session and start a new session after changing the setting.
For these commands, the owner plugin must be enabled, the full Server Cards plugin
disabled and the global switch unset.

To turn off every Server Cards copy, quit Codex, run `export MCP_SERVER_CARDS_DISABLED=1`
in the terminal and start Codex there. Run `unset MCP_SERVER_CARDS_DISABLED` and restart
to allow the copies again. In PowerShell, use `$env:MCP_SERVER_CARDS_DISABLED = '1'`
and `Remove-Item Env:MCP_SERVER_CARDS_DISABLED`.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)

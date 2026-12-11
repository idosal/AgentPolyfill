# What this is

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

The plugin you installed carries a copy of Files from AgentPolyfill. It lets Codex
save files returned by this plugin's MCP tools. The file contents stay out of the
conversation. Files starts without asking unless the publisher chose to ask first.
Codex shows you the server, tool, arguments and destination before each transfer.

## What it does on this machine

Codex starts a Node helper. It reads Codex's configuration to respect server
reservations and organisation policy. It lists local marketplaces and checks each
one by name for installed and enabled plugins. It uses `codex mcp get` to check
each server's launcher and tool rules. HTTP servers and publishers that share a
server name also require the effective inventory from `codex mcp list`.
If the account installation can affect which copy serves, tools become available
after Codex confirms it. If the full Files plugin is confirmed later, this copy
withdraws its tools and cancels any unanswered setup or transfer question.
It may run a local process-status command to check which copy serves a session.

Listing file servers can start the plugin's declared local servers and connect
to its declared HTTP servers. One helper can also serve other plugins carrying
Files. An approved call can fetch a file from the server or from an address it
supplies. The transfer form shows the allowed destinations. Files saves the
download and reports its path. It never opens or runs it.

Under your Codex home (`~/.codex` unless you set `CODEX_HOME`), Files keeps these files.

- `files-claims/` records which helper serves each plugin in a session.
- `bundled-files/<plugin>@<marketplace>/choice` holds your answer. Temporary
  question markers sit beside it.
- In that same plugin folder, `downloads/` holds saved files and
  `<plugin>-files.log` records activity. Each plugin keeps its own files.

## Turn it off

From this README's installed folder run `node "./helper.js" --choice off`,
then start a new Codex session. Use `--choice on` to turn Files back on or
`--choice reset` to restore the publisher's default. Use the same Codex home
as the session. The plugin must be enabled and the full Files plugin disabled.

To turn off every Files copy, quit Codex, set `MCP_FILES_OFF=1` in the
environment that starts Codex and restart it. Unset it and restart to allow
Files again. An enabled full `mcp-files` plugin takes over from every copy.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

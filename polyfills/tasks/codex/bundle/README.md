# Tasks in this plugin

The plugin you installed carries a copy of Tasks from AgentPolyfill. Its servers can
run work in the background. Codex shows you the server, tool and arguments and asks
before each start. Once you approve, the helper follows the task and can wake your
Codex session when the server finishes or needs your input.

Codex starts a Node helper. It reads Codex configuration and runs `codex plugin list`,
`codex mcp list` and `codex mcp get` to check which servers the plugin can use.
On a Tasks request it starts eligible local servers and connects to eligible HTTP servers.
One copy can also serve other enabled plugins that carry Tasks and allow combining.
If this plugin asks before enabling Tasks, its first interactive request shows the choice.
When the full MCP Tasks plugin is enabled, it handles Tasks.

The helper polls running tasks and uses `codex queue --resume` to notify a local session.
If you set `MCP_TASKS_CODEX_REMOTE`, the queue command uses that Codex app server.
A trusted Codex SessionStart hook can reconnect pending tasks when you resume the thread.
Without the hook, call `list_tasks` to resume polling. A hook never approves or starts a task.

The helper writes these files under `CODEX_HOME`, which defaults to `~/.codex`.

- `tasks-claims/` records which helper serves a plugin in each session. On macOS or
  Windows the helper can run `ps` or PowerShell to check a process that holds a claim.
- `bundled-tasks/<plugin>@<marketplace>/choice` keeps your answer across plugin versions.
- `bundled-tasks/combined/threads/<session>/` holds the polling lock and `tasks.json`
  with task handles, approved arguments, server task IDs, status, questions and results.
  The `routing/` folder records the publishers of saved handles. It holds records for
  publishers that have left the group and a temporary file while a handover is in progress.
  When two helpers serve different groups in the same thread, a `group-…/` folder holds
  the other group's tasks until the groups can join again.
  A plugin set to serve separately uses its own `<plugin>@<marketplace>` in place of `combined`.

The appearance of the bundled forms in the Codex TUI and desktop app has not been
confirmed in a live session.

## Turn it off

In a terminal in this installed folder, run `node "./helper.js" --choice off` and start
a new Codex session. Use `--choice on` to enable Tasks for this plugin, or `--choice reset`
to restore its default. If you set `CODEX_HOME`, use the same value in the terminal.

For all Tasks copies, quit Codex, run `export MCP_TASKS_OFF=1` and start Codex from
that terminal. Run `unset MCP_TASKS_OFF` to allow Tasks again. In PowerShell, use
`$env:MCP_TASKS_OFF = '1'` and `Remove-Item Env:MCP_TASKS_OFF`.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

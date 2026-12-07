## What this is

The plugin that contains this folder carries Tasks from AgentPolyfill. It lets
Copilot follow long-running tools on that plugin's MCP servers. Copilot CLI
requires experimental mode to load extensions, and that mode enables native
Tasks in the stock CLI. This copy joins without tools by default. It offers
fallback tools only when you start Copilot with `MCP_TASKS_FALLBACK=1`.

## What it does on this machine

Copilot can ask permission to launch two extensions. In fallback mode one
checks which plugins the session uses. The other connects to their declared
servers to discover task tools, starts a separate process for a local server,
and contacts the configured URL for an HTTP server. Copilot shows you the
server, tool and arguments before each task starts. The copy polls open tasks
and can wake this session when a task finishes or needs your input.

By default the newest participating copy serves the plugins that carry Tasks.
Copilot CLI 1.0.121 lists the other plugins’ Tasks extensions as `failed` when they
exit after the election. Their servers are available through the elected copy.
It lists the extension that checks the plugins the same way once that check is done.
A plugin can ask to turn its copy on first or keep its servers separate.
Installing and enabling the full `mcp-tasks` plugin takes over for all copies.

Copilot uses `tasks-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

In `~/.copilot/` (or `COPILOT_HOME`), `bundled-tasks/` holds session records
including approved arguments, task handles, input requests and results. Copies
serving together share a store. Separate copies have their own. The
`tasks-choices/`, `tasks-notices/` and `tasks-mounts/` folders remember answers,
notices and open plugin folders. The `tasks-start/`, `tasks-claims/` and
`tasks-locks/` folders coordinate the extensions. Windows uses PowerShell for
directory permission checks. Operation on Windows is unconfirmed in a live session.

## Turn it off

From this folder, run `node choice.mjs off` for this plugin, `node choice.mjs on`
to enable it, or `node choice.mjs reset` to restore the plugin's default.
The command uses Node 22.13 or newer with SQLite and starts Copilot briefly
to look up the installation. For a plugin opened with `--plugin-dir`, keep its
fallback session open while running the command. Restart open sessions afterward.

To turn off every Tasks copy, set `MCP_TASKS_OFF=1` before starting Copilot.
Unset it and restart to enable the copies again. Unset `MCP_TASKS_FALLBACK`
and restart to return to stock Copilot's native Tasks.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

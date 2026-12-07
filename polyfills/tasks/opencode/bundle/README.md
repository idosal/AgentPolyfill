## What this is

This is Tasks from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The plugin containing this folder carries its own copy. OpenCode can start long-running
tools on that plugin’s MCP servers and tell the session when a task finishes or needs input.

## What it does on this machine in OpenCode

Tasks runs inside OpenCode. When you use the tools or saved tasks resume, it starts a
separate process for each participating local server it discovers, or connects to that
server’s configured URL. Tasks polls a running task over that connection. It uses
the configuration the plugin declares and the transports enabled in this OpenCode location.

Before a task starts, the terminal displaying the session shows the server, tool and
complete arguments for your approval. It also shows questions from a running task.
A task that needs approval stays unstarted if nobody answers. The owner may also ask
once whether to turn its copy on. By default the tools are available without that setup question.

Participating plugins share one set of tools unless the author selects separate service.
The full Tasks plugin takes over when it is active. OpenCode stores your setup answer at
`mcp-tasks/bundled/choices/<plugin hash>/answer` in its data directory
(`$XDG_DATA_HOME/opencode`, normally `~/.local/share/opencode`).
Task handles, approved arguments, pending questions and results live under
`mcp-tasks/bundled/combined/<location hash>/threads/<session>/`. A separate copy
uses `owners/<plugin hash>/` in place of `combined/`. A new leader can reopen a shared handle.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status. When the project, personal configuration or an earlier plugin already defines a server name, the copy skips it. The `list_task_servers` answer and the local command palette’s settings for this copy give the reason. Run `opencode mcp list` to inspect the project’s servers.

## Turn it off

In a local terminal, choose **Change Tasks for `<plugin>`** in the command palette.
Choose **Not now** to turn this plugin’s Tasks off, or **Turn on** to enable it again.
You can also set `"options": {"tasks": {"off": true}}` on its plugin entry in
`opencode.json`. Setting `"options": {"off": true}` turns off every bundled family in it.
To disable all Tasks copies, start OpenCode with `MCP_TASKS_OFF=1` in its environment.
A task already started may continue running on its server.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

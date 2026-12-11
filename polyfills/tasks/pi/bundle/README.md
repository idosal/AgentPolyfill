## What this is

This is Tasks from AgentPolyfill, an [independent open-source project](https://github.com/idosal/AgentPolyfill).
The Pi plugin containing this folder carries a copy so you can run a long tool call on one of its MCP servers.
Pi shows you the server, tool and arguments before each start. Choose **Decline** or **Start it**.

## What it does on this machine

Tasks runs inside Pi. To discover tools or follow a saved task, it opens a separate connection to a participating
plugin’s server. For a local server it starts another copy of the server command. For a remote server it contacts
the configured HTTP endpoint. Tasks polls while the session is open. It can wake that session when a task finishes
or needs input. After you reopen the session, wakes wait until you start a turn.

Normally one copy serves all participating plugins. The newest copy takes over and keeps the session’s task handles.
A plugin can keep its tasks separate. When a Pi session starts with the full Tasks extension enabled, the bundled copies stand down.

Pi keeps task handles, server IDs, approved arguments, progress, questions and results under
`~/.pi/agent/mcp-tasks-pi/bundled/combined/threads/<session>/`. A separate copy uses its plugin’s installation hash
in place of `combined`. Pi stores your choice in `~/.pi/agent/mcp-tasks-pi-choices/<plugin hash>/choice`.
`PI_CODING_AGENT_DIR` replaces `~/.pi/agent`.

## Turn it off

Type `tasks preference <package>` in Pi and choose **Not now**. Type `tasks preference` to see the package names.
Choose **Turn on** to enable the plugin’s copy again. Your choice applies to this session and future starts.
A task already started can keep running on its server.

To disable Tasks for every plugin, start Pi with `MCP_TASKS_OFF=1 pi`. Unset the variable and restart Pi to enable
Tasks with your saved choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

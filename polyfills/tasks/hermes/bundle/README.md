# Tasks in this Hermes plugin

This folder lets you start long-running tasks on the MCP servers the plugin
declares. Ask Hermes to start a job and return its result. Review the server,
tool and arguments before approving the start. When the job asks a question,
type your answer in the Hermes form and submit it. Closing the form leaves
the question pending.

For a plugin named `weather`, type `/weather-tasks servers` to list
them. Use `/weather-tasks start SERVER TOOL {}` to start a task. Hermes shows
the tool and its arguments and asks you to approve each start.

Use `list` to see this session's task IDs, `get ID` to check progress,
`input ID` to answer a question, `result ID` to read the result, or
`cancel ID` to stop the task. For one text field, type the answer after `input ID` and confirm it in Hermes.
Use a JSON object for a multi-field form. Return to the same session to use its IDs.

Hermes starts a Node helper when you use the command or reopen a session
with saved tasks. It can start a declared local server process or connect
to a declared remote server. It polls tasks until they finish.
Plugins that bundle Tasks can share one command. Your plugin's command
tells you which command serves the group. Type that command without
arguments to change the serving plugin's own setting.

To receive a notification in the originating session, grant the plugin
running the command permission to wake Hermes. For `/weather-tasks`, run
`hermes config set plugins.entries.weather/runtime.allow_gateway_injection true`.
Without the grant you can still start tasks and poll for input and results.
After a different plugin takes over, its own grant applies.

The default profile is `~/.hermes`. Task handles, arguments, progress,
pending questions and results are saved by session in
`$HERMES_HOME/bundled-tasks/.combined/threads/`. A plugin that runs separately
uses its own name in place of `.combined`. Polling can resume after a handoff
or restart if the server still has the upstream task. Hermes saves your choice under
`$HERMES_HOME/plugin-data/` in the owning plugin's state folder.

## Turn it off

Type `/weather-tasks` in a local session that can show Hermes choices.
Choose **Not now** to turn off Tasks for that plugin or **Turn on** to
enable it again. Use the name of the plugin you want to change, even when
another plugin serves the group's tasks.

Set `MCP_TASKS_OFF=1` before starting Hermes to turn Tasks off everywhere.
Unset it and restart Hermes to restore your choices. Installing and enabling
the full `mcp-tasks` plugin makes it take over.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

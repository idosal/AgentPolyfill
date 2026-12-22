## What this is

This plugin carries its own copy of Tasks from AgentPolyfill. In Muse Code you can
list jobs on its approved MCP servers, start a job, check its handle and cancel it.
Muse applies its tool approval settings when you call `run_task`.

## What it does on this machine

Muse starts a Node process for the copy and a short Node command when you submit a
prompt. These commands use Muse to check installed plugins, approvals and sessions.
They need Node 22.13 or later with SQLite. Listing jobs connects to the selected
publisher. It can start its declared local process or contact its declared HTTP server.
Starting a job sends that server the tool name and arguments.

If a job asks a multiple-choice question, Muse shows the question and its options
in chat. After you select an option, `reply_to_task_choice` checks the question
again and sends the value behind your selected label. This answers the publisher’s
question. Security approvals still go through Muse.

For one required text field, type the displayed reply prefix followed by your
answer in the same Muse chat. The prompt hook
records that text for the question in a private SQLite file. The reply tool
takes the task and question IDs, reads the typed answer once, and checks it
against the publisher’s field. Other forms stay pending. If delivery is uncertain,
check the same handle. The copy records each attempt before sending the answer.

Approved copies can share one set of tools. A shared copy keeps handles, publisher
identities, task status and results in `~/.local/share/muse/bundled-tasks/tasks.sqlite`,
keyed by session. A separate copy uses `plugins/data/<plugin>/mcp-task-monitor/handles/`
under the same Muse data folder. While a job runs, its handle lasts as long as the
publisher keeps the job. If the publisher sets no limit, the handle lasts until 7 days
after the last check that reached the publisher. Finished results are available for up
to ten minutes. A session keeps up to 64 handles. When all are taken, a new job replaces
the one left unchecked the longest, if that is over an hour. The replaced job continues
at its publisher.
A successor can use a handle while its original publisher still knows the task.

Copies coordinate under `~/.local/share/muse/tasks-claims/` and keep session locks
and your saved answer under `plugins/data/<plugin>/mcp-task-monitor/`.
If you set `XDG_DATA_HOME`, it replaces `~/.local/share`.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `tasks help` to see what to check.

## Turn it off

Type `turn off tasks for <plugin>` in the Muse terminal and open a new session.
Type `tasks help` for the plugin IDs and exact phrases, or
`turn on tasks for <plugin>` to enable a copy again. A plugin that asks before
starting shows its choice in the terminal. An unattended session leaves that copy off.

For all plugins, set `"MCP_TASKS_OFF": "1"` in
`~/.local/share/muse/plugins/data/mcp-task-monitor/settings.json`.
Remove the key and open a new session to enable the copies again.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)

# MCP Tasks in Hermes

Hermes 0.23.4 gateway users can start SEP-2663 tasks, continue their conversation,
receive a notification when input is needed, and retrieve the result in the same
session. You can ask Hermes to run the task or use the slash command.

Watch the Hermes terminal approve a job, confirm the name and retrieve the greeting.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-hermes.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/tasks-hermes.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/tasks-hermes.gif" alt="Watch the Hermes terminal Tasks walkthrough">
  </picture>
</a>

[Watch the 21-second walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-hermes.mp4).

## Local setup

Copy the contents of `plugin/` into `$HERMES_HOME/plugins/mcp-tasks/`, enable
`mcp-tasks` in the profile’s `plugins.enabled` list, and allow task notifications to
start a turn:

```yaml
plugins:
  entries:
    mcp-tasks:
      allow_gateway_injection: true
      settings:              # optional
        servers: [jobs]      # only these servers
        skip: [archive]      # never these
```

Restart the gateway with Node 22 on its PATH. By default, all eligible servers in the
profile and its enabled portable packages can be used. A server must appear in every `servers` list
present in the profile's plugin settings and in Hermes’s loaded settings, including
its legacy `config` fallback. An empty list grants none. A name in either `skip` list
excludes the server. Each session owns its Tasks
connection. Stdio servers start a separate process. Servers with host tool
filters, managed sign-in or dynamic identity are skipped. Task notifications
require the injection grant. To disable the plugin, set `MCP_TASKS_OFF=1`
before launching Hermes.

Starting with Hermes 0.23.6, the plugin also serves MCP servers from enabled
[portable Agent Plugins v1 packages](https://hermes-agent.nousresearch.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages).
Hermes reads `plugin.json` and `mcp.json` at the package root. The plugin uses
the server name Hermes registered. For example, `Ticket.Board` becomes
`ticket-board`. The same `settings.servers`, `settings.skip` and consent rules
apply to both sources. A profile entry wins on a name collision, even when
disabled. An inherited package spending policy leaves the server with Hermes.

Discovery reads the active profile's registrations and the installed metadata.
User packages live in the profile's `plugins/` directory. User and bundled
packages must be named in `plugins.enabled` in the profile's `config.yaml`.
Disabled, removed, project-only and self-owned packages are excluded. It skips
ambiguous names, changed definitions, unresolved variables and explicit paths
outside the package. Hermes supplies `PLUGIN_ROOT` and `PLUGIN_DATA` to local
servers. A declaration that uses the external data folder as its working
directory or an explicit file path is skipped. Package-specific trust gates,
costs, deadlines and app requirements stay with Hermes. Managed plugin settings
or a same-name managed server also exclude package declarations. Native Python
plugins have no declarative MCP server entry. Without a compatible registry,
the plugin serves eligible profile entries. A portable HTTP server on port 80
with configured headers is skipped because the transport can forward those
headers on an upgrade to HTTPS. Use the final HTTPS address.
If Hermes cannot read the managed `config.yaml`, `/mcp-tasks servers` explains why
package servers are unavailable. Bundled copies include the same reason in their
server listing and `/<plugin>-tasks` command. A copy whose `mcp/plugin.json`
cannot confirm its owner shows a session notice.

## Use

Ask Hermes, for example, “Start the ask job on the jobs server, ask me for my
name, and return the result.” Hermes shows the server, tool, and complete
arguments before starting. When the server asks a question, enter your answer
in the Hermes form and submit it to send it. For a question with several
fields, enter a JSON object. A text field that asks for an email address, a
URI, a date or a date and time says so, and an answer that isn't one isn't
sent. Closing the form leaves the question pending.
Starts, answers, and cancellation requests from chat require a viewer that
can put a question to you. You can check progress and read results directly.

The slash command uses the same tasks and session IDs.

1. Run `/mcp-tasks servers`, then `/mcp-tasks start jobs ask {}`. Review the
   server, tool and arguments in Hermes’s chooser. Declining makes no tool call.
2. When the session wakes, use `/mcp-tasks input TASK` to see the requested
   fields. For one text field, type `/mcp-tasks input TASK Operations` and
   confirm the answer. For a multi-field form, enter a JSON object. The command and its arguments may be retained in host history.
3. Use `/mcp-tasks result TASK` for the result. The commands `list`, `get TASK`
   and `cancel TASK` inspect or stop a task. Reopen the original session after a gateway restart to resume polling.
   Running `/mcp-tasks list` also reattaches the session. Recovery also
   requires the upstream server to retain the task across connections.

While a turn is running, a notice waits for it to end, for ten minutes at most.
Results the agent read during the turn are not announced.

A server can ask for input before it creates a task. Ask for such a task in the chat,
because `/mcp-tasks start` can't show that question.

## Compatibility

The session helper uses MCP revision 2026-07-28 and the shared
[SEP-2663 Tasks client](../core). The gateway viewer must support choice
prompts. Portable package discovery requires Hermes 0.23.6.

## Bundle Tasks in another plugin

From an AgentPolyfill checkout, run
`node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/collection --host hermes tasks`.
The setup command places the copy
in `mcp/lib/tasks/` beside your portable `mcp/plugin.json` and `mcp/mcp.json`,
and wires it into the collection's native `runtime/__init__.py`. Enable the
collection in Hermes 0.23.6 or later and put Node 22 on the gateway's PATH.

For a collection named `weather`, ask Hermes to list task servers or use
`/weather-tasks servers`. The copy
starts without a question by default. Each task start still needs approval.
Type `/weather-tasks` without arguments to turn Tasks off or on for that
plugin. The newest combining copy runs the group's task command and keeps
the existing session's task handles. The plugin named `mcp` uses
`/mcp--tasks` because the full plugin provides `/mcp-tasks`.

To let the active command wake the originating session, the operator grants
its native plugin permission with, for example,
`hermes config set plugins.entries.weather/runtime.allow_gateway_injection true`.
Polling works without this grant. See the [installed copy's guide](bundle/README.md).

# MCP Tasks for GitHub Copilot CLI

Start a task on an MCP server, continue the session while it runs, and return
to it when the server needs input or the task finishes. This is the client
side of [SEP-2663](https://github.com/modelcontextprotocol/ext-tasks/blob/cc9aaac1047a9440b07486e38f37060bbebeef4c/seps/2663-tasks-extension.md)
for MCP revision 2026-07-28.

Watch the opt-in fallback ask for approval, collect the requested field and confirm delivery.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-copilot.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/tasks-copilot.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/tasks-copilot.gif" alt="Watch the opt-in fallback ask for approval, collect the requested field and confirm delivery">
  </picture>
</a>

[Watch the 20-second walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-copilot.mp4).

## Native Tasks and fallback

Stock Copilot CLI 1.0.115 and 1.0.116 started and polled a SEP-2663 task
in experimental mode. Stock 1.0.121 in experimental mode also shows the
task's question in the terminal, sends the answer and returns the result.
Stock 1.0.116 in default mode
returned ordinary tool content. Native form handling and visible idle wake
depend on the client. Try the native tool first. This extension joins without
registering tools or opening connections by default. Only in a profile where
you verified that the actual tool call lacks native Tasks, set
`MCP_TASKS_FALLBACK=1` before starting the host to enable the adapter.

## Install

Requires Copilot CLI 1.0.115 or newer, experimental extensions, and Node 20+.

```sh
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-tasks@agent-polyfill
copilot --experimental
```

For a local checkout, pass its path to `copilot plugin marketplace add`. Use
`copilot plugin uninstall mcp-tasks@agent-polyfill` to remove the plugin.

## Use

Ask Copilot which configured MCP servers offer Tasks. When it starts a task,
review the server, tool and arguments in Copilot's dialogs. Declining or
closing the dialog sends no start to the server. A task that needs input
wakes the session and uses Copilot's form. Ask for its status or result, or
cancel it, using its local task ID.

- Use an interactive Copilot terminal. The extension waits up to two minutes
  for a form response and leaves the action unapproved if the host cannot
  collect it. VS Code and other Copilot surfaces have separate UI coverage.
- The extension reads the MCP entries that Copilot reports as enabled in
  this session. It opens a separate connection. Stdio servers run a second
  process and the extension cannot reuse Copilot’s OAuth sign-in.
- State stays under `mcp-tasks/` in the Copilot config directory. Set
  `MCP_TASKS_OFF=1` before launching Copilot to disable the extension.
- The tool shows text and text resources. Binary result blocks are omitted.
- Checkboxes, selections and primitive inputs follow the shared client's
  supported form schema. Requests for sampling, roots or URL input are
  left unanswered. The extension treats server content as data.

## Servers from installed plugins

The fallback supports plugin servers from Copilot CLI 1.0.121. It uses the
session's server name and the enabled installation that supplies it. A plugin
can override a personal server with the same name. Discovery, tool filters
and approval also apply to plugin servers. If the plugin is disabled while
the question is open, the task does not start.

Legacy plugins can supply an inline declaration, a relative JSON file, or a
standard MCP config file. Portable plugins can supply a versioned `mcp.json`.
The reader skips its own plugin, ambiguous or missing installations, paths
outside the installation, private settings, relative working directories and
host-managed sign-in. The [Copilot discovery rules](../../events/copilot/README.md#servers-from-installed-plugins)
give the file order, supported schemas and variable limits.

The [Tasks conformance table](../codex/docs/conformance.md) describes the shared client's protocol support.

## Bundle Tasks in another plugin

The [bundle manifest](bundle-manifest.json) puts a copy in `lib/tasks` and
registers `<plugin>-tasks` and `<plugin>-tasks-inventory` in `extensions/`.
Use the owner's `plugin.json` name for `{owner}` and the copy's directory for
`{folder}`. Copilot needs experimental mode to load either extension. That
mode enables native Tasks in the stock CLI. The copy joins without tools
by default and offers its seven tools only when `MCP_TASKS_FALLBACK=1`.

The newest copy serves the participating plugins' declared servers. Equal
versions use plugin name order. The tools use the serving plugin's prefix.
Combined copies share this session's task handles across a change of leader.
Set `"combine": false` in the copy's `bundle.json` to serve only this owner
with its own store. Set `"ask": true` to request permission to enable the
copy. By default there is no setup question. Each task start still requires
Copilot's approval dialog. The enabled full plugin takes over for all copies.

Copilot uses `tasks-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

The [copy's README](bundle/README.md) covers state, per-plugin controls and
the global off switch. [Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies).

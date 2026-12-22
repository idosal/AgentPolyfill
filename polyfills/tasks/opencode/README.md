# MCP Tasks for OpenCode

Run a long tool on a configured MCP server and return to it when it completes
or asks for input. The plugin implements the client side of
[SEP-2663](https://github.com/modelcontextprotocol/ext-tasks/blob/cc9aaac1047a9440b07486e38f37060bbebeef4c/seps/2663-tasks-extension.md)
at MCP revision 2026-07-28.

Watch the terminal session approve a task and deliver an answer.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-opencode.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/tasks-opencode.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/tasks-opencode.gif" alt="Watch the OpenCode terminal Tasks walkthrough">
  </picture>
</a>

[Watch the 27-second walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-opencode.mp4).

Watch OpenCode Desktop collect a name and display the greeting in the same thread.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-opencode-desktop.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/tasks-opencode-desktop.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/tasks-opencode-desktop.gif" alt="Watch the OpenCode Desktop Tasks walkthrough">
  </picture>
</a>

[Watch the 17-second walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-opencode-desktop.mp4).

## Install

Requires OpenCode 2.4.1 or newer. Clone AgentPolyfill and add the full path to
the plugin folder to the `plugins` array in OpenCode's configuration.

```json
{
  "plugins": ["/path/to/AgentPolyfill/polyfills/tasks/opencode/plugin"]
}
```

Open the project in the terminal or in OpenCode Desktop. For Desktop, the global
OpenCode configuration can load the plugin for every project. Remove the entry to uninstall.

## Use

Ask OpenCode which MCP servers offer Tasks. When it starts a task, the
active frontend shows the server, tool and arguments before the approval choice.
The session gets a follow-up when the task completes or needs input. When a
task asks for input, type your answer directly for a single text field. For other forms, enter a JSON object using the displayed fields. A text field that asks for an email address, a URI, a date or a date and time says so, and an answer that isn't one isn't sent.

- Approval or input needs a terminal or a focused Desktop window displaying the exact session. Desktop uses its experimental GUI plugin entry point and native confirm and text dialogs. Switching sessions invalidates a pending answer. A disconnected frontend leaves the question unanswered.
- The tool shows text and text resources. Binary result blocks are omitted.
- The plugin uses a separate connection to an enabled MCP server and does
  not read OpenCode's stored sign-in. Stdio servers run a second process.
  Reload the plugin after adding or changing an MCP server.
- Set `MCP_TASKS_OFF=1` before starting OpenCode to disable Tasks in the
  plugin. Task state lives under `opencode/mcp-tasks/` in the XDG state
  directory, with a separate folder for each location.

## Verification

The shared protocol and FastMCP checks are listed in the
[client conformance table](../codex/docs/conformance.md). The OpenCode
integration test uses a pinned OpenCode server and an isolated tool fixture.
It checks the exact question, one-time session-scoped replies, decline, wake,
and the structured answer received by the server. The real 2.4.1 terminal
also exercised decline, approval, wake, and a typed answer that reached the
server in `tasks/update`. Desktop 2.4.2 also exercised decline, approval,
notification, a typed JSON answer and the final greeting in the original thread. Run `npm ci` in
`../core`, `../../../tools/opencode` and here, then `npm run typecheck`,
`npm run build` and `npm test`.

## Bundle Tasks in another plugin

An OpenCode 2.4.1 or newer V2 plugin can carry Tasks for the MCP servers it declares
with `ctx.mcp.transform`. Use the setup command from an AgentPolyfill checkout:

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/your/plugin --host opencode tasks
```

Ship the files listed in [bundle-manifest.json](bundle-manifest.json) under `vendor/tasks`,
including both generated owner wrappers. The server wrapper at `.` calls `withTasks`
and the terminal wrapper at `./tui` calls `withTasksTerminal`, each with the previous
export and your server plugin’s exported ID. Task approval and input use the terminal
displaying the session. The full plugin supplies the Desktop integration.

By default one elected copy offers seven tools for the participating plugins. Each task
start asks for approval. Set `"ask": true` in `vendor/tasks/bundle.json` to ask before
enabling the copy, or `"combine": false` for a separate tool set and store. The terminal
palette entry **Change Tasks for `<plugin>`** controls this plugin’s participation.
See the [bundled copy guide](https://agentpolyfill.com/guide/bundled-copies).

OpenCode 2.4.1 listed the bundled tools alongside Events, routed a decline and an approval
through the owner’s dialog, and loaded the full Tasks tools when that plugin was present.
The bundled palette and paged review have not been exercised in an interactive terminal session.

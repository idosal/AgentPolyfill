# MCP Tasks for Pi

Run a configured MCP server's long tool call as a task. Pi asks before starting it, follows it while the session is open, and starts a follow-up turn when the task finishes or needs input.

Implements the client side of `io.modelcontextprotocol/tasks` ([SEP-2663](https://github.com/modelcontextprotocol/ext-tasks/blob/cc9aaac1047a9440b07486e38f37060bbebeef4c/seps/2663-tasks-extension.md)) for [MCP 2026-07-28](https://github.com/modelcontextprotocol/ext-tasks/blob/cc9aaac1047a9440b07486e38f37060bbebeef4c/specification/2026-07-28/tasks.md). The [client rules and checks](docs/conformance.md) cover the shared protocol and the Pi adapter.

Watch Pi approve a background report and retrieve it when the session wakes.

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-pi.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/tasks-pi.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/tasks-pi.gif" alt="Watch Pi approve a background report and retrieve it when the session wakes">
  </picture>
</a>

[Watch the 16-second walkthrough](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/tasks-pi.mp4).

## Install

Requires Pi 1.6 and Node 22 or newer. The AgentPolyfill Pi package includes
Tasks. To install Tasks on its own, run the second command from a checkout.

```bash
pi install git:github.com/idosal/AgentPolyfill
# From a checkout, just Tasks
pi install ./polyfills/tasks/pi/extension
```

For a single run, use `pi -e ./polyfills/tasks/pi/extension`. Keep the checkout while the local package is installed. Remove it from that checkout with `pi remove ./polyfills/tasks/pi/extension`.

The same extension runs in T3 Code through its [Pi provider](../t3/README.md).

## Use

Configure a Tasks-capable server in Pi's built-in MCP settings. Ask Pi which servers can run tasks, or use `list_task_servers`. `start_task` shows the server, tool and arguments for your approval. `get_task`, `get_task_result`, `provide_task_input`, and `cancel_task` act on a task from the current session. `list_tasks` shows the tasks belonging to that session.

### A report with an interactive view or a download

On Pi, Events can display task progress in the status line without a model
turn. When you request the completed result, Apps can offer its interactive
view on the original server. Files can offer to save downloads declared in
the result. Each extension must be enabled for the same session and server.
Bundled copies must also agree on the publisher. Install Files separately
if you want downloads.

Opening a view and saving a file have separate approvals. Skipping a download
leaves the choice open for the next result read. After approval the helper
claims the download once, even if the transfer fails. Saved results cannot
borrow credentials from a later connection. None of these actions runs the
original tool again.

The extension handles discovery, task-aware tool calls, polling, results and cancellation. It uses Pi's existing dialogs and session messages for approvals, in-task questions and wakes. It creates no dashboard, remote service, or automatic server configuration.

## Servers and limits

- The Tasks client opens a separate connection to an eligible Pi MCP server. Stdio servers run a second process. OAuth, Pi provider credentials and header command substitutions are unavailable on that connection.
- Pi must expose the tool through its callable MCP catalog. An approval shows the exact arguments on a separate connection. Pi's permissions for an ordinary call to the original tool do not run for that separate call.
- The extension polls. After a restart it resumes saved tasks when the session opens, and holds wakes until the person starts a turn. A closed session does not poll.
- For a short question, type your answer or select a choice in Pi. For a short form, enter one answer per line and submit them together. Longer or more complex forms show the schema before asking for a JSON answer. A field that asks for an email address, a URI, a date or a date and time says so. Pi checks your answers before sending them to the server. Closing a question for an existing task leaves it pending. A server can also ask for forms before creating the task. Closing one of those stops setup. Pi supports up to five setup rounds and twelve questions. Sampling, roots, URL forms and unsupported fields are refused.
- The real-host checks use Pi 1.6.0 with a stdio server and a separate FastMCP 4.2.6 server over Streamable HTTP. See the [verification status](docs/conformance.md) for RPC and terminal coverage.
- Set `MCP_TASKS_OFF=1` before starting Pi to disable registration and connections. Pi 1.6.0's public extension API does not expose native Tasks negotiation. Pi's `--no-mcp` also prevents this extension from connecting.
- The extension stores task state in `mcp-tasks/` in Pi's agent directory. Set `MCP_TASKS_STATE` to use another directory. Uninstalling leaves that state behind.

## Bundle Tasks in another plugin

From an AgentPolyfill checkout, add Tasks to a Pi package with the setup command.

```bash
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/package --host pi tasks
```

The command installs the files in [the manifest](bundle-manifest.json) under `vendor/tasks` and appends
`./vendor/tasks/bundled.js` to `pi.extensions`. Declare your MCP servers in your package’s own extension.
Pi adds the serving package’s prefix to all seven tools, for example `tasks_acme_start_task`.
The copy starts automatically. Pi still asks before each task start.

Set `"ask": true` in the copy’s `bundle.json` to ask before enabling Tasks for your package.
Set `"combine": false` to use a separate tool set and store. The [copy’s README](bundle/README.md)
describes the session files and preference controls. To remove the copy, repeat the command with `--remove tasks`.

## Development

```bash
(cd ../core && npm ci)
(cd ../../events/pi && npm ci)
npm ci
npm run typecheck
npm run build
npm test
node --test --no-warnings test/real-bundles.ts
```

To run HTTP interop, install the hash-pinned dependencies in
[`../codex/test/interop/requirements.txt`](../codex/test/interop/requirements.txt)
into a Python environment, then run `MCP_TASKS_INTEROP_PYTHON=/path/to/python npm run interop`.

The installable bundle is in `extension/dist/index.js`. [Security and data handling](SECURITY.md) describes the separate connection and what is stored.

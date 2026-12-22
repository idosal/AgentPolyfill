# mcp-files for Hermes Agent (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this plugin's
`/mcp-files` command, you call such a tool, and the file is saved on your computer. Its
contents don't go into the conversation. You approve each call in Hermes's own chooser.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. Hermes doesn't support the extension itself.

## Sending files

For example, type `/mcp-files call shop attach {"file":{"localPath":"/work/receipt.pdf"}}`, or ask Hermes to attach that file using `call_file_tool`.
Relative paths start in the agent’s working directory when Hermes supplies it.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Relative paths require an existing local directory declared by the current Hermes session. Otherwise use an absolute path. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Requires Hermes Agent 0.23.4 or newer, Git, and Node 22 or newer on the `PATH` Hermes
starts with. Install and enable it by name, then restart Hermes:

```sh
hermes plugins install idosal/AgentPolyfill/polyfills/files/hermes/plugin --enable
```

By default, the plugin uses eligible profile and portable plugin servers that offer
the extension. Use `servers` to limit access and `skip` to exclude servers.

```yaml
plugins:
  entries:
    mcp-files:
      settings:
        servers: [shop]   # optional: only these
        skip: [archive]   # optional: never these
```

`--ref` with a commit pins a version. To install from a clone instead, copy the contents of
`plugin/` into `$HERMES_HOME/plugins/mcp-files/` and add `mcp-files` to
`plugins.enabled`. To turn the
plugin off, set `MCP_FILES_OFF=1` before launching Hermes, or remove it from
`plugins.enabled`.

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
the plugin serves eligible profile entries.
If Hermes cannot read the managed `config.yaml`, `/mcp-files servers` explains why
package servers are unavailable. Bundled copies include the same reason in their
server listing and `/<plugin>-files` command. A copy whose `mcp/plugin.json`
cannot confirm its owner shows a session notice.

## Use

```text
/mcp-files servers
/mcp-files describe shop export_orders
/mcp-files call shop export_orders {"note":"October"}
```

| Command | What it does |
|---|---|
| `servers` | Lists your named servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe SERVER TOOL` | Shows one tool's description and input schema. |
| `call SERVER TOOL {JSON}` | Asks for approval, sends any local files, and reports where it saved each download. |

Before a call, Hermes's chooser shows the server, the tool, every argument, the limits and
the folder. A long question comes in parts that show whole in a terminal of 80 by 24, and
only the last part offers "Approve this file call". Advance through each earlier part
with "Show the rest". Typing the final yes on an earlier part cancels. "Do not call it"
is selected first. Closing the chooser or giving any unoffered answer cancels the call.

The entire question lapses after nine minutes. On a Hermes surface with an untimed chooser,
the slash-command thread can stay in the chooser until you answer or dismiss it. A late yes
cannot call the tool. Hermes may keep the command and its arguments in history. The question,
the call and its transfers together end after 29 minutes.

The model can list servers with `list_file_servers`, inspect local path arguments with `describe_file_tool`, and request a transfer with `call_file_tool`. Hermes shows the question through the callback for the current conversation. If the session has no way to ask, the tool refuses the call. The command remains available wherever Hermes supplies a command chooser.

To try it without a server of your own, run the test server from a clone of the repository,
add it to `mcp_servers` and name it in the settings above:

```sh
node polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

```yaml
mcp_servers:
  shop:
    url: http://127.0.0.1:8931/mcp
```

## Settings

Under `plugins.entries.mcp-files.settings`, beside `servers`:

| Setting | What it does |
|---|---|
| `dir` | The folder files are saved in. By default, `mcp-files/downloads/` in `HERMES_HOME`. |
| `max_mb` | The most a call may download, in MB (256 by default). |
| `origins` | Allowed origins for uploads and downloads, separated by commas. |
| `connect_timeout_ms` | How long to wait for a server to connect (10000 by default). |

They do what `MCP_FILES_DIR`, `MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS` and
`MCP_FILES_CONNECT_TIMEOUT_MS` do [in Codex](../codex/README.md#settings).

## Servers and limits

- **A server runs twice.** The plugin opens a connection of its own to each named server
  that offers MCP Files. Connections belong to the routing key and durable session ID.
  The next command after a chat reset retires the previous helper. Idle helpers close
  on the first 30-second sweep after 15 minutes without a running command. A local
  server starts with the MCP SDK's default environment (`PATH`, `HOME`, `USER` and a
  few others) and its own `env`.
- Profile servers and installed portable plugin servers share the same grants. A server must be in
  every `servers` list present in the file's plugin settings and in Hermes's loaded settings
  (which can include legacy `config`). An empty list grants none. A name in either
  `skip` list excludes the server.
- Hermes handles servers with `tool_costs`, `spend_limit` or `cost_unit` so its cost
  approvals and spending tally apply. The `servers` command reports the exclusion.
  A server with a tool filter, one that signs in through Hermes (`auth: oauth`), one that needs a
  client certificate or a per-user identity header, one that takes a value from Hermes's
  `.env`, and one on the legacy SSE transport are left alone, with the reason. Servers supplied only by a managed overlay are outside the profile inventory. The plugin never reads Hermes's
  stored sign-ins or `.env`.
- Hermes's enabled and disabled flags apply, including numeric values. A local entry must
  pass the installed Hermes pre-spawn filter. Missing validation leaves the server out
  with a reason in `servers`.
- Each call uses its own configuration snapshot. Before and after the chooser the plugin
  compares the grants, server entries and the four settings above. A difference cancels the call.
- The gateway retains download targets in process memory to redact replies across idle
  helper restarts. Each session keeps the newest targets that fit both 1,200 strings
  and 1 MiB of serialized history. Older targets lose that redaction coverage. A session
  reset, plugin unload or 24 hours of inactivity discards the history.
- Command arguments must be a JSON object with finite numbers. The helper pipe accepts
  frames up to 4 MiB in either direction. An oversized incoming frame stops the helper.
- **Hermes's approval of the server's own tools doesn't apply.** A call this plugin makes
  goes through its own question instead.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- The classic CLI and the gateway support the chooser on Hermes 0.23.6.

[Security limits](SECURITY.md) and [client conformance](docs/conformance.md).

## Bundle Files in another plugin

From an AgentPolyfill checkout, run the setup command with your plugin's path.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/weather --host hermes files
```

Hermes 0.23.6 or newer loads the collection's `runtime/` native plugin and
`mcp/` portable package. Follow the setup output to enable the collection.
Keep your server declarations in `mcp/mcp.json`. The copy lives in
`mcp/lib/files/`. It starts without a question by default. Set `"ask": true`
in the copy's `bundle.json` to ask once, or `"combine": false` to serve alone.

For a plugin named `weather`, use `/weather-files servers`, `describe` or
`call`. With no arguments, `/weather-files` changes your preference.
The newest participating copy provides the group's command, with plugin name
order breaking version ties. Another member's command tells you which command
serves the group. You approve each transfer in the Hermes chooser. After a file
saves, the model receives its full local path on the next turn in the same chat. Downloads and logs
live under `$HERMES_HOME/bundled-files/<server-owner>/`, including when another
plugin leads the group. Hermes resolves conflicts between server declarations
before a copy reads the registered servers.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

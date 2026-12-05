# mcp-files for Hermes Agent (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this plugin's
`/mcp-files` command, you call such a tool, and the file is saved on your computer. Its
contents don't go into the conversation. You approve each call in Hermes's own chooser.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the **download** side of the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. It
doesn't send files. Hermes doesn't support the extension itself.

## Install

Requires Hermes Agent 0.23.4 or newer, Git, and Node 22 or newer on the `PATH` Hermes
starts with. Install and enable it by name, then restart Hermes:

```sh
hermes plugins install idosal/AgentPolyfill/polyfills/files/hermes/plugin --enable
```

By default, the plugin uses eligible servers in the profile's `mcp_servers` that offer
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
| `call SERVER TOOL {JSON}` | Asks you, calls the tool once, saves the files it returns, and answers with the result and the paths. |

Before a call, Hermes's chooser shows the server, the tool, every argument, the limits and
the folder. A long question comes in parts that show whole in a terminal of 80 by 24, and
only the last part offers "Call it and save its files". Advance through each earlier part
with "Show the rest". Typing the final yes on an earlier part cancels. "Do not call it"
is selected first. Closing the chooser or giving any unoffered answer cancels the call.

The entire question lapses after nine minutes. On a Hermes surface with an untimed chooser,
the slash-command thread can stay in the chooser until you answer or dismiss it. A late yes
cannot call the tool. Hermes may keep the command and its arguments in history.

You run the command; the model doesn't. Hermes lets a plugin ask only from a command a
person runs, so the plugin offers the model no tool. It works where Hermes has a chooser
for plugin commands: the classic CLI and the terminal UI.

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
| `origins` | The only origins files may come from, comma-separated. |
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
- The plugin reads `mcp_servers` from the profile's `config.yaml`. A server must be in
  every `servers` list present in the file's plugin settings and in Hermes's loaded settings
  (which can include legacy `config`). An empty list grants none. A name in either
  `skip` list excludes the server.
- Hermes handles servers with `tool_costs`, `spend_limit` or `cost_unit` so its cost
  approvals and spending tally apply. The `servers` command reports the exclusion.
  A server with a tool filter, one that signs in through Hermes (`auth: oauth`), one that needs a
  client certificate or a per-user identity header, one that takes a value from Hermes's
  `.env`, and one on the legacy SSE transport are left alone, with the reason. Servers that
  plugin packages or a managed overlay bring aren't used. The plugin never reads Hermes's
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
- **Checked in Hermes 0.23.6** on macOS: in the classic CLI by hand, at 120 by 40 and 80 by
  24, and through the gateway the terminal UI uses. **Not checked:** messaging platforms, the desktop app, Linux by hand
  (CI runs the tests there against Hermes 0.23.4), and Windows.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Development

```bash
for d in tasks/core files/core files/hermes; do npm ci --prefix polyfills/$d; done
cd polyfills/files/hermes
npm run typecheck
npm run build       # plugin/dist/helper.mjs and the shared Python modules (committed)
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/helper.ts --bundle dist/helper.mjs
python3 test/gateway.py   # with HERMES_PYTHON and HERMES_SRC, as in ../../../tools/hermes
```

The shared client is [`../core`](../core). The Python half shares
[`tools/hermes/shared`](../../../tools/hermes/shared) with AgentPolyfill's other Hermes plugins.

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

# mcp-files for OpenCode (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this
plugin, the file is saved on your computer and OpenCode is told where. The plugin
doesn't put its contents in the conversation. You approve each call in the OpenCode
terminal or window that shows the session.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. OpenCode 2.4.1 doesn't support the extension itself.

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
Relative paths start in the current OpenCode project directory.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Requires OpenCode 2.4.1 or newer and Git. OpenCode runs the plugin, so you don't need
Node.

```bash
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/files/opencode/plugin'
```

That adds it to `plugins` in your global configuration (`~/.config/opencode/opencode.json`),
so it loads in every project the next time OpenCode opens one. Replace `main` with a commit
to pin a version. To remove it, run `opencode plugin remove` with the same text.

To load it from a clone instead, add the full path of its `plugin` folder to `plugins`, in
the global configuration or a project's `opencode.json`:

```json
{
  "plugins": ["/path/to/AgentPolyfill/polyfills/files/opencode/plugin"]
}
```

Saved files and the log stay in `opencode/mcp-files/` in the XDG data folder (normally
`~/.local/share/opencode/mcp-files`).

## Use

Configure an MCP server that offers the extension, on protocol revision 2026-07-28, in
OpenCode's `mcp` configuration. Then ask for a file from it:

> Export the October orders from shop as a file.

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists your servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. |
| `call_file_tool` | Asks for approval, sends any local files, and reports where it saved each download. |

OpenCode adds them in the `mcp_files` namespace. The plugin asks its own question, with
the server, the tool, every argument, the limits and the folder. After a yes, the call is
put to OpenCode's own permission rules for the server's tool, as they are then, as
OpenCode puts the model's call of that tool: a `deny` refuses it, and an `ask` asks in
OpenCode's prompt.

- **In the terminal** the question comes in parts that fit the window, and only the last
  part offers "Approve this file call". "Do not call it" is selected first, and Esc
  is a no.
- **In OpenCode Desktop** it is a confirmation dialog, in a focused window that shows the
  session. This uses Desktop's experimental GUI plugin entry point.
- **Nobody there, nothing called.** A question that no terminal or window showing the
  session takes within 90 seconds isn't asked, and one that is shown and left for ten
  minutes lapses. Switching to another session closes it. `opencode run` has no one to
  ask.

To try it without a server of your own, run the test server from the clone and add it to
OpenCode's configuration:

```bash
node AgentPolyfill/polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

```json
{ "mcp": { "shop": { "type": "remote", "url": "http://127.0.0.1:8931/mcp", "oauth": false } } }
```

## Settings

Set these in the environment OpenCode starts with: `MCP_FILES_OFF=1`, `MCP_FILES_DIR`,
`MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS`, `MCP_FILES_SERVERS`, `MCP_FILES_SKIP` and
`MCP_FILES_CONNECT_TIMEOUT_MS`. They do what they do
[in Codex](../codex/README.md#settings).

`MCP_FILES_OFF=1` is also how to turn the plugin off once OpenCode takes files itself.
OpenCode doesn't tell a plugin what it declares to a server, so it can't find out.

## Servers and limits

- **Each chat opens its own Files connections.** For a local server this starts an
  additional process with OpenCode's environment, the server's settings and its working
  directory. Five minutes after the chat's last Files call finishes, the plugin closes
  its connections. The next call reconnects with the chat's redaction memory intact.
- **Only servers OpenCode has connected** in the project are used. One that is turned
  off, failed or waits for a sign-in is left alone, and so is one whose configuration
  holds a `{env:…}` or `{file:…}` value. The plugin never reads OpenCode's stored
  sign-ins: a remote server that also answers without one is used without it, and the
  question says so.
- **OpenCode's own choices hold.** A tool OpenCode doesn't have isn't used, so a tool
  that a server lists only to clients that take files isn't available here.
- **Other plugins don't see the call.** One that watches OpenCode's calls of the server's
  tool isn't told about a call this plugin makes. The question takes its place.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- **Checked in OpenCode 2.4.1's terminal** on macOS, at 80 by 24 and 70 by 20, with a
  scripted model, and with one of OpenCode's free models choosing the tools, and in
  **OpenCode Desktop 2.4.5** on macOS. **Not checked:** Linux by hand (CI runs the tests
  there), and Windows.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Bundle Files in another plugin

For OpenCode 2.4 or later, declare your plugin's MCP servers with
`ctx.mcp.transform(...)`. From a checkout of AgentPolyfill, run
`node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host opencode files`.
Publish the files listed in [bundle-manifest.json](bundle-manifest.json) in
`vendor/files`, together with the generated owner wrappers. They wrap your
server and terminal exports with `withFiles` and `withFilesTerminal`, using
the original server plugin's id. The terminal handles transfer questions.

By default the copy starts without a setup question. Each transfer still needs
approval in the session and permission for the server's original tool.
The newest participating copy serves the combined list. Ties go to the first
plugin id in name order. Set `"combine": false` in `vendor/files/bundle.json`
to serve your plugin alone, or `"ask": true` for an initial terminal question.
The bundled transfer was confirmed against OpenCode 2.4.1 through its session
and permission APIs. The bundled dialog has not been checked by hand in the terminal.
[Settings and storage for the installed copy](bundle/README.md)

## Development

```bash
for d in tasks/core files/core files/opencode; do npm ci --prefix polyfills/$d; done
npm ci --prefix tools/opencode
cd polyfills/files/opencode
npm run typecheck
npm run build       # plugin/ (committed)
npm test
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/plugin.ts --bundle server.js
```

The shared client is [`../core`](../core). The tests run the pinned OpenCode in
[`tools/opencode`](../../../tools/opencode), with a home of its own and a scripted model.

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

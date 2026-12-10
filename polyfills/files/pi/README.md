# mcp-files for Pi (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this
extension, the file is saved on your computer and Pi is told where. The extension
doesn't put its contents in the conversation. You approve each call in Pi's own dialog.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this extension and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`.

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
Relative paths start in the Pi session’s working directory.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Requires Pi 1.8 and Node 22 or newer. Files is experimental, so `pi install git:github.com/idosal/AgentPolyfill` leaves it out. Install it from a clone, and keep the clone you install from.

```bash
git clone https://github.com/idosal/AgentPolyfill.git
```

```bash
pi install ./AgentPolyfill/polyfills/files/pi/extension
```

For a single run, use `pi -e ./AgentPolyfill/polyfills/files/pi/extension`. To remove it,
run `pi remove` with the same path. Saved files and the log stay in `mcp-files/` in Pi's
agent folder (normally `~/.pi/agent`).

## Use

Configure an MCP server that offers the extension, on protocol revision 2026-07-28, in
Pi's `mcp.json`. Then ask for a file from it:

> Export the October orders from shop as a file.

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists your servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. |
| `call_file_tool` | Asks for approval, sends any local files, and reports where it saved each download. |

The question shows the server, the tool, every argument, the limits and the folder. "Do not
call it" is selected first. In a terminal too small for all of it, it comes in parts, and
only the last one offers "Approve this file call". A window under 40 columns or 16 lines
can't show it, and then nothing is called.

To try it without a server of your own, run the test server from the clone and add it to
Pi's `mcp.json`:

```bash
node AgentPolyfill/polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

```json
{ "mcpServers": { "shop": { "url": "http://127.0.0.1:8931/mcp" } } }
```

## Settings

Set these in the environment Pi starts with: `MCP_FILES_OFF=1`, `MCP_FILES_DIR`,
`MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS`, `MCP_FILES_SERVERS`, `MCP_FILES_SKIP` and
`MCP_FILES_CONNECT_TIMEOUT_MS`. They do what they do
[in Codex](../codex/README.md#settings).

`MCP_FILES_OFF=1` is also how to turn the extension off once Pi takes files itself. Pi
doesn't tell an extension what it declares to a server, so it can't find out.

## Servers and limits

- **A server runs twice.** The extension opens a connection of its own to each server that
  offers MCP Files, because Pi's doesn't declare it. A local server is started a second time,
  in the same environment.
- **No server you sign in to through Pi** (an `oauth` setting, `auth.provider`, or a sign-in
  Pi started), and none whose configuration runs a command for a value (`!command`). A server
  that also answers without a sign-in is used without it, and the question says so.
- **Pi's own choices hold.** A server that is turned off or hidden isn't used, nor is a tool
  Pi hides, excludes or doesn't list. So a tool that a server lists only to clients that take
  files isn't available here. With `--no-mcp`, nothing is.
- **Other extensions don't see the call.** One that checks Pi's MCP tool calls isn't asked
  about a call this extension makes. The question takes its place.
- **In print and JSON mode** there is no one to ask, so nothing is called.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- **Checked in Pi 1.8.0's terminal and RPC mode** on macOS, with a scripted model, and with
  a small local model (Qwen 3.5 2B through Ollama) choosing the tools: no request ran the
  server's tool twice, but that model got the file through the extension in only some of
  them. Checked in **T3 Code 0.1.13** with its Pi provider: T3 shows the whole question in
  its composer, each yes saves one file, and "Do not call it" calls nothing. **Not
  checked:** on Linux and Windows.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Bundle Files in another plugin

A Pi package can carry Files for the MCP servers its extensions register with
`pi.registerMcpServer()`. From this checkout, run the following with the path
to the owning package.

```bash
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/package --host pi files
```

The command copies the files listed in the manifest to `vendor/files` and appends
`./vendor/files/bundled.js` to `pi.extensions` in the package’s `package.json`.
The package needs a name. Keep the extension that declares its servers.

Files starts without a setup question. In `vendor/files/bundle.json`, set
`"ask": true` to ask before this package participates, or `"combine": false` to
give it its own tool set. By default the newest enabled copy serves the group,
with package name order breaking ties. The tool names begin with `files_` and
identify the serving package. Pi still asks before each transfer. Each plugin’s
downloads stay with its own log under Pi’s agent directory.

[Bundle manifest](bundle-manifest.json) · [Storage and preferences](bundle/README.md)

## Development

```bash
for d in tasks/core files/core files/pi; do npm ci --prefix polyfills/$d; done
cd polyfills/files/pi
npm run typecheck
npm run build       # extension/dist/index.js and bundle/bundled.js
node build.mjs --check
npm test
node ../../../tools/bundle-notices.mjs . --plugin extension --entry src/index.ts
node ../../../tools/bundle-notices.mjs . --plugin bundle --entry src/bundled.ts --bundle bundled.js
```

The shared client is [`../core`](../core). `npm run interop` runs the extension in Pi against
[PDF Tools](../codex/test/interop/pdf-tools.ts).

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`extension/THIRD_PARTY_LICENSES.txt`](extension/THIRD_PARTY_LICENSES.txt).

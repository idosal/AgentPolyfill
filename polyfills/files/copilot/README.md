# mcp-files for GitHub Copilot CLI (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this
extension, the file is saved on your computer and Copilot is told where. The extension
doesn't put its contents in the conversation. You approve each call in Copilot's own
dialogs.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this extension and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. Copilot CLI 1.0.105 doesn't support the extension itself.

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
Relative paths start in the local session’s tool working directory when Copilot supplies it.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Requires GitHub Copilot CLI 1.0.105 or newer, with experimental mode on: Copilot loads
extensions only in experimental mode. Copilot runs the extension with its own Node.

```bash
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-files@agent-polyfill
copilot --experimental
```

To install from a clone instead, pass its path to `copilot plugin marketplace add`. For a
single run, use `copilot --experimental --plugin-dir ./AgentPolyfill/polyfills/files/copilot/plugin`.
To remove it, run `copilot plugin uninstall mcp-files@agent-polyfill`. Saved files and the
log stay in `mcp-files/` in Copilot's home (`COPILOT_HOME`, normally `~/.copilot`).

The first session asks once whether the extension may have elevated permissions ("skip
tool permission prompts, register hooks"). It uses them for two things:
`list_file_servers` and `describe_file_tool`, which only read, run without Copilot's
prompt, and a short note reaches the model at the session's start. `call_file_tool`
always goes through Copilot's prompt. Copilot doesn't load the extension without them.

## Use

Configure an MCP server that offers the extension, on protocol revision 2026-07-28, in
Copilot's `mcp-config.json` or a trusted project's `.mcp.json`. Then ask for a file
from it:

> Export the October orders from shop as a file.

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists your servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. |
| `call_file_tool` | Asks for approval, sends any local files, and reports where it saved each download. |

A call goes through Copilot's own prompt for `call_file_tool` first. Then the extension
asks its own question, in Copilot's form, with the server, the tool, every argument, the
limits and the folder. It comes in parts that show whole in a terminal of 80 by 18 or more
(the choices need 80 by 20), and only the last part offers "Approve this file call". "Do not call it" is selected first. Esc, Ctrl-D,
or a typed answer other than "Approve this file call" is a no, and a question left for
ten minutes lapses. In `copilot -p` there is no one to ask, and nothing is called.

To try it without a server of your own, run the test server from the clone and add it to
`mcp-config.json`:

```bash
node AgentPolyfill/polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

```json
{ "mcpServers": { "shop": { "type": "http", "url": "http://127.0.0.1:8931/mcp", "tools": ["*"] } } }
```

## Settings

Set these in the environment Copilot starts with: `MCP_FILES_OFF=1`, `MCP_FILES_DIR`,
`MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS`, `MCP_FILES_SERVERS`, `MCP_FILES_SKIP` and
`MCP_FILES_CONNECT_TIMEOUT_MS`. They do what they do
[in Codex](../codex/README.md#settings). `MCP_FILES_CONFIG` names a servers file of your
own (`{"mcpServers": {...}}`), used instead of Copilot's files and its list of the
session's servers.

`MCP_FILES_OFF=1` is also how to turn the extension off once Copilot takes files itself.
Copilot doesn't tell an extension what it declares to a server, so it can't find out.

## Servers and limits

- **A server runs twice.** The extension opens a connection of its own to each server
  that offers MCP Files, because Copilot's doesn't declare it. A local server is started a
  second time, with the environment Copilot gives the extension, which in Copilot 1.0.105
  is the one Copilot gives its servers (sensitive variables such as `GITHUB_TOKEN` taken
  out). GitHub's documentation describes a smaller set for servers (`PATH` and a few of the
  platform's variables); if your Copilot passes only that, give a server that needs a
  setting from your environment that setting in its own `env`.
- **Only the servers Copilot uses in the session,** read from where Copilot has each:
  your `mcp-config.json`, a trusted project file, or an installed plugin. A server that
  signs in through Copilot, one given with `--additional-mcp-config`,
  your organisation's, and the built-in GitHub server are left alone, with the reason.
  The extension never reads Copilot's stored sign-ins.
- **Plugin servers require Copilot CLI 1.0.121 or later.** Files uses the name Copilot
  reports and reads the declaration from the enabled plugin's directory. A plugin
  can override a personal server of the same name. The tool filter and the save
  dialog apply to both sources. Disabling the plugin during approval cancels the call.
  `MCP_FILES_CONFIG` replaces all host sources. The reader skips its own plugin,
  ambiguous owners, private settings, unsupported variables, relative working
  directories and paths outside the plugin. The [Copilot discovery rules](../../events/copilot/README.md#servers-from-installed-plugins)
  list the supported declaration formats and variable limits.
- **A server's `tools` list holds.** Only the tools it names are listed or called, as in
  Copilot. With `*`, a tool that the server lists only to clients that take files can be
  called here too.
- **Copilot's approval of the server's own tools doesn't apply.** `--allow-tool`,
  `--deny-tool` and an answer to Copilot's prompt for the server's tool don't reach a call
  this extension makes. Copilot's prompt for `call_file_tool`, and the extension's own
  question, take their place.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- **In VS Code,** Copilot's chat runs Copilot's runtime and loads the extension installed
  above, from `~/.copilot`, while `chat.canvases.enabled` is on (the default). It asks once
  per chat whether the extension may load ("skip tool permission prompts, register hooks");
  **Allow Once** is enough. The question shows in the chat as a form, a part at a time.
  VS Code selects "Do not call it" on the first part only; on later parts you pick an answer
  before **Submit**. It needs a GitHub Copilot sign-in: VS Code has no offline mode.
- **Checked in Copilot CLI 1.0.105's terminal** on macOS, at 100 by 30, 80 by 24 and 80 by 18, with
  a scripted model, and with Copilot's own model choosing the tools, and **in VS Code 1.147.0's
  Copilot chat** on macOS with Copilot's own model. **Not checked:** other Copilot surfaces,
  Linux by hand (CI runs the tests there), and Windows.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Bundle Files in another plugin

From the AgentPolyfill checkout, run the setup command with your plugin’s path:

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host copilot files
```

The [manifest](bundle-manifest.json) installs the copy in `lib/files` and adds
two extensions, `<plugin>-files` and `<plugin>-files-inventory`. Copilot CLI
needs experimental mode to launch them and can ask permission for each.
The service offers three tools with the serving plugin’s Files prefix. It
uses only the participating plugins’ enabled server declarations. Copilot’s
ordinary tool permissions and the transfer dialog apply.

The newest copy serves the group. When versions match, the first plugin name in alphabetical order leads.
Set `"combine": false` in the copy’s `bundle.json` to serve only your plugin.
The default is to start without a setup question. Set `"ask": true` to ask
before enabling Files for this plugin. An enabled full installation takes
over. Each declaring plugin keeps its own downloads and log in Copilot’s home.
The [installed README](bundle/README.md) explains the per-plugin switch and
`MCP_FILES_OFF`.

Copilot uses `files-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

## Development

```bash
for d in tasks/core files/core files/copilot; do npm ci --prefix polyfills/$d; done
cd polyfills/files/copilot
npm run typecheck
npm run build       # standalone extension and portable Files modules
npm test
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/extension.ts --bundle extensions/mcp-files/extension.mjs
node ../../../tools/bundle-notices.mjs . --plugin bundle --entry src/bundled.ts --entry src/choice.ts --bundle bundle.mjs
```

The shared client is [`../core`](../core). The server reader is the Events extension's
[`copilot-config.ts`](../../events/copilot/src/copilot-config.ts).

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

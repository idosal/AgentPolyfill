# mcp-files for Antigravity (experimental)


Some MCP tools make a file: an export, a report, an edited document. With this
plugin, the file is saved on your computer and Antigravity is told where. The plugin
doesn't put its contents in the conversation. Antigravity asks you before each call.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. Antigravity CLI 1.5.25 doesn't support the extension itself.

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
A relative path starts in the session’s single workspace. Use an absolute path when several workspaces are open.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

`<gemini-dir>` is Antigravity’s per-user `.gemini` directory.

You need the Antigravity CLI (`agy`) and Git to install a plugin, and Node 20 or newer
on Antigravity's `PATH` for the plugin's server and hook.

```bash
agy plugin install https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/antigravity/plugin
```

Rerun it to update. Replace `main` with a commit to pin a version, or pass the path of
`polyfills/files/antigravity/plugin` in a clone.

That copies the plugin to `<gemini-dir>/config/plugins/mcp-files/`, which the App and the
CLI both read. Start a new conversation after installing. `agy plugin uninstall
mcp-files` removes it. Saved files, the log and the plugin's settings stay in
`<gemini-dir>/agentpolyfill/mcp-files/`.

## Use

Add an MCP server that offers the extension, on protocol revision 2026-07-28, to
`<gemini-dir>/config/mcp_config.json` (or with `agy mcp add -t http <name> <url>`). Then ask
for a file from it:

> Export the October orders from shop as a file.

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists your servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. |
| `call_file_tool` | Calls the tool once, after you approve it, saves the files it returns, and answers with the result and the paths. |

Antigravity's MCP client answers every form request with "cancel", so the plugin can't
ask you itself. Its hook puts the question in Antigravity's own approval card instead
(`force_ask`, which ignores remembered permissions), and the plugin's server calls the
tool only with the one-use ticket that hook issued for exactly that call.

- **The card's first two lines** say which tool is called on which server, and every
  argument. The CLI's card shows only those two lines; the App's shows the rest too:
  the limits, the folder, and that Antigravity's own approval of the server's tools
  doesn't apply. A call whose arguments are longer than 400 characters, as shown, or
  hold a secret from your configuration, is refused rather than shown in part.
- **Through ACP** (an editor driving `agy acp`), the editor's permission request names
  the tool and shows its arguments as the editor renders them, not the plugin's question.
- **The card is Antigravity's, and the plugin can't see your answer.** The hook issues the
  call's one-use ticket as the card opens, so something that can read the pending call's
  arguments and reach the plugin's server could use the ticket before you answer.
  [`SECURITY.md`](SECURITY.md) has the details.
- **In a new ACP session, give it a few seconds.** Antigravity connects the plugin's server
  after the session opens, so a first message sent at once can reach the model before the
  plugin's tools do. A message typed after the session opens doesn't.
- **Both ways of calling are covered:** the tool by its own name and through Antigravity's
  `call_mcp_tool`. To see the second, the hook runs for every `call_mcp_tool` call, and
  answers `allow` at once for any other server's.
- The ticket ends with the call, after an hour, and at the conversation's next model call
  or the end of its turn. A changed configuration or setting between the card and the
  call refuses the call.

To try it without a server of your own, run the test server from the clone and add it:

```bash
node AgentPolyfill/polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

```bash
agy mcp add -t http shop http://127.0.0.1:8931/mcp
```

## Settings

`MCP_FILES_OFF=1`, `MCP_FILES_DIR`, `MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS`,
`MCP_FILES_SERVERS`, `MCP_FILES_SKIP`, `MCP_FILES_CONFIG` and
`MCP_FILES_CONNECT_TIMEOUT_MS` do what they do [in Codex](../codex/README.md#settings).
Set them in the environment Antigravity starts with, or as strings in
`<gemini-dir>/agentpolyfill/mcp-files/settings.json` (the App, started from the Dock, has
no shell environment):

```json
{ "MCP_FILES_SERVERS": "shop" }
```

Before the question about a call that sends a file, the server is given at most 20
seconds to connect, also when `MCP_FILES_CONNECT_TIMEOUT_MS` is higher.

A settings file that can't be read turns the plugin off. `MCP_FILES_OFF=1` is also how
to turn it off once Antigravity takes files itself: Antigravity doesn't tell a plugin what
it declares to a server.

## Plugin servers

Plugin server discovery supports Antigravity CLI 1.5.25. The adapter reads the enabled installations from `agy plugin list --json`. The CLI must be on the adapter’s PATH or in the user’s local bin directory. The personal configuration directory contains `plugins/<plugin-name>/` and stores explicit enable and disable choices in `config.json` under `plugins.<plugin-name>.enabled`.

Each installation declares servers in its root `mcp_config.json`. Antigravity names the `feed` server from the `release-kit` plugin `release-kit_feed`. Use that name in server filters. [Antigravity plugin format](https://antigravity.google/docs/build-plugins/#mcp-servers)

A personal entry reserves its name, including when disabled. A personal copy with the same endpoint and headers or local launch configuration takes precedence. Workspace and external plugin directories, the adapter’s own plugin, ambiguous names and unreadable inventories are excluded. Server keys support letters, digits, underscores and hyphens and must start with a letter or digit. The qualified name can contain up to 64 characters.

Plugin declarations that require host credentials, OAuth, `${PLUGIN_DATA}` or unresolved variables are skipped. Local working directories are relative to the installation. Arguments, working directories and environment values can use `${PLUGIN_ROOT}` as a path. Local path references must exist and resolve inside the plugin, including through symbolic links.

The same tool allowlist, denylist and one-use approval apply to plugin servers. The adapter reads current inventory before presenting a call and before redeeming its ticket. Set `MCP_FILES_PLUGINS=off` for personal servers only. `MCP_FILES_CONFIG` restricts discovery to the specified file. Both name filters accept qualified plugin names.

## Servers and limits

- **A server runs twice.** The plugin opens a connection of its own to each server it
  lists, because Antigravity's doesn't declare the extension. A local server is started
  a second time, with the plugin's environment and the server's own `env`.
- Disabled servers and servers that need Antigravity sign-in are excluded. The adapter enforces each server's `enabledTools` and `disabledTools`.
- **Antigravity IDE** documents no plugin hooks, so a call there is refused.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- Host version checked for plugin discovery and server naming: Antigravity CLI 1.5.25 on macOS.

See [security](SECURITY.md) for the approval boundary and [conformance](docs/conformance.md) for protocol limits.

## Bundle Files in another plugin

From an AgentPolyfill checkout, run the setup command with the path to your Antigravity plugin.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host antigravity files
```

The [bundle manifest](bundle-manifest.json) installs five files in `lib/files`, registers the `fi` server in `mcp_config.json` and adds the `<owner>-files` group to `hooks.json`. Reserve both names. Each eager tool name, including its `mcp_<owner>_fi_` prefix, must fit in 64 characters. Run `agy plugin validate --strict .` in the finished plugin.

The copy starts without asking by default. Set `{"ask": true}` in `lib/files/bundle.json` to ask first. The interactive CLI can show an approval card. The App offers a command to save the choice. The transfer itself always requires its own approval. The bundled card and the App notice have yet to be confirmed in a signed-in turn.

Eligible plugins share the newest permitted copy, with equal versions ordered by plugin name. Set `{"combine": false}` to serve this plugin alone. Tools show the declared server name, or `<owner>/<name>` when names repeat. Server filters use Antigravity's qualified names. Personal declarations can reserve names or endpoints. An enabled full `mcp-files` takes over. [Settings, storage and per-plugin controls](bundle/README.md)

A bundled copy needs a readable personal `mcp_config.json` and a confirmed installation. If either check fails, the copy offers no tools and gives the reason on stderr, in its settings command and through its session-start hook. Run `agy mcp list` to check the personal file or `agy plugin list --json` to check the installation. The Files tool listing names individual server declarations the copy could not verify.

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

# mcp-files for Muse Code (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this plugin,
the file is saved on your computer and Muse is told where. The plugin doesn't put its
contents in the conversation. You approve each call by typing a short phrase.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. Muse Code 1.4.25 doesn't support the extension itself.

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
Relative paths start in the workspace where Muse started the Files helper.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Requires Muse Code 1.4.25 or newer and Node 22.18 or newer on Muse's `PATH`. The plugin
is available in AgentPolyfill’s Muse catalog and install kit.

```sh
muse plugins marketplace add agent-polyfill "$PWD/muse-marketplace.json"
muse plugins install mcp-files@agent-polyfill
muse plugins approve mcp-files
```

`approve` enables the hooks that show the question and record your typed phrase.
Start a new trusted session afterwards.

With no selection file, the plugin checks eligible user connections and servers shipped by enabled native Muse plugins. A named selection limits discovery to those names. An empty
selection disables discovery. If Muse omits the plugin data directory, the plugin
uses no connections.

```sh
node tools/muse-grok/select-muse-sources.mjs files shop    # only shop
node tools/muse-grok/select-muse-sources.mjs files --clear # none
node tools/muse-grok/select-muse-sources.mjs files --auto  # remove the selection file
```

The install kit supports `node tools/muse-grok/install-muse.mjs files --approve`.

To remove it, run `muse plugins remove mcp-files --delete-data`, which also deletes saved
files kept in the plugin's folder.

## Use

Ask for a file from an eligible connection that offers the extension, on protocol revision
2026-07-28:

> Export the October orders from shop as a file.

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists eligible connections that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. |
| `call_file_tool` | Asks for approval, sends any local files, and reports where it saved each download. |

Muse's MCP client can't put a question to you for a plugin, so the first `call_file_tool`
calls nothing. It returns the question, with the server, the tool, every argument, the
limits and the folder. An upload uses `send SERVER TOOL CODE`. A download uses a phrase such as `save shop export_orders 4821936`. The plugin's
display hook shows the full question and phrase in Muse. Only the hook receives the phrase. If the confirmation does not appear, ask again. Type the phrase as
your next message. The model then makes the same call again, and the tool runs once.

Type the phrase as a whole message. Leading and trailing whitespace and repeated
whitespace between words are ignored. An explicit decline clears the pending question.
After you approve, a different message delivered to the hook takes your yes back.
Asking again shows the current question through the display hook.

A yes covers one call in this session, with the displayed arguments, server entry and
download settings. The 15 minutes start when the question is issued. The final check
includes the instant exactly 15 minutes later. Each new question gets seven random
digits. The plugin keeps a record of issued numbers across all sessions in this data
folder. Muse's own approval for `call_file_tool` also applies.

To try it without a server of your own, run the test server from the clone and add it to
Muse:

```sh
node polyfills/files/codex/test/fixture-files-server.mjs --http 8931
muse mcp add shop --user --url http://127.0.0.1:8931/mcp
```

## Settings

Muse passes a limited environment to plugins. Put Files settings in `settings.json`
under `muse/plugins/data/mcp-files/` in the Muse data home. Use string values.

```json
{ "MCP_FILES_MAX_MB": "50", "MCP_FILES_ORIGINS": "https://files.example.com" }
```

`MCP_FILES_OFF`, `MCP_FILES_DIR`, `MCP_FILES_MAX_MB`, `MCP_FILES_ORIGINS`, `MCP_FILES_SKIP`
and `MCP_FILES_CONNECT_TIMEOUT_MS` do what they do [in Codex](../codex/README.md#settings).
A `settings.json` that can't be read turns the plugin off. Saved files go to `downloads/`
in the plugin's folder unless `MCP_FILES_DIR` says otherwise.

The plugin reads the settings and selected server table on each call and again before
using a yes. A change to the server entry, skip list, origins, size limit, destination or
connection timeout requires fresh consent. Changes observed in the selected-server table
also retire this session's question. A server that sees either off switch clears
outstanding questions across all sessions. On startup, the server keeps unanswered
questions and approvals typed while no registered plugin server was alive. This lets
the next `muse exec --session-id` run use a phrase typed between runs in the same
session. An approval typed while a plugin server was alive expires at the next
server startup in the same plugin data folder.
While off, a delivered prompt withdraws that session's question, including a previously
typed yes. If a prompt hook cannot write to the database, the session needs a new phrase.

## Servers and limits

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

- **A server runs twice.** The plugin opens a connection of its own to each eligible
  server that offers MCP Files, because Muse's doesn't declare it. A local server is
  started a second time. User entries keep their configured `env`. Plugin servers
  receive the publisher's package and data paths and the current Muse session ID
  when available.
- **Plugin servers.** Files 0.1.1 supports native plugin declarations in Muse Code 1.4.25.
  The publisher name is `plugin:<plugin-id>:<server-id>`. Its installed definition must
  have a current `trusted_enabled` decision. Put the full name in the JSON array
  in `muse-servers.json` to select it explicitly. Files checks again before dispatch.
  Disabling the publisher after typing the phrase prevents the call.
- A configured alias takes precedence for the same URL or command and arguments.
  Conflicting declarations under one name are skipped. Plugin HTTP requires HTTPS
  or loopback HTTP with no inline credentials, query or fragment. Stdio supports a bare executable on `PATH` or
  one package file that Muse resolves inside its cache. Imported manifests,
  unresolved variables, other path arguments, names over 64 characters and the
  Files plugin itself are skipped. [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)
- **Project and user settings.** The plugin skips connections that a
  project replaces or disables, Muse-managed sign-ins, and entries requiring environment
  substitution. Unreadable project settings or an enterprise policy disable discovery.
  The plugin never reads Muse's stored sign-ins.
- **Muse's approval of the server's own tools doesn't apply.** A call this plugin makes
  goes through its own phrase instead.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- The packaged-process tests exercise the current server and hooks over Muse's stdio
  interfaces. Interactive use of this revision, hosted models and Windows are unverified.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Development

```bash
for d in tasks/core files/core files/muse; do npm ci --prefix polyfills/$d; done
cd polyfills/files/muse
npm run typecheck
npm run build       # plugin/dist (committed)
npm test
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/server.ts --entry src/prompt-hook.ts --entry src/question-hook.ts --bundle dist/server.mjs
```

The shared client is [`../core`](../core). The connection reader is the Events plugin's
[`muse-config.ts`](../../events/muse/src/muse-config.ts).

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

## Bundle Files in another plugin

Use the [bundle manifest](bundle-manifest.json) to copy its seven files into
`lib/files` in your native Muse plugin. Apply its two array appends to
`.muse-plugin/plugin.json`, substituting the installed folder for `{folder}`.
Reserve `files-copy`, `files-copy-prompt` and `files-copy-question`. Muse qualifies
these capabilities with the plugin ID. Each capability adds a separate approval.
Updating the version argument requires Muse to approve all three again.

Files starts automatically. To ask once in the terminal, put `{"ask":true}` in
`bundle.json` beside the launcher. An unattended session leaves an asking copy off.
Use `{"combine":false}` for a copy that serves only its own plugin. Otherwise the
newest permitted copy serves the group, with ties going to the first plugin ID in
name order. The three Files tools keep their local names. They show a server by its
declared name, or as `<plugin>/<server>` when two plugins declare the same name.
Each transfer needs the typed phrase for its declaring plugin, including in a combined group.

The [installed guide](bundle/README.md) gives the controls and data paths.

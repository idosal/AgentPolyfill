# mcp-files for Codex (experimental)

Some MCP tools make a file: an export, a report, an edited document. Without this
plugin, the file comes back as text Codex has to read, or not at all. With it, the
file is saved on your computer, Codex is told where, and its contents stay out of
the conversation. You approve each call in Codex's own form.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

This plugin implements the File Uploads and Downloads
extension (`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. Codex doesn't support the extension itself yet. Details are in
[Spec and conformance](#spec-and-conformance).

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
Codex starts the helper in the plugin folder and supplies no session directory, so use absolute paths.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops. An inspection error can reveal local path existence, kind or a size bound before a question appears. A separately approved file-free call can return earlier file contents or a credential that has left the session’s bounded redaction history.

## Install

Add the [AgentPolyfill](../../../README.md) marketplace and install the plugin.

```bash
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-files@agent-polyfill
```

You need:

- **Codex 0.172 or newer.** Checked in Codex 0.172.0.
- **Node 20.3 or newer** on the PATH Codex runs with.
- **An MCP server that offers the extension** on protocol revision 2026-07-28, in
  your `config.toml` or in an enabled plugin. See [Which servers it works with](#which-servers-it-works-with).

To remove it, run `codex plugin remove mcp-files@agent-polyfill`. Saved files and the
plugin's log stay in `~/.codex/mcp-files/`.

## Try it

The plugin's own test server returns a small CSV. From a clone of this repository:

```bash
node polyfills/files/codex/test/fixture-files-server.mjs --http 8931
```

In another terminal, add it to Codex:

```bash
codex mcp add shop --url http://127.0.0.1:8931/mcp
```

Start a new Codex session and ask:

> Export the orders from shop as a file.

Approve the Files question, and Codex answers with the path of `orders.csv`. Afterwards,
`codex mcp remove shop` takes the server out again.

## How it works

### From install to the first file

| Step | What you see | If it is missing or declined |
|---|---|---|
| Install | `Added marketplace agent-polyfill`, then `Added plugin mcp-files`. | Nothing is installed. |
| Node | Nothing. | Codex reports that the `mcp-files` MCP server failed to start. Nothing else changes. |
| A server that offers the extension | Ask Codex which of your servers can return files. `list_file_servers` names them with their tools, and names every other server with the reason it was left alone. | It says none offers the extension. Your servers work in Codex as before. |
| Codex wants a file | Codex shows the Files question in its form. `Call export_orders on the MCP server "shop", and save the files it returns?`, with every argument, the limits, the folder, and "Approve this file call" or "Do not call it". | "Do not call it", closing the form, or Codex declining for you (`codex exec`, the approval policy `never`): the tool isn't called. |
| The tool returns a file | Codex gets the tool's result, and the path, size and type of each file that was saved. | Codex is told which file wasn't saved, and why. The tool isn't called again. |

### The tools

| Tool | What it does |
|---|---|
| `list_file_servers` | Lists your servers that offer the extension, with their tools, and the others with why each was left alone. |
| `describe_file_tool` | Shows one tool's description and input schema. Some servers list a tool only to clients that take files, so Codex can't see it otherwise. |
| `call_file_tool` | Asks for approval, sends any local files, and reports where it saved each download. |

A small skill comes with them. It tells Codex to use `call_file_tool` when you want a
file, and not to call the server's own tool as well, which would run it twice.

### What happens to a file

```
 Codex ──stdio──▶ mcp-files (the plugin's MCP server, one per session)
                     │  its own connection, protocol 2026-07-28, declaring that it takes downloads
                     ├──────────────▶ your MCP server: tools/call → a result, and where its files are
                     └──GET, https──▶ that address ──▶ a new folder in ~/.codex/mcp-files/downloads
```

The server's result names each file, its size, usually a SHA-256 digest, and an
address to get it from. The plugin checks that description against the extension's
rules, fetches the file, and compares it with the size and the digest. Only a file
that matches gets its name. Any other is deleted. Nothing opens or runs a saved
file, and the plugin never deletes one, also when you cancel the call after it was saved.

### Which servers it works with

| How the server is in `config.toml` | Works |
|---|---|
| A local server (`command`) | Yes. The plugin starts its own copy, so the server runs twice. With no `cwd`, the copy starts in the plugin's folder and not in your project. |
| A local server with `env_vars` | Where Codex passes each variable to plugins, which it does for a fixed few. Otherwise it is left alone, because without the variable it could run as another account. Put the value in the server's `env` instead. |
| An HTTP server (`url`) with no sign-in | Yes. |
| An HTTP server with `http_headers`, `env_http_headers`, `bearer_token_env_var` | Yes, where Codex passes the variable to plugins. It passes only a fixed few, so a token in your shell's environment usually isn't visible to the plugin. |
| An HTTP server with `http_headers_helper` | Yes. The helper is run as Codex runs it, before each connection. |
| A server you signed in to through Codex (`codex mcp login`, an `oauth` table, `auth = "chatgpt"`) | No. Codex keeps that sign-in to itself, and the plugin never reads it. A server that also answers without a sign-in is used without it, and the question says so. |
| `enabled = false` | Left alone. |
| A server that can't be reached | Tried again the next time Codex asks for it. |
| A server that offers another revision of the draft | Left alone, and named as such in `list_file_servers`. |
| Where your organisation manages Codex's MCP servers (`requirements.toml`, a managed profile) | The plugin connects to none, because it can't apply that policy. |
| Where a system-wide `/etc/codex/config.toml` says anything about MCP servers | The plugin connects to none because that file may restrict a server or its tools. |

### Servers shipped by plugins

Plugin discovery requires Codex 0.172.0 or later with the CLI on the
helper's PATH. The inventory format was checked in Codex 0.172.0.
At startup the helper runs `codex plugin marketplace list --json` and lists
the plugins in each local marketplace by name. For each plugin that Codex
reports as installed and enabled, it reads the cached `.codex-plugin/plugin.json`.
Its relative `mcpServers` path selects the JSON
file. The default is `.mcp.json`. Inline declarations are skipped. The helper
matches the server key and transport against `codex mcp get <key> --json`.
Personal entries and verified local stdio publishers are available while the
helper checks the account marketplace and HTTP sign-in status in the background.
HTTP publishers must also match the transport in `codex mcp list --json`.
Newly confirmed publishers join the running session. A pending transfer keeps
its original connection and approval question. A personal entry reserves its name, even when disabled.
A personal copy with the same command, arguments, working directory and
environment keeps its configured name and permissions. A personal HTTP entry
reserves its URL even under a different name or when disabled.

A plugin declares Streamable HTTP with `url` in its MCP file. It can set
`http_headers`, `env_http_headers` and `bearer_token_env_var`. The URL,
headers and variable names must match the effective transport. The helper
uses credential variables only when Codex passes them to it. A plugin server
that names `CODEX_HOME` or an `MCP_FILES_` setting as an HTTP credential is skipped.
Personal server entries can use those variables. The helper skips HTTP
header commands and servers that require a sign-in held by Codex.

For stdio, set `cwd` to `"."` or a directory inside the plugin. An omitted `cwd` means
the session directory, which the helper cannot recover. The helper skips
remote environments, host sign-ins, ambiguous names, manifest and launch paths
outside the installed copy, and declarations containing `${...}`.
It also skips a server that is another polyfill's bundled copy.
Codex leaves `${PLUGIN_ROOT}` literal. Every `env_vars` name must be available
to the helper and distinct from names in the server's `env` table. Entries
that Codex cannot verify within the five-second discovery window are skipped.
If Codex refuses a marketplace, the helper can use plugins verified in another
marketplace. It leaves out HTTP names also declared in a refused marketplace
and names that could belong to an unconfirmed account publisher. A cached
plugin supplies no tools until its marketplace confirms the installation.
The helper applies the effective `enabled_tools` and `disabled_tools` lists.
File tool approval and server filters apply to both sources. `MCP_FILES_CONFIG`
replaces both sources. Project-only and command-line settings are outside
the helper's configuration scope.
[Codex plugin format](https://developers.openai.com/plugins/build/plugins)

On Windows it doesn't see a policy set in the registry or by device management either.

## Settings

Set these in the environment Codex starts with.

| Setting | What it does |
|---|---|
| `MCP_FILES_OFF=1` | The plugin does nothing: no tools, no connections. |
| `MCP_FILES_DIR=<dir>` | Save files here instead of `~/.codex/mcp-files/downloads`. Each call still gets a folder of its own. Choose a folder only you can write to. |
| `MCP_FILES_MAX_MB=<n>` | The most one result's files may take together (256). |
| `MCP_FILES_ORIGINS=<origins>` | Limit transfers to these origins, separated by commas (`https://files.example.com`), and from under each MCP server's own address. An origin on this list may also be on a private network, or plain `http` on your own computer, which a server you run yourself may need. |
| `MCP_FILES_SERVERS=a,b` | Only these servers. |
| `MCP_FILES_SKIP=a,b` | Never these servers. |
| `MCP_FILES_CONFIG=<file>` | Use this TOML or JSON file as the only server source. |
| `MCP_FILES_CONNECT_TIMEOUT_MS` | How long to wait for a server to answer at the start (10 s). |

### When Codex takes files itself

The plugin stands down when Codex advertises both uploads and downloads. It checks what
Codex declares to every MCP server it starts, the plugin's own included: at
`initialize`, on `server/discover`, or on a request. A host advertising just one direction can still use the plugin for the other.

How a Codex that supports the extension will declare it isn't known. If it does so
only to servers that advertise the extension, the plugin won't see it. Until that's
known, `MCP_FILES_OFF=1` turns the plugin off.

## Limits

- **Codex's approval for the server's tool is replaced by the plugin's question.**
  The plugin calls the tool itself, on its own connection, so Codex's approval of
  that tool (its approval mode, an "always allow" you gave it, a reviewer) doesn't
  decide it, and Codex's hooks on it never see the call. The plugin asks you every
  time instead. Codex 0.172 lets the plugin handle approval for `call_file_tool`. Its other tools keep Codex’s own approval.
  - *Would close it:* the extension in Codex itself; or a way for a plugin to declare
    an extension on Codex's own connection, and see the raw result (change 4 in
    [What hosts would need to change](../../../docs/host-changes.md)).
- **No servers you signed in to through Codex.** A local server runs twice.
  - *Would close it:* the same change.
- **A server can still put a file's contents in its answer.** For download-only calls, server result text can contain file contents. Calls that send a local file return the plugin’s own receipt.
- **The plugin asks before the server supplies download targets.** A server says which file, how large
  and from where only once the tool has run. The question shows the limits that
  will apply.
- **No file from a task.** A long-running tool that answers through the MCP Tasks
  extension isn't supported here: the plugin waits five minutes for a result.
- **One file at a time, from the start.** A transfer that breaks off isn't resumed,
  and its address can't be renewed. Getting that file means running the tool again.
  10 files, 256 MB and 10 minutes are the most for one result, and a file that fails
  its check counts.
- **No forward proxy.** Files are fetched directly, whatever proxy your system uses.
- **Saved files aren't scanned, or marked as downloaded from the internet.** The
  draft doesn't ask for a mark
  ([experimental-ext-file-uploads#10](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/issues/10)
  proposes one).
- **Arguments that hold a secret from your config aren't sent,** and neither are
  arguments longer than 6000 characters as the question shows them. So only a very
  small document fits in an argument as base64. Give the tool a link to it, if it
  takes one.
- **Not checked:** full access (`--dangerously-bypass-approvals-and-sandbox`), the
  Codex desktop app, Linux and Windows. Checked in the terminal UI and `codex exec`
  on macOS.

## Security

A file, its name and its type are data a server sent. The plugin treats them as
untrusted, the way Codex treats a tool result. In short:

- Nothing is called without your "Approve this file call" in Codex's form. The
  form has a required choice, which Codex never answers in your place.
- A file comes over `https` from a public address, or from under the server's own,
  wherever that is. Any other address on your computer or a private network is refused,
  after the name is resolved. Redirects aren't followed.
- Your credential for a server goes only to that server's own origin, and only when
  the server asks for it.
- A file is saved under a plain name, in a new folder only you can read, without
  permission to run, and never over another file.
- The addresses files come from may be secrets. They are kept out of what reaches Codex
  and out of the log.

[`SECURITY.md`](SECURITY.md) has the details, including what it doesn't protect
against.

## Spec and conformance

- **Spec:** the File Uploads and Downloads extension, Experimental, at commit
  `8a859b8`. The upload and download client rules are in
  [`../core/docs/client-rules.md`](../core/docs/client-rules.md).
- **Conformance:** [`docs/conformance.md`](docs/conformance.md) has one row per
  rule, with the test that checks it.
- **Interop:** [PDF Tools](https://github.com/Open-Document-Alliance/PDF-Tools) at
  commit `c412286`, a server whose side of the extension someone else wrote, with an
  installed copy of the plugin. The suite checks tool listing, the upload schema, PDF downloads and server refusals. `npm run interop` runs it on
  your computer with its own in-memory file store. Its hosted service, which keeps files
  in S3, isn't covered.
- **Upstream suite:** it has no scenarios for this extension.

## Development

The tests need Node 22.18 or newer (they run TypeScript directly); the plugin itself
runs on Node 20.3.

```bash
for d in tasks/core tasks/codex files/core files/codex; do npm ci --prefix polyfills/$d; done
cd polyfills/files/codex
npm run typecheck
npm test
npm run build       # plugin/dist/helper.js (committed)
node ../../../tools/bundle-notices.mjs . --plugin plugin   # plugin/THIRD_PARTY_LICENSES.txt
```

The shared client is [`../core`](../core). This folder adds what is Codex's: the MCP
server Codex starts, and the servers in its configuration, which it reads with the
Tasks plugin's reader. The formal model of a call is in [`../model`](../model).

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

## Bundle Files in another plugin

From your plugin checkout, run the setup command with the path to an AgentPolyfill checkout.

```sh
node /path/to/AgentPolyfill/examples/plugin-with-polyfill/add-polyfill.cjs --from /path/to/AgentPolyfill --plugin . --host codex files
```

The command copies the five files in the manifest to `lib/files/` and registers
`<plugin>-files` in the plugin's MCP declaration. Reserve the plugin names
`mcp` and `mcp-files`. Give each local server a working directory inside the
plugin, usually `"cwd": "."`. Forward any server credential variables to the
Files launcher as well. Personal server names and HTTP URLs take precedence.

The newest participating copy serves the three Files tools. Equal versions use
plugin name order. Put `{"combine":false}` in `lib/files/bundle.json` for a
separate copy, or `{"ask":true}` to ask once before first use. Each transfer
still requires its own approval. The installed helper accepts `--choice on`,
`off` and `reset`. How the interactive Codex interfaces display these settings
commands has not been confirmed in a live session.

[Bundle manifest](bundle-manifest.json) · [Installed copy guide](bundle/README.md)

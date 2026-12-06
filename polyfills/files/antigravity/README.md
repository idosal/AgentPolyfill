# mcp-files for Antigravity (experimental)

Some MCP tools make a file: an export, a report, an edited document. With this
plugin, the file is saved on your computer and Antigravity is told where. The plugin
doesn't put its contents in the conversation. Antigravity asks you before each call.

> [!WARNING]
> **The extension this implements is a draft.** MCP calls its stage
> [Experimental](https://modelcontextprotocol.io/extensions/overview#extension-lifecycle):
> it can change at any time, without notice. When it does, this plugin and the
> servers that work with it may stop working together until both follow.

It implements the **download** side of the File Uploads and Downloads extension
(`io.modelcontextprotocol/files`), as written in
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
at commit `8a859b8` of `modelcontextprotocol/experimental-ext-file-uploads`. It
doesn't send files. Antigravity CLI 1.5.25 doesn't support the extension itself.

## Install

You need the Antigravity CLI (`agy`) and Git to install a plugin, and Node 20 or newer
on Antigravity's `PATH` for the plugin's server and hook. The plugin is installed by name,
not with AgentPolyfill's other Antigravity plugins, because the draft can change:

```bash
agy plugin install https://github.com/idosal/AgentPolyfill/tree/main/polyfills/files/antigravity/plugin
```

Rerun it to update. Replace `main` with a commit to pin a version, or pass the path of
`polyfills/files/antigravity/plugin` in a clone.

That copies the plugin to `~/.gemini/config/plugins/mcp-files/`, which the App and the
CLI both read. Start a new conversation after installing. `agy plugin uninstall
mcp-files` removes it. Saved files, the log and the plugin's settings stay in
`~/.gemini/agentpolyfill/mcp-files/`.

## Use

Add an MCP server that offers the extension, on protocol revision 2026-07-28, to
`~/.gemini/config/mcp_config.json` (or with `agy mcp add -t http <name> <url>`). Then ask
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
`~/.gemini/agentpolyfill/mcp-files/settings.json` (the App, started from the Dock, has
no shell environment):

```json
{ "MCP_FILES_SERVERS": "shop" }
```

A settings file that can't be read turns the plugin off. `MCP_FILES_OFF=1` is also how
to turn it off once Antigravity takes files itself: Antigravity doesn't tell a plugin what
it declares to a server.

## Servers and limits

- **A server runs twice.** The plugin opens a connection of its own to each server it
  lists, because Antigravity's doesn't declare the extension. A local server is started
  a second time, with the plugin's environment and the server's own `env`.
- **Only your personal `mcp_config.json`.** A server that is `disabled`, or signs in
  through Antigravity (`authProviderType`, `oauth`), is left alone, and so are servers
  other plugins bring. A server's `enabledTools` and `disabledTools` hold here as they do
  in Antigravity. Values are used as written: Antigravity documents no `${VAR}`
  expansion. The plugin never reads Antigravity's sign-ins.
- **Antigravity IDE** documents no plugin hooks, so a call there is refused.
- The limits on files, arguments and what a server can put in its answer are
  [the same as in Codex](../codex/README.md#limits).
- **Checked in Antigravity CLI 1.5.25** on macOS through ACP, with Antigravity's own
  model choosing the tools. **Not checked:** the CLI's terminal interface and the App,
  Linux by hand (CI runs the tests there), and Windows.

[`SECURITY.md`](SECURITY.md) says what it does and doesn't protect against.
[`docs/conformance.md`](docs/conformance.md) has the checks.

## Development

```bash
for d in tasks/core files/core files/antigravity; do npm ci --prefix polyfills/$d; done
cd polyfills/files/antigravity
npm run typecheck
npm run build       # plugin/dist/server.mjs (committed)
npm test
node ../../../tools/bundle-notices.mjs . --plugin plugin --entry src/main.ts --bundle dist/server.mjs
```

The shared client is [`../core`](../core). The approval gate is the one AgentPolyfill's
other Antigravity plugins use, in
[`server-cards/antigravity/src/gate.ts`](../../server-cards/antigravity/src/gate.ts).

## Licence

Apache-2.0. The bundle includes third-party code under its own licences:
[`plugin/THIRD_PARTY_LICENSES.txt`](plugin/THIRD_PARTY_LICENSES.txt).

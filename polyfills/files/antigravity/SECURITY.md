# Security

`<gemini-dir>` is Antigravity’s per-user `.gemini` directory.

This covers mcp-files for Antigravity. The client that calls the tool, checks an address and
saves a file is the one the Codex plugin uses. How it treats a file, its address, your
credential and the arguments of a call is described in
[that plugin's security notes](../codex/SECURITY.md), and holds here. What is Antigravity's:

- **It runs as Antigravity runs it:** its MCP server, started over stdio, and its hooks, each a
  short process that reads the call and answers. It reads installed plugin metadata with `agy plugin list --json` and starts eligible local MCP servers when connecting.
- **Calling the tool is your decision, made in Antigravity's approval card.** The plugin's
  `PreToolUse` hook answers `force_ask`, which ignores remembered permissions, with a question
  whose first two lines name the tool, the qualified server name, and every argument,
  with characters you couldn't see written out. A call it couldn't show whole is refused. The
  hook runs for the tool by its own name and through `call_mcp_tool`. For any other server's call
  it answers `allow` and nothing else, so it changes no other approval.
- **Only the call you saw runs.** The hook issues a ticket, private to you, for that call, that
  server's configuration (its `enabledTools` and `disabledTools` included) and the plugin's
  settings. The server calls the tool only with it, once (a ticket is claimed by one process,
  whatever else holds it), within an hour, and before the conversation's next model call. A call
  without one, with another call's, or after anything the ticket covers changed, is refused, and
  nothing is sent.
- **What the ticket can't do:** Antigravity doesn't tell an MCP server which conversation calls
  it, so the server can't check that a ticket comes back from the conversation it was issued in.
  The ticket is in the call's arguments, so something that can read those and reach the plugin's
  server, such as a model in another conversation reading Antigravity's files, could use it for
  the same call while the card is still open.
- **What it can't stop:** a model you let run terminal commands as you. Tickets are kept in the
  plugin's folder, which such a command can write, as it can reach the server itself. Keep
  Antigravity asking before it runs a terminal command in conversations that use this plugin.
- **Through ACP**, the approval is the editor's permission request, which shows the tool and its
  arguments as the editor renders them, not the rest of the plugin's question.
- Personal declarations and enabled plugin declarations use the same tool filters and consent checks. Inventory discovery runs no plugin command. Disabling or removing a plugin before ticket redemption prevents the call. The adapter never reads Antigravity’s sign-ins.
- **A local server gets the plugin's environment** (the one Antigravity starts the plugin with)
  and the server's own `env`.
- **Antigravity's own approval of the server's tools doesn't apply** to a call this plugin makes:
  the card takes its place.
- **Secrets in your configuration** (headers, variables, and credentials in a server's address)
  of 8 characters or more are taken out of what the model gets, the question and the log, and a
  call whose arguments hold one is refused.
  The hook runs in a separate process, so its card can show a credential remembered only by the MCP server, which refuses the call before contacting the upstream tool.

**What is stored:** in `<gemini-dir>/agentpolyfill/mcp-files/` (or `AGENTPOLYFILL_STATE_DIR`), private
to you: saved files in `downloads/` (or `MCP_FILES_DIR`) until you delete them, unused tickets
until they end, your `settings.json` if you wrote one, and a log: which servers offer the
extension, which tool was called, and how many files it returned.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability** form on
GitHub, not in a public issue. Name `mcp-files` for Antigravity.

## Bundled Files

The bundled server and hooks use the host's installed plugin inventory. They take upstreams only from eligible owners. The personal MCP configuration reserves names and transports. An MCP_FILES_CONFIG override supplies no servers to a copy. A local upstream receives a standard child environment and its portable plugin declaration, including its own PLUGIN_ROOT. For the App and CLI the copy derives PLUGIN_DATA from the surface recorded by the hook and the declaring plugin's name.

The eager transfer tool requires Antigravity's force-ask card for the exact tool, arguments, declaring owner, transport, tool filters, download destination, limits and origins. Redemption claims the ticket once, under `mcp-files/bundles/gates/<serving-plugin>/`. Stop and PreInvocation revoke tickets there for that conversation. The elected server checks the current owners and configuration again before sending the transfer. Wrapped calls receive no bundled ticket. The conversation and same-user limitations described above apply to the copy.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

# Security

This covers mcp-files for OpenCode. The client that calls the tool, checks an address and
saves a file is the one the Codex plugin uses. How it treats a file, its address, your
credential and the arguments of a call is described in
[that plugin's security notes](../codex/SECURITY.md), and holds here. What is OpenCode's:

- **It runs in OpenCode's own server,** as every OpenCode plugin does (in OpenCode's Bun
  runtime), and starts no process but the local MCP servers in your configuration.
- **OpenCode's rules for the server's tool hold.** After your yes, a call is put to them, as
  they are then, as OpenCode puts the model's own call of that tool. A `deny` refuses it,
  and an `ask` asks in OpenCode's prompt.
- **Calling the tool is your decision, made in the plugin's question.** It shows the
  server's name from your configuration, the tool and every argument, with characters you
  couldn't see written out. It goes only to the terminal or Desktop window showing the
  session the call came from. That frontend takes it once, with a proof that only it can
  answer with. In the terminal it comes in parts that fit the window, and "Do not call it"
  is selected first. Closing it, switching session, or leaving it unanswered is a no. Like
  OpenCode's own prompts, it can be answered by whatever can answer those: OpenCode's frontends,
  and a program that holds the password of OpenCode's server.
- **A no covers the plugin's call only.** OpenCode keeps its own connection to the server.
  The model can call the same tool there, also with the contents of a file it has read, under
  OpenCode's rules for that tool. OpenCode's default lets it run without a question. Set `ask`
  or `deny` for the server's tool in OpenCode's permission rules to change that.
- **It reaches the servers OpenCode reaches in the project:** those in OpenCode's merged
  configuration that OpenCode reports as connected. The configuration and the list of
  OpenCode's tools are read again before and after the question, so a server you turn off
  or change isn't used. It never reads OpenCode's stored sign-ins.
- **A local server gets what OpenCode gives it:** OpenCode's environment, and the server's
  own `environment`, in the project folder or the server's `cwd`.
- **It calls only tools OpenCode has** in the project. Another plugin that watches
  OpenCode's calls of the server's tool doesn't see this one's.
- **Secrets in your configuration** (headers, variables, and credentials in a server's
  address) of 8 characters or more are taken out of what the model gets, the question and
  the log.

**What is stored:** saved files, in `opencode/mcp-files/downloads/` in the XDG data folder
or in `MCP_FILES_DIR`, until you delete them, and a log beside them: which servers offer the
extension, which tool was called, and how many files it returned.

## Bundled copy

The copy opens only transports introduced by participating plugins. It checks
OpenCode's effective transport and tool id again after the transfer question
and after OpenCode applies the original tool's permission. Each declaring
owner has its own question channel, answer and download state. The terminal
uses the same session-bound ticket and one-time proof as the full plugin.
A session without an answering terminal cannot approve a transfer.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability** form on
GitHub, not in a public issue. Name `mcp-files` for OpenCode.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

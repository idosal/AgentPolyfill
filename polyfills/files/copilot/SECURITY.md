# Security

This covers mcp-files for GitHub Copilot CLI. The client that calls the tool, checks an
address and saves a file is the one the Codex plugin uses. How it treats a file, its address,
your credential and the arguments of a call is described in
[that plugin's security notes](../codex/SECURITY.md), and holds here. What is Copilot's:

- **It runs as a Copilot extension,** a process Copilot starts with its own Node, joined to one
  session. It answers only that session, and starts no process but the local MCP servers in your
  configuration.
- **It asks for elevated permissions once,** as Copilot requires of an extension that skips
  Copilot's prompt for some of its tools or registers a hook. Only the two tools that read skip
  the prompt. `call_file_tool` goes through Copilot's own permission check, which follows your
  Copilot settings (`--allow-all-tools` approves it unasked). The extension's own question is
  asked every time, whatever those settings say: that is the decision that holds.
- **Calling the tool is your decision, made in Copilot's form.** It shows the server's name from
  your configuration, the tool and every argument, with characters you couldn't see written out.
  It comes in parts that fit the terminal, and only the last part offers to call. "Do not call
  it" is selected first. Closing it, or typing any other answer, is a no.
- **It reaches the servers Copilot uses in the session,** as Copilot lists them, read from where
  Copilot has each. Sources include personal config, trusted projects and enabled plugins.
  A plugin server requires a matching owner, version and declaration under its installation root. The list
  and the files are read again before and after the question, so a server you turn off or change
  isn't used. A server that signs in through Copilot is left alone. It never reads Copilot's
  stored sign-ins, its `config.json`, or the keychain.
- **A local server gets what Copilot gives the extension:** Copilot's environment without the
  variables Copilot treats as sensitive, and the server's own `env`. In Copilot 1.0.105 that is
  what Copilot gives its own servers; GitHub's documentation describes a smaller set.
- **A server's entry is used as Copilot loaded it.** An entry that changed on disk since Copilot
  last loaded its servers isn't used until Copilot loads it again, so a project file edited
  mid-session doesn't start a command Copilot hasn't.
- **It calls only the tools a server's `tools` list names,** or all of them with `*`, as Copilot
  does. Copilot's own approval of the server's tools (`--allow-tool`, `--deny-tool`, its prompt)
  doesn't reach a call this extension makes.
- **Secrets in your configuration** (headers, variables, what `${VAR}` expanded to, and
  credentials in a server's address) of 8 characters or more are taken out of what the model gets,
  the question and the log.

**What is stored:** saved files, in `mcp-files/downloads/` in Copilot's home or in `MCP_FILES_DIR`,
until you delete them, and a log beside them: which servers offer the extension, which tool was
called, and how many files it returned.

## Bundled copy

In experimental mode each plugin carrying Files has an inventory extension
and a service extension. They request ordinary extension permissions. The
elected service reads the enabled declarations of participating owners from
the session. It ignores personal and project server files and `MCP_FILES_CONFIG`.
Copilot’s server tool filters and the Files server and origin limits still apply.

The person approves each transfer in Copilot’s paged form. After the answer,
the copy checks the declaring installation, the server configuration and
the owner’s current Files permission again. The declaring plugin’s directory
under `bundled-files/` holds the log and downloads, including when a different
plugin serves the call. The copy uses that directory even if `MCP_FILES_DIR`
is set. See the [installed README](bundle/README.md) for controls and state paths.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability** form on
GitHub, not in a public issue. Name `mcp-files` for Copilot CLI.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

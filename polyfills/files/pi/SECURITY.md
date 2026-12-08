# Security

This covers mcp-files for Pi. The client that calls the tool, checks an address and saves a
file is the one the Codex plugin uses. How it treats a file, its address, your credential and
the arguments of a call is described in
[that plugin's security notes](../codex/SECURITY.md), and holds here. What is Pi's:

- **It runs in Pi's own process,** as every Pi extension does, and starts no process but the
  local MCP servers in your configuration.
- **Calling the tool is your decision, made in Pi's dialog.** It shows the server's name from
  your configuration, the tool and every argument, and "Do not call it" is selected first.
  Closing it is a no. In a terminal where it doesn't fit, it comes in parts, so a long argument
  can't push the start of the question out of the window.
- **It reaches the servers Pi reaches:** those in Pi's `mcp.json`, in a project's once you trust
  the project, and those other extensions register. The configuration is read again before and
  after the question, so a server you turn off isn't used any more. One whose address or command
  changed after Pi read it isn't used until Pi reads it again (`/reload`). It never reads Pi's
  stored sign-ins, and runs no `!command` value.
- **A local server gets what Pi gives it:** everything in Pi's environment, and the server's own
  `env`.
- **It calls only tools Pi would let the model call** in that session. Another extension that
  checks Pi's MCP tool calls doesn't see this one's. Where two of a server's tools could be the
  one Pi means, neither is called.
- **Secrets in your configuration** (headers, variables, and credentials in a server's address)
  of 8 characters or more are taken out of what the model gets, the question and the log.

**What is stored:** saved files, in `mcp-files/downloads/` in Pi's agent folder or in
`MCP_FILES_DIR`, until you delete them, and a log beside them: which servers offer the extension,
which tool was called, and how many files it returned.

## Bundled copy

A copy uses the declarations of the packages that enabled it. Pi’s personal and
trusted project configuration can shadow a registration. The copy makes its own
connections and checks Pi’s tool visibility before asking and again before calling.
Turning the copy off for a package withdraws its tools or removes its servers from
the shared tools, closes its connections and cancels its open transfer questions.

Downloads and logs stay in the declaring package’s directory under
`<agentDir>/mcp-files-pi/bundled/`, including when another copy serves it.
The standalone extension’s `MCP_FILES_DIR` setting applies to that extension.
The copy uses the same transfer limits, origin policy and Pi confirmation dialog.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability** form on
GitHub, not in a public issue. Name `mcp-files` for Pi.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

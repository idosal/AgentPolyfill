# Security

This covers mcp-files for Hermes Agent. The client that calls the tool, checks an address and
saves a file is the one the Codex plugin uses. How it treats a file, its address, your credential
and the arguments of a call is described in [that plugin's security notes](../codex/SECURITY.md),
and holds here. What is Hermes's:

- **It runs as a Hermes plugin:** Python in Hermes's process, which registers the `/mcp-files`
  command, and a Node helper it starts. The helper starts no process but the local MCP servers
  from the profile or its enabled portable packages that it may use: every one, or only those named in its settings,
  less those in `skip`.
- The command and model tool both require your approval. A model tool uses only the clarify callback bound to the current tool invocation.
- **Calling the tool is your decision, made in Hermes's chooser.** It shows the server's name
  from your configuration, the tool and every argument, with characters you couldn't see written
  out, in parts that fit the terminal, and only the last part offers to call. "Do not call it" is
  selected first. Acceptance requires the offered yes on the final page. A typed yes on an
  earlier page cancels. The entire question expires after nine minutes. An untimed chooser
  can keep the command thread waiting after expiry. Its late answer cannot authorize a call.
  The question, the call and its transfers together end after 29 minutes.
- **Session isolation.** Helpers and upstream connections belong to a routing key and
  durable session ID. A command under a new ID retires the previous helper. Calls with
  different configurations on the same helper each run on the client built for their own
  snapshot. A replaced client finishes its running calls before closing.
- **Configuration checks.** The plugin intersects every `servers` list present in the
  profile's plugin settings and in the settings Hermes returns, including its legacy
  `config` fallback. An empty list grants none. When both lists are absent, all eligible
  profile and portable plugin servers qualify. A name in either `skip` list excludes the server.
  It compares the resulting table, raw server entries and Files settings before the question
  and again after the answer. Differences at either read prevent dispatch. A change restored
  between reads is invisible. The helper receives the validated server table. A filtered
  server, Hermes-managed sign-in or unresolved secret reference is left alone.
- **Local launch validation.** Hermes's pre-spawn filter must accept a local entry.
  Validation failure or an unavailable validator excludes it. Numeric `enabled` and
  `disabled` flags follow Hermes's boolean semantics.
- **A local server gets the MCP SDK's default environment** (`PATH`, `HOME`, `USER` and a few
  others) and its own `env`, as Hermes starts one.
- **Tool approvals and spending.** Servers with `tool_costs`, `spend_limit` or `cost_unit`
  stay on Hermes's own connection for cost approval and accounting. For an eligible
  server, the plugin asks its own chooser question on every call.
- **Secrets in your configuration** (headers, variables, and credentials in a server's address)
  of 8 characters or more are taken out of the command's answer, the question and the log.

The gateway keeps up to 1,200 download-target strings in process memory for redaction
across idle helper restarts. Their serialized JSON array, including ASCII escapes and
separators, is limited to 1 MiB. The oldest targets are discarded first and lose
redaction coverage in later calls. Retained targets travel on the private helper pipe.
A reset, unload or 24 hours of session inactivity ends retention. The idle sweep runs
every 30 seconds. The next command also checks expiration before reusing the session.
The pipe has a 4 MiB frame limit in each direction, excluding the newline. An oversized
frame from the helper stops the process and fails pending requests. Command arguments
must contain only finite JSON numbers.

**What is stored:** saved files, in `mcp-files/downloads/` in `HERMES_HOME` or in the folder
named in `dir`, until you delete them, and a log beside them: which servers offer the extension,
which tool was called, and how many files it returned. Hermes may keep the command you typed,
with its arguments, in its history.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability** form on
GitHub, not in a public issue. Name `mcp-files` for Hermes.

## Bundled copies

A copy serves the owning plugin's registered MCP declarations. A combined
command uses only the tables of participating owners and respects their server
grants, exclusions and Hermes tool and cost policies. The server's owner
supplies the download settings and state directory. The Node helper and its
remembered download addresses are scoped to the command group and session.

Each call uses the same paged Hermes chooser as the full plugin. The copy
checks group membership, consent, server declarations and grants when the
request starts, before opening the chooser and after the answer. Losing the
group retires its helpers and outstanding approvals. The global Files switch,
an enabled full plugin, or a saved refusal withdraws the affected service.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

# Security

This covers mcp-files for Codex. "The plugin" below means a helper process
(`plugin/dist/helper.js`) that Codex starts as an MCP server for each session.
It holds the Files client, in [`../core`](../core).

## The model

A tool on one of your MCP servers returns a result that says where to fetch a file.
So a server chooses an address, and the plugin makes a request to it from your
computer and writes what comes back to your disk. The plugin keeps each part of that
narrow:

- **Calling the tool is your decision, made in Codex's own form.** The plugin calls
  the server's tool itself, on a connection of its own, so the approval Codex would
  give that tool doesn't apply. The plugin asks you instead, every time, with the
  server's name from your config, the tool and every argument. The choice is
  required. In Codex 0.172's source (`codex-mcp/src/elicitation.rs`), Codex accepts
  a form by itself only when it has no fields and approvals are automatic.
- **The request says nothing of yours,** except your credential for that server, to
  that server's own origin, when the server asks for it.
- **The file is data.** It is saved, and nothing opens it, runs it or reads it into
  the conversation. What Codex does with it goes through Codex's own approval policy
  and sandbox.

## What the plugin does

**Before a call:**

- **A tool Codex wouldn't offer** (`enabled = false`, `enabled_tools`,
  `disabled_tools` in your `config.toml`), or one the server doesn't list, isn't
  called.
- **The question shows exactly what is sent.** Each character you couldn't see is
  written as `\u{…}`, and nothing is cut. Arguments longer than 6000 characters as
  shown aren't sent.
- **Arguments that hold a secret from your config aren't sent:** a header, a token
  variable, a headers helper's output, or a local server's environment, of 8
  characters or more, as text or as a number. These are what the question would show
  as `[redacted]`. A value that is part of the path files are saved in isn't treated
  as a secret.
- **The initial call and any upload retry are each sent once.** A redirect isn't followed, and
  the HTTP client can't send it again by itself.
- **What was true before the question is checked again after it:** that the tool may be
  used, and that the connection is still there.
- **Where nobody can be asked,** nothing is called.

**The request for a file:**

- **The description is checked first.** One with anything the draft doesn't define,
  or with a header a server may not set (a credential, `Host`, a forwarding header on
  a request to the server itself), is refused.
- **Only `https`,** except for a file under the address of a server on your own
  computer, or an origin you put in `MCP_FILES_ORIGINS`. Where plain `http` is allowed for
  being on your own computer, the connection is made only to a loopback address, wherever
  the name leads.
- **Only public addresses.** The check is on the address the connection uses, after
  the name is resolved: your own computer, private and link-local networks (cloud
  metadata addresses among them), and the other ranges the IANA registries mark as
  not globally reachable are refused, in IPv4, IPv6 and IPv4 inside IPv6. A file
  under the MCP server's own address is exempt, as the draft says.
- **No redirect is followed,** no cookie or client certificate is sent, and an
  authentication challenge isn't answered.
- **Your credential** is the `Authorization` header your config gives for that
  server. No other header of it is sent. A redirect of the MCP address is followed only
  while the connection is opened, and only within its own origin, so the credential
  doesn't leave it that way either.
- **`MCP_FILES_ORIGINS`** limits every other address to a list of yours.

**What comes back:**

- **Size and digest are checked on the whole file,** after any compression is undone,
  in a temporary file. The transfer stops at the first byte too many, so a small
  compressed file can't unpack into a large one, and a long one can't unpack into nothing.
- **A file that fails, or is cut short or cancelled, is deleted.** One that was saved
  before you cancelled the call stays.
- **The name is reduced to a plain one:** the last part of a path, without control or
  hidden characters, characters that reverse text, a leading dot, or a name Windows
  reserves.
- **The folder is new for each call** and readable only by you (0700). The file isn't
  executable (0600), and never replaces another.
  On filesystems without hard links, the final name is visible during the exclusive copy and a process interruption can leave a partial file there.
- **There are limits:** 10 files, 256 MB and 10 minutes for one result, 30 seconds
  with nothing sent, and 4 MB for one MCP answer. A file that fails its check counts too.

**What reaches Codex:**

- **The tool's result, marked as the server's data.** Each block is rebuilt from the
  fields MCP defines, with control characters removed and hidden ones shown.
- **The path, size and type of each saved file,** and why another wasn't, in the
  plugin's own words. A file's name is in its path, and it is the server's: Codex is
  told so.
- **Not a file's address or its headers.** They can be bearer tokens. They stay in
  the result's metadata, which the plugin doesn't pass on. Where a server repeats one in
  the rest of its answer or in a file's name, it is taken out, also
  in a later answer while the value is remembered. Each session remembers up to 1,200 values,
  and each call retains its starting values and its own result's values through rendering.
  Addresses and query values have an
  8-character minimum (16 for a query value whose name does not indicate a credential).
  Header values of any length are redacted except those in `Accept`, `Content-Type`,
  `Date`, `If-Modified-Since`, `If-Unmodified-Since`, and `X-MS-Version`. When a result
  lists more than 100 files or more than 1,000 distinct values to redact, its content is withheld.
- **Not your secrets.** Those in your config of 8 characters or more are taken out of
  everything the plugin sends Codex.

**What it runs on your machine:** its own copy of each eligible local MCP server, with that server's `env` and `env_vars`, and a server's `http_headers_helper`,
as Codex runs them. A local server that takes a variable Codex doesn't pass to the plugin
isn't started.

Discovery reads personal configuration, enabled plugin manifests and the
effective transport and tool lists reported by Codex. A plugin server must have a unique
name. Stdio needs a working directory inside the installed copy. HTTP needs
a matching URL, static headers and credential variable names. Personal
entries reserve their names and HTTP URLs. Plugin HTTP header commands
and servers requiring Codex-held sign-ins are skipped. The
same approval and file checks apply. `MCP_FILES_CONFIG` replaces both
sources. Codex keeps its stored sign-ins private. Where your organisation manages
Codex's MCP servers, it connects to none.

## What is stored

- **Saved files,** in `$CODEX_HOME/mcp-files/downloads/` or `MCP_FILES_DIR`, until you
  delete them.
- **A log,** `$CODEX_HOME/mcp-files/mcp-files.log`, readable only by you: which servers
  offer the extension, which tool was called, and how many files it returned.

## What it does not protect against

- **A harmful file.** Its digest shows that it is the file the server described, not
  that it is safe. It may hold instructions aimed at a model that reads it, or
  something that harms an application that opens it. It isn't scanned, or marked as
  downloaded from the internet.
- **A server that learns from the request.** Fetching a file tells its address your IP
  address and that you took the result. A malicious server can make the plugin send a
  `GET`, with headers it chooses, to any public address, from your network. The draft
  says so too. `MCP_FILES_ORIGINS` narrows it.
- **A server that writes an address another way,** such as in base64. Only the address
  itself is recognised in its answer.
- **Another application on the server's own origin.** A server can have your
  credential for it sent to any path there.
- **A server you configured that runs something other than what it says.** You approve
  the call; what the tool does on the server is the server's.
- **A model that asks you to approve something misleading.** The question shows
  exactly what will be sent; reading it is up to you.

Not checked with `--dangerously-bypass-approvals-and-sandbox`. From Codex 0.172's
source, a form with a required field is declined there, or shown to you when Codex's
"full-access form input" is on.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a vulnerability**
form on GitHub, not in a public issue. Name `mcp-files` for Codex.

## Bundled copy

The copy verifies its installed owner with Codex before offering tools and
claims each participating plugin for the calling thread. Personal configuration
reserves server names and endpoints. The helper connects only to effective
transports declared by a claimed plugin and reads the tool permissions with
`codex mcp get`. Copy launchers are excluded from server discovery.

An optional startup question controls participation. Each call that could save
files still uses the Files transfer form and the file checks above. Each
plugin's log and downloads live under its own `bundled-files/<plugin>@<marketplace>/`
folder in the Codex home. A shared helper uses only credentials available to the
declaring launcher. An enabled full Files plugin takes precedence in new sessions.

## Uploads

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

# Security

This covers `mcp-server-cards` for GitHub Copilot CLI. The other forms have
their own: [Claude Code](../claude-code/SECURITY.md), [Codex](../codex/SECURITY.md),
[Pi](../pi/SECURITY.md).
For what is fetched and how a form is checked, the Codex form's SECURITY.md
applies: this form runs its MCP server, its fetch and its form code unchanged.
Its statements about Codex's own modes and approvals don't apply here; what
Copilot does is below.

This plugin reads documents that strangers publish on the web: catalogs and
Server Cards. It turns one of those cards into an entry in your Copilot MCP
configuration. What a catalog or card says is someone else's claim, read
before any connection. Copilot's own permissions and sign-in are the boundary,
and the plugin adds no policy of its own beyond asking you.

## What is trusted

- **You.** The servers you accept in the form.
- **Copilot:** its tool prompt, its form, its sign-in, and the `copilot`
  command: the one that started the plugin (`COPILOT_CLI_PATH`), else the
  first `copilot` in an absolute `PATH` entry, then `~/.local/bin`,
  `/opt/homebrew/bin` and `/usr/local/bin`. Only an absolute path to an
  executable file is run: the command runs in your session's folder, so an
  empty or relative `PATH` entry, which could find a `copilot` in the
  repository, is skipped.
- **Not the publishers.** A catalog can list anything, and a card can claim
  anything. The SEP says a card is advisory and never authoritative for
  security decisions.
- **Not Copilot's model.** It decides when to call the tools and what to pass.
  Nothing it passes is written without your accept, and a URL is never taken
  from it: only from a card a tool showed in this session.

## What the plugin does

- **What it fetches, and where it won't go,** are as in the Codex form: plain
  `GET`s with no cookies or credentials, bounded answers, no step from a public
  origin to a local or private address, redirects followed by the plugin and
  each hop held to the same rule.
- **Text that displays as something else** is refused as in the Codex form,
  including markup in a header's value, which the form shows as it is.
  Characters that show as nothing (tag characters, variation selectors, a
  soft hyphen, line separators) are taken out of everything shown, and a
  header value that would be written holding one is refused, from a card or
  given: what you're asked about is what is written. These are the shared
  checks in `card.ts` and `configure.ts`.
- **What it writes:** only Copilot's user MCP configuration,
  `$COPILOT_HOME/mcp-config.json` (`~/.copilot/mcp-config.json`), one server
  at a time, and only after your accept, through `copilot mcp add`, run with
  its arguments as a list (no shell), in your session's folder.
  - **Nothing a card says is read as an option.** Every option is written
    `--transport=…` and `--header=…`, so a header (whose name may legally
    start with `-`) is always that option's value. The name is a slug and the
    URL an http(s) address, checked again before the command runs. A card that
    sets one header twice is refused.
  - **Who decides:** you, in the form, which names the server, the URL, the
    headers, the file and the undo command, with a required choice whose first
    option is **Don't add it**.
  - **Where nobody can be asked,** Copilot declines the form. Checked in
    Copilot CLI 1.0.115, in `copilot -p` with `--allow-all-tools` and with
    `--yolo`: allowing tools doesn't answer a form.
  - **Copilot's modes and the form.** The form is the plugin's own question,
    not Copilot's tool prompt. In the interactive session, `--yolo`,
    `--allow-all-tools` and allow-all skip Copilot's tool prompt; whether
    Copilot still shows the form there, and what autopilot mode does with it,
    weren't checked. Only in `copilot -p` was it seen declined.
  - **Never over yours:** a name `copilot mcp get` knows, or can't rule out,
    is refused before you're asked and again before writing.
  - **How it learns which names you have.** It never reads
    `mcp-config.json` itself. It runs `copilot mcp get <name>` in your
    session's folder (`COPILOT_SESSION_CWD`), so it sees the workspace's
    servers as the session does. That output is only matched against
    Copilot's "not found" message and then dropped; any other answer counts
    as taken.
  - **When `copilot mcp add` fails,** up to 600 characters of its error
    output go back to Copilot's model with the failure, so you can see why,
    with the entry to add by hand. What 1.0.115 prints there was checked
    only for a name that exists (it names the server and how to remove it).
  - **Secrets:** never a value. A card's secret becomes a `${VAR}` reference,
    named for that card alone, which Copilot expands from its environment when
    it connects. You set the variable. Nothing a card or the model supplies
    may contain `$`, and a secret may not stand in a URL's host part.
- **Sign-in stays Copilot's.** `copilot mcp add` contacts no server; Copilot
  signs in when it connects (`/mcp auth`). The plugin never reads Copilot's
  stored credentials (the keychain, `~/.copilot/mcp-oauth-config/`, signed-in
  accounts in `config.json`).

## What is stored

Nothing on disk, unless you set `MCP_SERVER_CARDS_LOG`: then a log of the
plugin's steps goes to that file. It holds no header values, no environment,
and nothing `copilot mcp get` printed. The cards a session showed are kept in
memory, in the plugin's process, for that session.

## Bundled copy

The plain MCP server gets installed plugin identities from a headless Copilot
inventory request and passes them to the Copilot bundle kit. It exposes no
tools when the kit cannot identify its installation. Each participating copy
contributes only the origins in its own `bundle.json`. The read-only lookup
uses Fetch with manual redirects, omits credentials, and reads catalogs and
cards only on the selected origin. The add command is shell-quoted text.
This copy never executes it or accesses the person's MCP server configuration.

The kit checks the owner’s installed manifest, its local server declaration,
and the copy’s release marker. A saved off excludes that owner from combined
lookups. For `"ask": true`, the copy checks the parent Copilot terminal and
the client’s form capability before asking. Only selecting “Turn on” enables
access. An unavailable form leaves the answer pending and sends a notice once.
The installed `node choice.mjs on|off|reset` command uses the same owner lock
and choice file. Each lookup checks the current installations and choices again.

## Reporting a vulnerability

Report it privately, through this repository's **Security → Report a
vulnerability** form on GitHub, not in a public issue. Name `mcp-server-cards`
for Copilot.

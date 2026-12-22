# Conformance: the Server Cards client rules, for Copilot

The Copilot plugin implements the client side of MCP Server Cards, against the
revisions named in its [README](../README.md#spec-and-conformance):

- [SEP-2127](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2127-mcp-server-cards.md), Final.
- [ext-server-card](https://github.com/modelcontextprotocol/ext-server-card/tree/28db12c9b4),
  commit `28db12c9b4` (2026-11-19): `schema.ts` and `docs/discovery.md`.
- [AI Catalog](https://github.com/Agent-Card/ai-catalog/tree/19208af2f8), v0.9
  release candidate, commit `19208af2f8`, which SEP-2127 names for domain
  discovery.

## Client rules

The full [client rules table](../../claude-code/README.md#client-rules) gives
the source and tests for D-1 to D-9, V-1 to V-3, C-1 to C-3, S-1 to S-6 and
I-1 to I-4. Those shared rules carry over because the Copilot plugin bundles
the same card, discovery, cache, configuration, formatting and offer modules,
and runs the same 99 rule tests against its committed
[`plugin/dist/server.mjs`](../plugin/dist/server.mjs).
[`build.mjs`](../build.mjs) builds those tests against that bundle. This
keeps the shared table's limits too: S-3 is not met.

These are the rows where Copilot uses its own host behaviour or adds a
restriction, plus the live-comparison gap and the hand-over rules that don't
apply here. Rule IDs follow the [Claude Code](../../claude-code/README.md#client-rules),
[Codex](../../codex/README.md#client-rules) and
[Pi](../../pi/docs/conformance.md) tables. In the test column, C-1 to C-10 (the Copilot plan and its command) and E-1 to E-12 (the server as Copilot runs it) are in
[`adapter.test.ts`](../test/adapter.test.ts). Shared tests are named
separately.

`exception` means met within the limit stated in the row, with its reason.
`not met` names what is missing; `n/a` means the rule governs something this
form doesn't do.

| # | Rule | Status | How Copilot meets it, and limits | Tests |
|---|---|---|---|---|
| P-1 | Never replace a server the person has | met | A name `copilot mcp get` knows, or can't rule out (it fails, or answers in a way the plugin doesn't recognise), is refused before the person is asked, and checked again before writing. `copilot mcp add` itself refuses a name that exists (checked in 1.0.115), so a name written in between isn't overwritten either. A failed `copilot mcp add` claims nothing and gives the entry to add by hand. | E-5, E-7, E-11, E-12 |
| P-2 | A person approves every addition | met | Two questions, both Copilot's own: its tool prompt before `add_mcp_server` runs (unless the person allowed the tool), then an MCP elicitation form naming the server, host, URL, headers, the file written and the undo command, with a required choice and **Don't add it** first. Only **Add it** adds. Decline, close, a missing or different choice, a failed form, or no form support at all adds nothing. Copilot declines the form where nobody can be asked: `copilot -p`, with `--allow-all-tools` and with `--yolo` (checked in Copilot CLI 1.0.115). | E-3, E-4, E-9 |
| P-3 | Add only what was shown, as shown | met | A valid card shown by `discover_mcp_servers` in this session, at the URL the tool call gives, is the only thing added. The write is `copilot mcp add`, run with no shell, from the `copilot` that started the server (`COPILOT_CLI_PATH`), else one in an absolute `PATH` entry or the usual install places (P-6), in the session's folder (`COPILOT_SESSION_CWD`). | E-3, E-5 |
| P-4 | Nothing from a card is read as an option of `copilot mcp add` | met | Every option is written `--option=value`: a header name may legally start with `-`, and Copilot 1.0.115 refuses `--header -x: v` but takes `--header=-x: v` whole. The name (a slug) and the URL (http or https) are checked again just before the command runs. | C-7 |
| P-5 | One value per header | met | A card that sets one header twice, in any letter case, is refused, so the form, the command and the file can't disagree. | C-8 |
| P-6 | Run only a `copilot` that can be trusted | met | The `copilot` that started the plugin (`COPILOT_CLI_PATH`), else one in an absolute `PATH` entry, then the usual install places; only an absolute path to an executable file. The command runs in the session's folder, so an empty or relative `PATH` entry, which could find a `copilot` in the repository, is skipped. | C-10 |
| I-2 | Handle `isSecret` values securely | met | A secret is written as a `${VAR}` reference named for this card alone, also inside a value (`Token ${VAR}`) and in a URL path. A secret value the model offers is ignored; a `$` from a card is refused. The person is told which variable to set. Copilot expands the reference when it connects. | C-2, C-3, C-4, E-6 |
| I-3 | Choose a remote by its `supportedProtocolVersions` | met | Copilot's revisions are listed in [`src/host.ts`](../src/host.ts) (`COPILOT_PROTOCOL_VERSIONS`). A declared list with none of them is refused, naming them. Copilot 1.0.115 initialises at `2025-11-25`; negotiation of each older revision isn't tested. | C-6 |
| I-4 | Transport `streamable-http` or `sse` | met | Both: `--transport=http` and `--transport=sse`. | C-1, C-3 |
| S-1 | HTTPS for cards; plain HTTP only for local development | met | The shared URL checks, and every redirect hop checked again by the fetch adapter the Codex form uses ([`codex/src/fetch.ts`](../../codex/src/fetch.ts)): a public HTTPS request can't redirect to plain HTTP; loopback HTTP stays available for local development. | Shared S-1 and T-1 in [discover.test.ts](../../claude-code/mod/tests/discover.test.ts); F-1 to F-3 in the [Codex form's tests](../../codex/test/adapter.test.ts), same module |
| S-2 | Never treat a card as authoritative for security or access-control decisions | met | A card supplies a plan. The person still approves the addition, and Copilot owns the connection and any sign-in. `extensionsInfo` grants nothing. | E-3, E-4; shared S-4 in [format.test.ts](../../claude-code/mod/tests/format.test.ts) |
| S-3 | Check the card's claims against the live connection, preferring the runtime values | not met | The plugin doesn't compare the card's name, version and protocol revisions with the running server. It would need to send `server/discover` over Copilot's connection (an MCP server in a plugin can't), and Copilot connects a server added mid-session only after `/mcp reload`. | None |
| N-1 | No step from a public origin to a local or private address | exception | Shared discovery refuses private addresses named by public documents, and the fetch adapter applies the same check to redirects. A public name that resolves to a private address isn't caught, because Node's `fetch` resolves names itself. | Shared P-1, P-3, P-4 in [discover.test.ts](../../claude-code/mod/tests/discover.test.ts); C-4; F-1 in the Codex form. No DNS-resolution test |
| N-2 | Bounded answers | met | At most five redirects, and response bodies capped (an answer over the cap is not read: 413), by the same fetch adapter as the Codex and Pi forms. | F-4 and F-6 in the [Codex form's tests](../../codex/test/adapter.test.ts), same module |
| V-3 | No text that displays as something else | met | Shared validation refuses control and direction marks, misleading URL markup, userinfo and backslashes. What is shown passes the shared plain-text filter, which also takes out characters that show as nothing (tag characters, variation selectors, a soft hyphen, line separators). A header value that would be written holding such a character is refused, from the card or given. A fixed header value with markup is refused, since the form shows it as it is. | C-5, C-9, E-10; shared X-1 to X-6 in [card.test.ts](../../claude-code/mod/tests/card.test.ts) and [format.test.ts](../../claude-code/mod/tests/format.test.ts), A-24 to A-26 in [configure.test.ts](../../claude-code/mod/tests/configure.test.ts) |
| C-3 | Avoid unnecessary polling | met | Discovery runs on a tool call only. The cache is in memory, in the server's process, which Copilot starts per session. | Shared C-1 to C-3 in [discover.test.ts](../../claude-code/mod/tests/discover.test.ts) |
| H-1 to H-4 | Cards handed over by another plugin | n/a | The plugin has no `present_server_cards` tool: its tools are `discover_mcp_servers` and `add_mcp_server`. ARD's Copilot form adds what it finds itself. | E-1; shared O-1 to O-5 in [offer.test.ts](../../claude-code/mod/tests/offer.test.ts) cover the bundled offer reader only |

The Copilot plan and `copilot mcp add` are in [`src/copilot.ts`](../src/copilot.ts);
consent and the shown-card check are in the Codex form's
[`src/tools.ts`](../../codex/src/tools.ts), bundled here with Copilot's name
and words ([`src/host.ts`](../src/host.ts)).

Stand-down is manual: `MCP_SERVER_CARDS_DISABLED=1` registers no tools (E-8),
and `copilot plugin disable mcp-server-cards@agent-polyfill` stops the
plugin. Nothing detects native support. Copilot 1.0.115's SDK types declare an experimental catalogue API, `mcp.planInstall` among it, that accepts the Server Card media type, and it has a built-in catalogue skill; neither was run, and nothing seen in it discovers cards from a domain, which is what this
plugin does (what was checked, and what wasn't, is in the
[README](../README.md#copilots-own-catalogue)). So the plugin doesn't stand
down for it. Disable or uninstall it when Copilot reads a domain's catalog
itself.

## Proof

Run from `polyfills/server-cards/copilot`, with Node.js 20 or newer:

```bash
npm ci
npm test
```

`npm test` runs **140 tests**. They need loopback access for their local web
server.

- **99 shared rule tests:** `card`, `configure`, `discover`, `format` and
  `offer` from [`claude-code/mod/tests`](../../claude-code/mod/tests),
  against the committed bundle.
- **10 plan tests:** C-1 to C-10, the Copilot plan, its command line, and which `copilot` is run.
- **12 server tests:** E-1 to E-12, the bundled server over stdio as Copilot
  starts it, with a stand-in `copilot` that parses options as Copilot 1.0.115
  does, and a web on 127.0.0.1.
- **2 bundle tests:** the committed bundle is what the sources build, and the
  installed folder holds what the manifest names.
- **17 tests of copies** bundled in another plugin, in
  [`bundled.test.ts`](../test/bundled.test.ts).

Checked in Copilot CLI 1.0.115 and in VS Code 1.147.0's Copilot harness, on
macOS, installed from a clone of this repository as a marketplace.

- `copilot mcp add` in 1.0.115 writes `--header` values and `${VAR}`
  references as given, accepts SSE, refuses a name that exists, and contacts
  no server.
- In VS Code 1.147.0's Copilot harness, `discover_mcp_servers` runs with no
  prompt (it is read-only, and the harness's default permission mode runs
  read-only tools without asking), `add_mcp_server` stops at VS Code's tool
  prompt, and VS Code then shows the plugin's form, with the question's lines
  run together in one paragraph.

Not checked:

- S-3's live comparison, negotiation of each older protocol revision, or a
  public name that resolves to a private address.
- An install from GitHub (`copilot plugin marketplace add idosal/AgentPolyfill`)
  in VS Code. In Copilot CLI 1.0.124 its server connects and lists its tools.
- The form under `--yolo`, allow-all or autopilot in the interactive session.
- An upstream conformance pass: the MCP conformance suite has no Server Card
  scenarios.

# ard-discovery for GitHub Copilot CLI

Copilot finds MCP servers through Agentic Resource Discovery (ARD): in what a
domain lists, or by asking an ARD registry for a server that can do a task.
You choose the registry, and Copilot shows you a form before every search.

<a href="https://agentpolyfill.com/media/ard.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/ard.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/ard.gif" alt="Claude Code finds Buildkite’s MCP server by domain, then asks permission to search a local ARD registry.">
  </picture>
</a>

[Watch Claude Code look up Buildkite and search a registry (16 s)](https://agentpolyfill.com/media/ard.mp4)

Also available for [Claude Code](../claude-code/README.md),
[Codex](../codex/README.md) and [Pi](../pi/README.md).

> Find an MCP server that can check why my CI build failed.

This Copilot plugin adds the consumer side of
[Agentic Resource Discovery](https://github.com/ards-project/ard-spec) for MCP
servers:

- **By domain.** It reads a domain's `/.well-known/ard.json` and the
  `rel="ard"` links on its home page, beside the AI Catalog.
- **By task.** It asks an ARD registry, in plain words, for a server that can
  do something.

Each Server Card it finds is checked against the schema. A search result
counts as confirmed only when the publisher's own domain lists it. To add a
server, Copilot shows you a form, and only on your accept does the server go
into Copilot's MCP configuration.

**A search sends your query to a third party.** `ard_search` posts the words
of your request to an ARD registry: a service someone else runs. The plugin
ships with no registry, so you choose which one sees your words: name it in
the request, or set `ARD_DISCOVERY_REGISTRY`. With neither, a search is
refused and nothing is sent. Copilot shows you a form before every search,
naming the registry and the exact query.

ARD is a draft (v0.91) published by the ards-project on GitHub, not an MCP
specification. The revision this plugin follows is in
[Spec and conformance](#spec-and-conformance).

## Install

From a clone of this repository (checked in Copilot CLI 1.0.115):

```bash
git clone https://github.com/idosal/AgentPolyfill.git
copilot plugin marketplace add ./AgentPolyfill
copilot plugin install ard-discovery@agent-polyfill
```

Copilot loads a plugin from a local marketplace where it is, without copying
it, so keep the clone. From GitHub, `copilot plugin marketplace add idosal/AgentPolyfill` adds the
same marketplace (Copilot reads its `.github/plugin/marketplace.json`), and
Copilot keeps its own copy. Checked in Copilot CLI 1.0.105. Not checked in
1.0.115, in the interactive TUI, or in VS Code. Start a new Copilot session
afterwards. It works on
its own; installing [`mcp-server-cards`](../../server-cards/copilot/README.md)
beside it is optional (each has its own `add_mcp_server`, and Copilot keeps
them apart by server name).

You need GitHub Copilot CLI 1.0.115 or newer (checked in 1.0.115; no
experimental mode, since this is an MCP server in a plugin) and Node.js 20 or
newer on your `PATH`.

For one run without installing: `copilot --plugin-dir ./AgentPolyfill/polyfills/ard/copilot/plugin`.

### Uninstall

```bash
copilot plugin uninstall ard-discovery@agent-polyfill
```

What stays behind (seen with Copilot 1.0.115):

- **Servers you added** stay in `~/.copilot/mcp-config.json`. Remove each with
  `copilot mcp remove <name>`.
- **Copilot's own records:** `enabledPlugins` in `~/.copilot/settings.json`
  keeps `"ard-discovery@agent-polyfill": false`, and the marketplace stays
  until `copilot plugin marketplace remove agent-polyfill`.
- **The clone,** if you installed from one.

The plugin itself stores nothing: what it finds is kept in memory for the
session. A search you sent is with the registry you sent it to.

## Try it

Ask Copilot "What does buildkite.com list in its ard.json?", then "Add it".
Copilot asks before it runs each tool, then shows the form. Accept it, run
`/mcp reload`, and sign in when Copilot asks (`/mcp auth buildkite`).

To try search without sending anything to a third party, start the
[demo registry](../claude-code/README.md#demo-registry) from a clone,
`node polyfills/ard/claude-code/demo/registry.mjs` (it listens on
`http://127.0.0.1:9011`), and ask: "Search the registry at
http://127.0.0.1:9011 for an MCP server that can check why my CI build
failed."

## How it works

It is the Codex form's tools ([`../codex/src/ard.ts`](../codex/src/ard.ts)),
with Copilot's name and Copilot's `add_mcp_server`
([`mcp-server-cards` for Copilot](../../server-cards/copilot/README.md#step-by-step)).
The steps are the Codex form's [Step by step](../codex/README.md#step-by-step),
with these differences:

- Copilot asks before each of the plugin's tools runs ("Do you want to use
  this tool?"), as for any MCP tool, and then the plugin's form asks about the
  search or the add. The form for a search against the demo registry:

  ```
  ard-discovery needs information.
  127.0.0.1:9011: send this search to http://127.0.0.1:9011/search, and to up to three registries it refers to?
  Query: "check why my CI build failed"
  A registry is a service someone else runs, and it sees the query.
  Your answer:
  ❯ Don't send it
    Send the search
  ```

- Where nobody can be asked (`copilot -p`, with `--allow-all-tools` or
  `--yolo`), Copilot declines the form, so nothing is sent or written.
  Checked in Copilot CLI 1.0.115 with the Server Cards plugin's add form. Not
  checked with the search form, which is the same kind of request.
- An add goes through `copilot mcp add`, with `${VAR}` references for
  secrets, into `~/.copilot/mcp-config.json`, and connects after `/mcp reload`.

Copilot 1.0.115 also has a discovery of its own: a built-in
`discover-resources` skill whose `catalog_search` searches a catalogue Copilot
is given, by the skill's own text and the SDK's types. Neither was run. Nothing
seen in Copilot's runtime reads `ard.json` or speaks ARD's registry search
(its compiled core can't be searched as text), so this plugin doesn't stand down for
it ([what was checked](../../server-cards/copilot/README.md#copilots-own-catalogue)).

## Settings

| Variable | Default | What it does |
|---|---|---|
| `ARD_DISCOVERY_REGISTRY` | unset | The registry a search uses when the request names none: a base URL, or a domain whose catalog lists a registry. Unset, a search must name one. |
| `ARD_DISCOVERY_DISABLED` | unset | `1` turns the plugin off: no tools, nothing fetched or sent. |
| `COPILOT_HOME`, `COPILOT_CLI_PATH` | as Copilot sets them | As in [mcp-server-cards](../../server-cards/copilot/README.md#settings). |

### When Copilot supports ARD itself

Copilot doesn't read ARD yet. When it does, uninstall the plugin, disable it
(`copilot plugin disable ard-discovery@agent-polyfill`), or set
`ARD_DISCOVERY_DISABLED=1`.

## Bundle ARD in another plugin

From this checkout, add ARD to a Copilot plugin with a domain, a registry,
or both. Repeat the flags for additional entries.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host copilot ard --origin https://docs.example --registry https://registry.example/api
```

The [bundle manifest](bundle-manifest.json) installs a plain MCP server named
`<owner>-ard` and its files under `lib/ard`. It also adds a `sessionStart` hook
that runs `server.mjs --session-context`. Copilot shows the model plugin tool
names without their descriptions, so while the copy serves or can still ask,
the hook names the origins and registries that `ard_copy_discover` and
`ard_copy_search` cover. The copy needs Node 22.13 or newer
with SQLite. Copilot asks once per plugin before enabling the copy. An
unattended session or a client without form elicitation leaves an unanswered
copy off and receives a once-only notice. Run `node choice.mjs on` from the
installed copy to enable it, then restart Copilot.

The author can set `"combine": false` in `bundle.json` for separate service.
The startup question is fixed on. Every search also needs approval for its
exact words and endpoints. The copy shows results itself and leaves Copilot's
MCP server configuration alone. The forms use MCP elicitation. The startup
form in the interactive terminal and operation on Windows are unconfirmed.
See the [installed controls](bundle/README.md).

## Limits

- **The query leaves your machine** once you accept that search. That is what
  a search is.
- **Search results today.** The one public registry, Hugging Face Discover,
  returns MCP Registry `server.json` entries, not Server Cards, so nothing it
  returns can be added yet (the Claude Code form's
  [findings](../claude-code/README.md#interoperability-notes)).
- **Two questions per search or add:** Copilot's tool prompt, then the form.
- **Search was run only against this repository's demo registry.** No public
  ARD registry that takes an unauthenticated search was found (contract rule 3
  is met for domain discovery, not for search: see
  [conformance](docs/conformance.md#against-someone-elses-server-contract-rule-3)).
- **A public name that resolves to a private address isn't caught,** as in
  mcp-server-cards.
- **The limits of adding a server** are
  [mcp-server-cards'](../../server-cards/copilot/README.md#limits), VS Code
  included.

## Security

[SECURITY.md](SECURITY.md) says what the plugin sends, to whom, and what it
trusts. In short:

- Discovery by domain reads public documents from that domain.
- Search sends your query text to the registry, and to at most three
  registries it refers to, only after you accept that search in the form.
- It writes only Copilot's MCP configuration, for a server you accept.

## Spec and conformance

It implements, as the other forms do:

- **ARD v0.91** at commit
  [`f073b1ea9b`](https://github.com/ards-project/ard-spec): §5.1 (domain
  discovery: `ard.json` and `rel="ard"`), §5.3 (registry search) and Appendix
  B (error codes), for MCP Server Cards only. ARD is a draft ("Proposal"); it
  isn't an MCP specification, and it can still change.
- MCP Server Cards
  ([SEP-2127](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2127-mcp-server-cards.md),
  Final) and the [AI Catalog](https://github.com/Agent-Card/ai-catalog) v0.9,
  for the cards it finds.

Each rule, how Copilot meets it and where it is tested, is in
[`docs/conformance.md`](docs/conformance.md). All forms follow the same ARD
and Server Cards rules with the same code; here the shared tests (ARD's 12
registry tests and the Server Cards core's 90) run against the committed
bundle, and this form's own (A-1 to A-20) run the bundled server over stdio
as Copilot starts it: consent, what is sent, what a registry may say, hidden
characters, and the add flow. One rule isn't met, as in every form: S-3, the
live comparison of a card with the server.

Checked in Copilot CLI 1.0.115: domain discovery against buildkite.com, and
search against the demo registry on 127.0.0.1. Search has been run against no
registry but that one. The MCP conformance suite has no Server Card or ARD
scenarios.

## Development

From this folder (`polyfills/ard/copilot`):

```bash
npm ci
npm test
npm run typecheck
npm run build    # plugin/dist/server.mjs; a test fails when it is stale
```

CI: [`copilot-ard-test.yml`](../../../.github/workflows/copilot-ard-test.yml).

## Licence

Part of [AgentPolyfill](../../../README.md). Apache-2.0. See
[`LICENSE`](../../../LICENSE).

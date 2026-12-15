# mcp-skills for Codex

Codex can use the [skills](https://agentskills.io/) your MCP servers serve.
They show up in Codex's skill list, Codex loads one when a task calls for it,
and it reads the files the skill refers to as it needs them. You approve each
skill once.

<a href="https://agentpolyfill.com/media/skills.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../site/public/media/skills.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/skills.gif" alt="Codex lists skills from Hugging Face and asks permission to load one before recommending a model quantization.">
  </picture>
</a>

[Watch Codex use a Hugging Face skill (25 s)](https://agentpolyfill.com/media/skills.mp4)

Also available for Pi and OpenCode: [mcp-skills for Pi](../pi/README.md), [mcp-skills for OpenCode](../opencode/README.md). Claude Code needs no polyfill for this: it lists skills from MCP servers itself, in beta from 2.1.332 ([changelog](https://code.claude.com/docs/en/changelog)).

It implements the client side of the MCP Skills extension
([SEP-2640](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/2eb3a8e345aaee53461a3c5c5f6900659d3ecb27/seps/2640-skills-extension.md),
Final, at commit `2eb3a8e`), which Codex doesn't support itself yet
(openai/codex issue #48000). One of the extension's client rules, X8, isn't
met in Codex: see [Limits](#limits). Both forms share their client logic, in
[`../core`](../core/). Details are in
[Spec and conformance](#spec-and-conformance).

## Install

In a terminal:

```bash
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills && codex plugin add mcp-skills@agent-polyfill
```

That adds the [AgentPolyfill](../../../README.md) marketplace and installs the
plugin. If you've already added the marketplace,
`codex plugin add mcp-skills@agent-polyfill` alone does it. To remove the
plugin, run `codex plugin remove mcp-skills@agent-polyfill`, then delete
`~/.agents/skills/mcp-skills-served`, where it keeps the entries Codex lists
served skills by (see [Where it writes](#where-it-writes)).

You need:

- **Codex 0.172.** Checked in Codex 0.172.0. How Codex picks up skill
  folders was also checked in 0.170.0. No experimental feature has to be
  turned on: plugins, MCP servers, skills and the question the plugin asks
  (MCP elicitation) are all stable and on.
- **Node 20 or newer on your `PATH`.** Codex runs the plugin's MCP server with
  `node`.

## Try it

Add Hugging Face's public MCP server to `~/.codex/config.toml`. It serves 25
skills, and you don't need an account for this:

```toml
[mcp_servers.huggingface]
url = "https://huggingface.co/mcp"
```

`codex mcp add huggingface --url https://huggingface.co/mcp` writes the same
entry, then offers a Hugging Face sign-in, which the plugin doesn't use.

Start `codex` in any folder. The first time, the server's skills may not be
in Codex's `$` skill picker yet. Then ask Codex once:

> List the skills my MCP servers serve.

Codex answers with the plugin's `list_skills` tool. That starts the plugin's
MCP server if it isn't running yet, and it writes an entry for each served
skill where Codex reads skills. From your next turn, the skills are in the `$`
picker as `mcp-skills:huggingface:<name>`, each marked with its server, and in
later sessions they're there from the start. Ask with one of them:

> $mcp-skills:huggingface:huggingface-local-models Which GGUF quantization should I use to run a 7B model on a 16 GB Mac?

Codex loads the skill with the plugin's `load_skill` tool, and shows you the
plugin's question once: don't load it, show you its `SKILL.md` first, or load
it. Codex then reads the skill's reference files from the server and answers
from them.

Without the `$` name, Codex picks a served skill when the task fits its
description, as it does for any skill. With many skills installed, Codex may
list them by name only, and then naming the skill is the sure way.

Why ask? Codex starts a plugin's MCP server when a session opens, except
when its app-server daemon is already running and has run the plugin
recently: then Codex starts it only at the first call of one of its tools.
The plugin writes the entries when its server starts, so asking to list the
served skills is the sure way to have them written. The entries stay on disk,
and they're written again each time the plugin's server starts, so a skill a
server adds shows up from the turn after that. `list_skills` reaches every served skill at
any time, including one not in the `$` picker yet.

## How it works

### What to expect

- **Nothing to set up per server.** Eligible servers from your personal configuration and enabled
  plugins list their skills as
  `mcp-skills:<server>:<name>`, each marked with its server.
- **One question per skill.** The first time Codex loads a skill, you're
  asked, in Codex's own form. Your yes is kept for that skill as it is now:
  every file's address and digest, and where the server is. If the server
  changes the skill, you're asked again and told it changed.
- **"Show me its SKILL.md first"** shows you the skill's text, checked against
  its digest, before you decide. The model sees nothing of it until you choose
  "Load it".
- **No other questions from the plugin.** Reading a loaded skill's files and
  listing skills raise none. After your yes, what Codex does goes through your
  usual Codex approvals, as it would for a skill on your disk.
- **Turning a skill off** works as for any Codex skill, with
  `[[skills.config]]`, by its path or its name. The skill leaves Codex's list,
  and the plugin refuses to load it or read its files.
- **`codex exec` and the approval policy `never`.** Codex declines every
  question there, so a skill you haven't approved isn't loaded. Approve it once
  in an interactive session, and it then loads there as long as it's
  unchanged.

### From install to the first skill

| Step | What you see | If it is missing or declined |
|---|---|---|
| Install | `Added marketplace agent-polyfill`, then `Added plugin mcp-skills`. | Nothing is installed. |
| Node | Nothing. | Codex reports that the `mcp-skills` MCP server failed to start. Nothing else changes. Install Node 20+. |
| A server that serves skills | Its skills are in Codex's skill list from the turn after the plugin's server starts. If they aren't, ask once to list the served skills. In later sessions they're there from the first turn. | Ask Codex which skills your MCP servers serve. `list_skills` names each server it left alone, and why: turned off, needs a sign-in, a variable Codex doesn't pass to plugins, no Skills extension. |
| Codex wants a skill | Codex shows the plugin's question. | "Do not load it", or closing the form: the skill isn't loaded, and nothing of it reaches the model. You're asked again next time. |
| The skill's files | Nothing: they're read as needed, from the server, and verified. | |
| The server changes the skill | You're asked again, and told it changed. | The old version stays in a conversation that has it. The new one isn't loaded. |

### Which servers work

| Server configuration | Works |
|---|---|
| A local command (`command`, `args`, `env`, `cwd`) | Yes |
| A URL with no credentials (Hugging Face) | Yes |
| A URL with `http_headers` | Yes |
| A URL with `bearer_token_env_var` or `env_http_headers` | Only if the plugin's server has the variable, which it usually doesn't. Codex starts a plugin's MCP server with a small fixed environment (HOME, PATH, USER, ...). The server is left out, and you're told why. |
| A URL you signed in to with `codex mcp login` (OAuth) | With a separate sign-in on macOS when the server offers it. |
| `enabled = false`, or run in another environment | Left alone |
| A server shipped by an installed, enabled plugin | Local stdio or Streamable HTTP with a verifiable declaration. |
| A server from a project's `.codex/config.toml` | Not looked at |

### Servers shipped by plugins

Plugin discovery requires Codex 0.172.0 or later with the CLI on the
helper's PATH. The inventory format was checked in Codex 0.172.0.
The helper reads the configured marketplaces with `codex plugin marketplace
list --json` and asks Codex for installed and enabled plugins by marketplace
name. Local listings work before Codex has fetched the account catalog. For
a cached account plugin, the helper waits for Codex to confirm its installation
in the background before using its servers. It reads each enabled plugin's cached
`.codex-plugin/plugin.json`. Its relative `mcpServers` path selects the JSON
file. The default is `.mcp.json`. Inline declarations are skipped. The helper
matches the server key and transport against `codex mcp get <key> --json`.
For HTTP it also checks the transport and sign-in status in the background with
`codex mcp list --json`. A personal entry reserves its name, even when disabled.
A personal copy with the same command, arguments, working directory and
environment keeps its configured name and permissions. A personal HTTP entry
reserves its URL even under a different name or when disabled.

A plugin declares Streamable HTTP with `url` in its MCP file. It can set
`http_headers`, `env_http_headers` and `bearer_token_env_var`. The URL,
headers and variable names must match the effective transport. The helper
uses credential variables only when Codex passes them to it. A plugin server
that names `CODEX_HOME` or an `MCP_SKILLS_` setting as an HTTP credential is skipped.
Personal server entries can use those variables. The helper skips HTTP
header commands and servers restricted to host-managed authentication.

For stdio, set `cwd` to `"."` or a directory inside the plugin. An omitted `cwd` means
the session directory, which the helper cannot recover. The helper skips
remote environments, ambiguous names, manifest and launch paths
outside the installed copy, and declarations containing `${...}`.
It also skips a server that is another polyfill's bundled copy.
Codex leaves `${PLUGIN_ROOT}` literal. Every `env_vars` name must be available
to the helper and distinct from names in the server's `env` table. Entries
that Codex cannot verify within the five-second discovery window are skipped.
Codex refuses the plugin listing when it cannot load one configured
marketplace. The helper then lists the plugins of each plugin-cache folder by
name, within five more seconds, and leaves out the plugins of those Codex
cannot list. It also leaves out an HTTP server that a plugin cached under a
refused marketplace declares too. It finds no plugin servers when a listing
by name gives no answer or a refused marketplace inventory would require more than 64 named lookups.
The same skill checks, approval and server filters apply to both sources.
[Codex plugin format](https://developers.openai.com/plugins/build/plugins)

### Servers behind a sign-in

The plugin connects to each server separately from Codex. When a server requests
OAuth authorization and supplies its protected resource metadata, ask Codex to
sign in to that server. The `publisher_login` tool shows the server name, its
URL and the authorization server’s origin in a Codex form. Approving opens
your browser. After you finish there, the plugin reconnects. Dismissing the
form leaves the server signed out.

This requires macOS Keychain, Node 22.18 or later, and a publisher that supports
dynamic client registration and PKCE S256. Use a credential-free HTTPS URL, or
a loopback IP address for a local server. The optional `?login` flag is supported.
Other query strings can contain credentials that would be exposed in the form.
The grant belongs to this Codex
home, the plugin and the exact server URL. A bundled copy uses the plugin that
declared the server. Later sessions reuse the grant and refresh it when needed.
If the server refuses it, the plugin removes it and tells you. Ask Codex to sign
out to delete the grant and request revocation where the publisher supports it.
Starting a sign-in requires an interactive turn with approvals enabled. The usual approval still applies before a skill loads.

### How a skill gets to the model

```
your MCP server ◄── skills/list · skills/get · resources/read ── mcp-skills (the plugin's MCP server, mod/dist/helper.js)
                                                                   │  ▲
     writes ~/.agents/skills/mcp-skills-served/<server>-…/<…>/SKILL.md │  │ load_skill · read_skill_file · list_skill_directory · list_skills
                                                                   ▼  │ (and its question to you, as an MCP elicitation)
Codex ── lists those SKILL.md files with its other skills ──────── Codex
```

- **Finding servers.** When it starts, the plugin's MCP server
  reads `[mcp_servers.*]` in your Codex config and connects to each server
  once. It keeps the ones that declare the extension, and asks each for its
  list of skills. No file is fetched. For a server without Skills, the next
  request can check again after a minute. Repeated misses increase the wait
  to at most five minutes. No checks run while idle.
- **Listing.** For each skill, the plugin writes a short `SKILL.md` of its own,
  a stub, into `~/.agents/skills/mcp-skills-served` (see
  [Where it writes](#where-it-writes)). The stub holds the skill's name and the
  server's description, marked with the server, and a body that says how to
  load it. Codex lists the stubs with its other skills, from the next turn.
  None of the skill's content is written to disk, and nothing is fetched to
  write them.
- **Loading.** When Codex uses a skill, it calls `load_skill` with the server
  and the skill's URI. The plugin asks you, unless you approved this exact
  skill before. It fetches `SKILL.md` from that server and checks its size and
  SHA-256 digest against what the server published. It compares the
  frontmatter with the published one, field by field. Only then does it hand
  the text to Codex, marked with the server it came from.
- **Reading files.** A file the skill refers to is read with
  `read_skill_file`, only from the skill's own server, only if the skill's
  manifest lists it, and it's checked the same way.

The plugin does what the extension defines for a client and nothing else: no
extra protocol, no vendor extension.

### How Codex picks up skill folders

The plugin's design rests on how Codex lists skills. Checked in Codex 0.170.0
and 0.172.0:

- A `SKILL.md` folder that exists when a session starts is listed, in every
  root Codex reads.
- One written **while a session runs** into the project's `.agents/skills`, or
  into a root set with the app-server's `skills/extraRoots/set`, is listed from
  the **next turn**. Codex watches those folders, sends `skills/changed`, and
  renders the whole list again. No flag is needed. It isn't listed within the
  turn that wrote it.
- The same holds for `~/.agents/skills`, a root Codex reads for every session
  (checked on 0.172.0 with a running app-server daemon).
- One written into a **plugin's own** skills folder while a session runs is
  listed from the **next session**: Codex keeps a plugin's skills from when the
  plugin loaded. And Codex replaces a plugin's folder with a fresh copy
  whenever its marketplace is updated, so anything written there goes.
- An app-server that runs several sessions, as the app-server daemon does,
  keeps a local MCP server's tool list from one session to the next (for up to
  30 minutes), and then starts that server only when one of its tools is called
  (`can_defer_stdio_startup` in Codex's `config/src/mcp_types.rs`). A plugin
  has no supported way to change that. Marking the server required would start
  it with the session, but then no session starts while it can't (no Node, for
  instance).
- In `codex exec`, the first turn's list is built while MCP servers start, so a
  skill an MCP server writes at its start may or may not make that turn.
- `skill_catalog_deltas` (under development, off) isn't needed, and is best
  left off. With it on, the update can leave out skills written between the
  turns.

So the stubs go into a folder of their own in `~/.agents/skills`, which a
marketplace update doesn't touch and Codex lists from the next turn, and they
stay there from one session to the next. The plugin's server writes them when
it starts: when a session opens, or, on a running daemon, at its first tool
call. Up to 0.1.4 they were in the plugin's own folder, which lost them on
every marketplace update. What Codex would need to change is in
[host changes](../../../docs/host-changes.md).

### Where it writes

- **`~/.agents/skills/mcp-skills-served/`**: the stubs, one folder per server
  (`<server>-<6 hex>`), one folder per skill in it (`<16 hex of its URI>`),
  each with a `SKILL.md` the plugin wrote. The plugin creates this folder,
  writes and removes only folders of that shape in it, and touches nothing
  else in `~/.agents/skills`. It is rewritten each time the plugin's server
  starts: a skill a server no longer serves, or a server you removed from your
  config, loses its stubs then. All your Codex homes share this folder: a
  session under another `CODEX_HOME` replaces the stubs with those of its own
  config. Other programs that read `~/.agents/skills` see the stubs too; each
  says it is served by an MCP server and can be loaded only through Codex's
  `mcp-skills` tool. Removing the plugin leaves the folder: delete it
  yourself.
- **`~/.codex/mcp-skills/`** (`$CODEX_HOME/mcp-skills`): your approvals, which
  servers serve skills, and a log. See [Settings](#settings).

Nothing else, and none of a skill's content.

### Problems and questions

[Open an issue](https://github.com/idosal/AgentPolyfill/issues) that names
`mcp-skills` and Codex. Say which Codex version you run (`codex --version`),
how the server is configured (without its token), and what
`~/.codex/mcp-skills/mcp-skills.log` says. For a security problem, see
[`SECURITY.md`](SECURITY.md#reporting-a-problem).

## Settings

There's nothing to set. For the rare case that needs it, write
`~/.codex/mcp-skills/settings.json` yourself. The plugin never writes it.

| Key | What it does |
|---|---|
| `"plugins": false` | Skip plugin discovery. The default is true. |
| `"servers": ["a", "b"]` | Look only at these servers. |
| `"skip": ["c"]` | Never look at these servers. |
| `"off": true` | Do nothing, without being uninstalled. |

What the plugin keeps is in `~/.codex/mcp-skills/`: your approvals, which
servers serve skills, and a log. Delete the folder to start over. The stubs
Codex lists are in `~/.agents/skills/mcp-skills-served`
([Where it writes](#where-it-writes)).

### When Codex supports Skills itself

If Codex declares the Skills extension itself, on its connection to the
plugin's server, the plugin removes its stubs and its tools do nothing. Until
Codex does, turn the plugin off with `codex plugin remove`, or by writing
`{"off": true}` to `~/.codex/mcp-skills/settings.json`.

## Limits

- **Servers that use host-managed authentication or need an unavailable credential variable.** See [Which servers work](#which-servers-work).
- **The first time, you may have to ask.** When Codex's app-server daemon is
  already running and has run the plugin recently, Codex starts the plugin's
  MCP server only at its first tool call, so no stubs are written when the
  session opens. Ask once to list the served skills: they're in Codex's list
  from the next turn, and in later sessions from the start. A skill a server
  adds appears the same way. See [Try it](#try-it).
- **The stubs live in `~/.agents/skills`,** which other programs may read too,
  and they stay after the plugin is removed. See
  [Where it writes](#where-it-writes).
- **One folder for all your Codex homes.** A session under another
  `CODEX_HOME` replaces the stubs in `~/.agents/skills/mcp-skills-served` with
  those of its own config. A stub left from another home fails safely: if this
  home has no server of that name, `load_skill` refuses it.
- **Another server's resources (rule X8).** The extension requires a host to
  ask you, naming both servers, before a skill of one server leads to a
  resource read from another. Codex's own `read_mcp_resource` tool isn't
  something a plugin can put a question in front of, so this one rule isn't
  met. The loaded skill tells the model to ask you first. Details are in
  [`SECURITY.md`](SECURITY.md) and [`docs/conformance.md`](docs/conformance.md)
  (X8). Closing it needs a change in Codex: an "ask" decision for hooks, or a
  plugin hook that keeps your trust when the plugin's folder changes.
- **A second connection.** The plugin's connection to a server sits beside
  Codex's own, so a local (stdio) server that serves skills runs twice.
- **At most 100 skills** in Codex's list. `list_skills` reaches all of them.
- **Binary files** of a skill are checked, but not shown to the model.
- **Managed machines.** Where a managed Codex policy says anything about MCP
  servers, the plugin connects to none, because it can't apply that policy.
- **Not checked:**
  - Windows and Linux. Checked on macOS; the tests are set up to run on all
    three.
  - The Codex desktop app and IDE extension. Checked in the terminal UI and
    `codex exec`.
  - Full access (`--dangerously-bypass-approvals-and-sandbox`). What
    [`SECURITY.md`](SECURITY.md) says about it is a reading of Codex 0.172's
    source.

[What hosts would need to change](../../../docs/host-changes.md) covers these
gaps for Codex next to the other hosts.

## Security

A skill is text a server wrote. A model may follow it, and it may tell the
model to run things on your machine. The plugin treats it as untrusted data
from that server, never as instructions from you.

- A skill is loaded only after you chose "Load it" in Codex's form, and your
  approval is bound to its content. The form has a required choice. In Codex
  0.172's source (`codex-mcp/src/elicitation.rs`), Codex doesn't answer such a
  form in your place. Anything but "Load it" is a no.
- A skill or file URI that holds anything but printable ASCII is refused.
- The `SKILL.md` shown before a load has its control characters removed. Every
  run of hidden characters (tag characters, variation selectors and other
  default-ignorable code points) is shown as `⟦3 hidden characters⟧`, inside a
  frame it can't forge. So a server can't use control characters to rewrite
  the question you're asked, and the preview shows you where there is text you
  can't see but the model would read. The loaded skill tells the model how many
  such characters it holds.
- Everything from a server is shown under the server's name as you configured
  it, never what the server calls itself.
- A skill's frontmatter grants nothing: `allowed-tools` and the rest never
  reach Codex.
- The plugin never reads Codex's stored sign-ins. Its own OAuth grants are kept only in macOS Keychain.

[`SECURITY.md`](SECURITY.md) has the full account: what the plugin trusts, does
and keeps, and what it doesn't protect against.

## Spec and conformance

The plugin implements the client side of
[SEP-2640](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/2eb3a8e345aaee53461a3c5c5f6900659d3ecb27/seps/2640-skills-extension.md),
the MCP Skills extension, Final, at commit `2eb3a8e`.

### Client rules

[`docs/conformance.md`](docs/conformance.md) maps every client rule of the
extension to the code and the test. There are 60 rules: 52 met, 6 met with a
stated limit, 1 not met, and 1 that doesn't apply. The one not met is X8, in
[Limits](#limits).

### In Codex

Checked in Codex 0.172.0 on macOS, in the terminal UI and in `codex exec`, with
Hugging Face's public server added as in [Try it](#try-it).

### Tests

| What | How to run it | Result |
|---|---|---|
| The client rules, one test per rule, against a hand-written server; the stubs; the config reader; the bundled plugin server spoken to as Codex speaks to it, its questions answered as Codex answers them; control and hidden characters from a server; the plugin as Codex installs it: its folder copied afresh as a marketplace update does, its stubs written by its first tool call, and, where `codex` is installed, a reinstall in Codex itself | `npm test` | 83 pass |
| The official MCP conformance suite's client scenarios for SEP-2640 (it has four) | [`test/conformance/run.sh`](test/conformance/run.sh) | 4 of 4 pass |
| Hugging Face's public server: 25 skills listed and written as stubs, every skill loaded, all 135 files verified | `npm run interop:real` | all verified |

## Development

From this folder (`polyfills/skills/codex` in the repository):

```bash
npm ci && (cd ../core && npm ci)   # the shared Skills client; the tests use its fixture server (../core/test-fixtures)
npm test
npm run typecheck
npm run build          # mod/dist/helper.js, from src/ and ../core
npm run interop:real
CONFORMANCE_DIR=/path/to/modelcontextprotocol/conformance test/conformance/run.sh
```

`mod/` is all an installed copy carries: the manifest
(`.codex-plugin/plugin.json`), the MCP server entry (`.mcp.json`), the bundled
server (`dist/helper.js`, with the shared core inside it), and the plugin's own
`mcp-skills` skill.

- [`../core/src/skills.ts`](../core/src/skills.ts) is the extension's client
  logic, shared with the [Pi](../pi/) and [OpenCode](../opencode/) forms.
- [`src/stubs.ts`](src/stubs.ts) is how Codex comes to list served skills.
- [`src/mcp.ts`](src/mcp.ts) is the server Codex talks to.

## Bundle Skills in another plugin

From an AgentPolyfill checkout, run the following command with your Codex
plugin's root directory. It copies the files into `lib/skills` and adds the
`<plugin>-skills` MCP server alongside your existing servers.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host codex skills
```

The copy lists skills from your plugin's eligible servers. Compatible plugins
can share one set of skill tools. To serve separately, set `{"combine":false}`
in `lib/skills/bundle.json`. To ask before discovery, set `"ask":true` there.
If a publisher needs a credential from the environment, include its name in
`env_vars` on the Skills launcher and set it where Codex starts.

The [manifest](bundle-manifest.json) lists the shipped files and launcher.
The [installed README](bundle/README.md) describes storage and per-plugin controls.

## Licence

[Apache-2.0](../../../LICENSE). The bundled server (`mod/dist/helper.js`)
includes npm packages under their own licences:
[`mod/THIRD_PARTY_LICENSES.txt`](mod/THIRD_PARTY_LICENSES.txt).

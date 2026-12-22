# Contributing

Bug reports, fixes, new polyfills and existing polyfills brought to another
host are welcome.

- For a bug or a question, open an issue and name the polyfill, and the host,
  it concerns.
- For anything larger than a fix, open an issue first, so the design can be
  agreed before the work.
- A polyfill you keep in your own repository can be
  [listed in the community directory](#listing-a-polyfill-in-the-community-directory)
  instead.

For each new polyfill or host adapter, add its formal verification coverage and run the family suite. [Everystate instructions and coverage](tools/formal-verification/README.md)

## Adding a polyfill

### 1. Meet the contract

Implement the client side of a published extension for a specific host. Name the
specification revision, test the client requirements, and document any exceptions.
Include an interoperability test with an independent server and a way to disable
the adapter when the host adds native support. Treat server content as untrusted.

See the [polyfill contract](docs/polyfill-contract.md) for the full requirements and
[polyfill-author](plugins/polyfill-author/) for the optional authoring tools.

### 2. Put it in its folder

Each extension has one folder, with an adapter for each host it supports:

```
polyfills/<extension>/
  core/          the host-neutral logic and its tests of the spec's rules
  claude-code/   the Claude Code adapter
  codex/         the Codex adapter
  pi/            the Pi adapter
  opencode/      the OpenCode adapter
  antigravity/   the Antigravity adapter
  copilot/       the GitHub Copilot CLI adapter
  hermes/        the Hermes Agent adapter
```

- `<extension>` is the extension's short name: `apps`, `events`, `skills`,
  `server-cards`, `tasks`, `files`, `ard`.
- `core/` holds what doesn't depend on the host: the protocol, the spec's
  client rules and the tests for each rule. A polyfill for a single host can
  start without it.
- Each host folder holds an adapter: the code that wires the shared logic
  into that host, with the host's own tests. A host's folder is named after
  it, in lower case with hyphens.

| Host | Form | Folder |
|---|---|---|
| Claude Code | mod (plugin) | `polyfills/<extension>/claude-code/` |
| Codex | plugin | `polyfills/<extension>/codex/` |
| Pi | extension | `polyfills/<extension>/pi/` |
| OpenCode | V2 server plugin | `polyfills/<extension>/opencode/` |
| Antigravity | plugin | `polyfills/<extension>/antigravity/` |
| Copilot CLI | plugin; for Events, an extension inside it | `polyfills/<extension>/copilot/` |
| Hermes Agent | plugin: a Python half and a Node helper | `polyfills/<extension>/hermes/` |

The Apps polyfill, [`polyfills/apps/claude-code`](polyfills/apps/claude-code),
is a complete example of one adapter. Inside an adapter's folder:

- **The installable plugin or extension goes in a subfolder** (`mod/` in the
  Apps polyfill; `extension/` in a Pi form; `plugin/` in an OpenCode,
  Antigravity, Copilot or Hermes form). It holds the host's manifest and only
  what the plugin or extension runs.
  Tests, build scripts, benchmarks and design notes go beside it, not in it.
  If the plugin's own top folder holds a `package.json`, Claude Code runs
  `npm install` there when someone installs it, so keep any `package.json`
  out of that top folder.
- **The installable folder is self-contained.** Nothing in it may import
  repository files from outside it. Code from `core/` reaches it by bundling,
  a build step that writes the bundle into the installable folder. Never
  use an import that reaches out of it.
- **One plugin folder can carry multiple host manifests**, with the same
  plugin name. The current forms use these layouts:

  | Host | Installable folder |
  |---|---|
  | Claude Code | Copied on install; carries `.claude-plugin/plugin.json`. |
  | Codex | Copied on install; carries `.codex-plugin/plugin.json`, which can sit beside another host's manifest. |
  | Pi | A separate `pi/extension/` folder with a manifest and one bundled file. The Git install loads the three extensions from Pi's copy of the repository under `~/.pi/agent/git/`. A local install loads its path in place, so that clone must stay. |
  | OpenCode | A separate `opencode/plugin/` folder: one bundled file, `server.js`, the bundle's licence notices where it holds other packages' code, and a small `package.json` that names it, which `opencode plugin add` installs from GitHub. OpenCode runs it inside its own server, once per project folder. |
  | Antigravity | A separate `antigravity/plugin/` folder: the MCP server in `mcp_config.json` and the hooks in `hooks.json`. `agy plugin install` copies it to `~/.gemini/config/plugins/<name>`, which the App and the CLI both read. |
  | Copilot CLI | A separate `copilot/plugin/` folder with `plugin.json`: an MCP server's `.mcp.json` and bundle, or for Events `extensions/mcp-events/extension.mjs`, and the bundle's licence notices. A marketplace added from a clone loads it in place; one added from GitHub is copied. |
  | Hermes Agent | A separate `hermes/plugin/` folder with `plugin.yaml`, the Python half (`__init__.py` and the shared modules from `tools/hermes/shared`, which the form's build copies in), the bundled helper `dist/helper.mjs` and, where the bundle holds other packages' code, its licence notices. `hermes plugins install` copies the folder from GitHub into `$HERMES_HOME/plugins/`. |

- **A marketplace plugin's name** is unique in this repository. The same
  name is used in the marketplace entries, in release tags and in the
  workflow files. Existing polyfill and plugin names: `mcp-events`,
  `mcp-apps-cli`, `mcp-skills`, `mcp-server-cards`, `mcp-tasks`, `mcp-files`, `ard-discovery`,
  `agent-polyfill`, `polyfill-author`.
- **No large files on `main`.** Nothing over about 1 MB, unless the plugin or
  its tests can't work without it. Adding the marketplace clones `main`, so
  everyone who installs a polyfill downloads each file in it. Recordings (GIF
  and MP4) go on the `media` branch instead; see [Recordings](#recordings).
- **Licences.** The repository is Apache-2.0 ([LICENSE](LICENSE)), and so is
  every contribution. Don't add another copy of the licence. Do keep the
  notices of third-party code the polyfill ships (a
  `THIRD_PARTY_LICENSES.txt`) in its folder.
- **Paths** in its scripts and docs are relative to its own folder, so they
  keep working wherever the repository is checked out. Say so where a reader
  might assume the repository's root.

### 3. Write its README

The polyfill's `README.md` sits at the top of its folder. Write it for someone
who has never seen this repository, in this order: what it does, install, try
it, how it works, settings, limits, security, spec and conformance,
development. Where the extension runs in more than one host, each host's
README follows the same order, describes shared behaviour in the same words,
and links each other host's README near the top.

It states:

- **The extension:** its identifier, the spec's name and revision (for
  example "SEP-3415, Final") and a link to the spec.
- **Requirements, install and use.** Put the tested install steps first.
  - In Claude Code: `/plugin install <plugin> --marketplace idosal/AgentPolyfill`,
    and in a terminal
    `claude plugin install <plugin> --marketplace idosal/AgentPolyfill`. Then
    the two-step form: `/plugin marketplace add idosal/AgentPolyfill`, then
    `/plugin install <plugin>@agent-polyfill`.
  - In Codex:
    `codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills && codex plugin add <plugin>@agent-polyfill`.
    The two `--sparse` paths are the Codex catalog and the polyfills. Keep
    them: without them Codex 0.172 clones every branch of the repository with
    its whole history. From a clone, pass the path alone, since `--sparse`
    works only with a Git source.
  - In Pi: lead with `pi install git:github.com/idosal/AgentPolyfill`, which
    installs Apps, Events, Skills, Server Cards and Tasks together. For one form alone,
    clone `https://github.com/idosal/AgentPolyfill.git`, enter `AgentPolyfill`,
    then `pi install ./polyfills/<extension>/pi/extension`; keep the clone.
    ARD uses this separate install because its search sends the words of
    your request to a registry, after asking each time, the same reason it
    is left out of the Claude Code bundle.
    The current forms need Pi 1.6.0 (the version tested) and Node 22 or
    newer. Nothing for Pi is published to npm or Pi's package gallery, and
    nothing is built on install. For one run without installing, use
    `pi -e git:github.com/idosal/AgentPolyfill` for all three, or
    `pi -e ./polyfills/<extension>/pi/extension` from a clone for one.
  - In OpenCode:
    `opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/<extension>/opencode/plugin'`,
    and `opencode plugin remove` with the same text to remove it. Then, from
    a clone, the plugin's folder in `plugins` in `opencode.json`. The current
    forms need OpenCode 2.4 or newer (tested with 2.4.1) and Git. Nothing for
    OpenCode is published to npm.
  - In Antigravity: from the same clone,
    `agy plugin install ./polyfills/<extension>/antigravity/plugin`, which
    needs the Antigravity CLI (the App doesn't ship `agy`). The current forms
    need Node 20 or newer on `PATH`. Checked in App v2.35.1
    and CLI v1.5.17. The IDE
    documents no plugin hooks, so the forms aren't supported there. Nothing
    is published to Antigravity's Marketplace. Remove one with
    `agy plugin uninstall <plugin>`.
  - In Copilot CLI: `copilot plugin marketplace add idosal/AgentPolyfill`,
    then `copilot plugin install <plugin>@agent-polyfill` (checked in 1.0.124,
    not in VS Code; Events needs `copilot --experimental`). From a clone,
    `copilot plugin marketplace add ./AgentPolyfill` (tested with 1.0.115).
    `copilot plugin uninstall <plugin>@agent-polyfill` removes one.
  - In Hermes Agent: `hermes plugins install
    idosal/AgentPolyfill/polyfills/<extension>/hermes/plugin --enable`
    (Hermes v0.23.4, the version tested; Node 20 or newer on the gateway's
    machine; the tests copy the plugin folder into Hermes's `plugins/`, and
    this install from GitHub was read in Hermes's source, not run), then
    what the plugin needs in its settings in `config.yaml`.
    `hermes plugins remove <plugin>` removes one.
  - Then what else it needs, and every step and question a new user meets
    between installation and the extension working, with what happens when
    they say no. Anything beyond "install, add a server, ask" needs a reason.
- **Stand-down:** how it detects that the host supports the extension
  natively, or, until it can, the setting that turns it off.
- **Limits:** what it can't do on this host, and for each limit the change in
  the host that would remove it. Add any such change to
  [`docs/host-changes.md`](docs/host-changes.md) too.
- **Privacy and security:** what it sends where, and what it stores.
- **The client rules:** a checklist with one row for each rule the spec puts
  on a client (each MUST and SHOULD), the test that covers it, and its state:
  met, not met, or not applicable and why. It can be a separate file the
  README links.

If a contract rule isn't met yet, the README says so.

### 4. Add it to the marketplace

Each host that has a marketplace has its own marketplace file in this
repository (Pi, OpenCode and Hermes have none, and Antigravity has no file
here; see the end of this step; Copilot's is `.github/plugin/marketplace.json`).
For Claude Code, add an entry to
[`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json):

```json
{
  "name": "<plugin>",
  "description": "<Extension>: what it does, in one sentence",
  "source": "./polyfills/<extension>/<host>/<plugin subfolder>"
}
```

A relative `source` installs the plugin straight from this repository. A
plugin that ships built files (binaries, a bundle) uses an `archive` source
instead: a zip attached to a release of this repository, pinned by its
SHA-256, which a release workflow produces (step 5). A `git-subdir` or `url`
source takes a full `https://` git URL. The `owner/repo` shorthand there is
cloned over SSH, which fails on a machine without GitHub SSH keys.

For Codex, add an entry to
[`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json):

```json
{
  "name": "<plugin>",
  "source": { "source": "local", "path": "./polyfills/<extension>/codex/<plugin subfolder>" },
  "policy": { "installation": "AVAILABLE" },
  "category": "Developer Tools"
}
```

In Claude Code, add the plugin's name to the `dependencies` of the
`agent-polyfill` plugin
([`plugins/agent-polyfill/.claude-plugin/plugin.json`](plugins/agent-polyfill/.claude-plugin/plugin.json)),
which installs every polyfill in one step, and to the list in its
[README](plugins/agent-polyfill/README.md). CI fails until the two lists
match. Add the polyfill to the table in the [README](README.md) as well, in
its host's column.

For Pi, list a new form's `./polyfills/<extension>/pi/extension/dist/index.js`
in the root [`package.json`](package.json)'s `pi.extensions` to include it
in `pi install git:github.com/idosal/AgentPolyfill`. ARD is left out on
purpose because its search sends your request's words to a registry after
asking each time. There is no Pi marketplace file here, and nothing is
published to npm or Pi's package gallery.

Document `pi update --extensions` to update installed packages and
`pi remove git:github.com/idosal/AgentPolyfill` to remove the bundled forms
and Pi's copy of the repository. Keep the local install as an alternative,
with `pi remove ./polyfills/<extension>/pi/extension` from the same clone
for removal. Use one way per form: Pi tells packages apart by repository
address or local path, so a form installed both ways loads twice. Say what
data remains: `mcp-events/` and `mcp-skills/` in Pi's agent folder, and
added servers in `mcp.json`. Add the form to the root README's Pi column. The [Pi Apps renderer](polyfills/apps/pi/README.md) uses
its own locked dependencies, installed separately from the root manifest.

For OpenCode, there is no marketplace file or bundle here either, and
nothing is published to npm. `opencode plugin add` installs a form straight
from its folder on GitHub, so keep the installable folder at
`polyfills/<extension>/opencode/plugin`. Include `opencode plugin remove`
with the same text for removal, and say what data remains, in the plugin's
own folders and in OpenCode's plugin storage. Add the form to the root
README's OpenCode column. Apps is the exception: its OpenCode form needs the
shared renderer, so it ships in the terminal platform archive with Pi's.

For Antigravity, there is no marketplace file here either, and nothing is
published to Antigravity's Marketplace. Each form installs on its own.
Document `agy plugin install` from the plugin's folder on GitHub
(`https://github.com/idosal/AgentPolyfill/tree/main/polyfills/<extension>/antigravity/plugin`),
and from a clone (`./polyfills/<extension>/antigravity/plugin`). It needs the
Antigravity CLI (the App doesn't ship `agy`) and Git. Keep the installable
folder at `polyfills/<extension>/antigravity/plugin`. Include
`agy plugin uninstall <plugin>` for removal, and say what data remains. Add
the form to the root README's Antigravity column; Apps has no Antigravity
form, because the App shows MCP Apps itself.

For Copilot CLI, add an entry to
[`.github/plugin/marketplace.json`](.github/plugin/marketplace.json), with
the same name, a description and the version, and
`"source": "./polyfills/<extension>/copilot/plugin"`. Say what data remains:
`~/.copilot/mcp-events/` for Events, added servers in `mcp-config.json`, and
the marketplace entry Copilot keeps until
`copilot plugin marketplace remove agent-polyfill`. Add the form to the root
README's Copilot column; Copilot has Skills and Apps built in.

Hermes has no marketplace file: `hermes plugins install` takes the plugin's
folder in this repository on GitHub. Say what data remains:
`$HERMES_HOME/mcp-events/` and `$HERMES_HOME/mcp-skills/` for Events and
Skills, and the servers Server Cards or ARD added in `config.yaml`
(`hermes mcp remove <name>`). Add the form to the root README's Hermes
column; Apps has no Hermes form yet.

### 5. Add its CI

Every push and pull request runs [`ci.yml`](.github/workflows/ci.yml). It
checks that:

- every manifest is valid JSON;
- `claude plugin validate` passes for the marketplace and for every plugin in
  the repository;
- each relative marketplace entry points at a plugin that is there;
- the `agent-polyfill` bundle depends on every polyfill.

Plugins listed in the marketplaces are included in those checks
automatically. Pi forms need their own workflow; see
[`pi-events-test.yml`](.github/workflows/pi-events-test.yml) and
[`pi-skills-test.yml`](.github/workflows/pi-skills-test.yml).

OpenCode forms need their own workflow too, `opencode-<extension>-test.yml`;
copy [`opencode-events-test.yml`](.github/workflows/opencode-events-test.yml).
It runs on Linux, macOS and Windows, installs the OpenCode pinned in
[`tools/opencode`](tools/opencode), checks that the committed
`plugin/server.js` is what the sources build and, where the bundle holds
other packages' code, that its licence notices are up to date, and runs the
tests in OpenCode itself. No model, key or account is used.

The Antigravity forms are tested in
[`antigravity-test.yml`](.github/workflows/antigravity-test.yml).

Hermes forms share one workflow,
[`hermes-test.yml`](.github/workflows/hermes-test.yml); add a new form's
steps there. On Linux and macOS it runs each form's helper tests, checks that
the committed bundle and its licence notices are what the sources build, and
runs the Python half's tests. Then, on Linux, it installs Hermes from the
release tag pinned in [`tools/hermes`](tools/hermes), never with the curl
installer, and runs each form's tests in it.

Add the polyfill's own tests as `.github/workflows/<plugin>-test.yml`,
filtered to its folder. Copy
[`mcp-apps-cli-test.yml`](.github/workflows/mcp-apps-cli-test.yml) and change
the paths, the working directory and the commands. Keep it cheap: it runs on
every change in the folder. For a Claude Code mod that is usually
`claude plugin test <plugin subfolder>` and the tests of any helper.

Run them on Linux there. For macOS, add one line to
[`tools/macos/suites.mjs`](tools/macos/suites.mjs) instead of a macOS job:
[`macos-test.yml`](.github/workflows/macos-test.yml) runs several suites on
each machine, and picks them by the path filters of their own workflows.

A polyfill that ships built files from a marketplace also gets
`.github/workflows/<plugin>-release.yml`. It runs only when what goes into
those files changes, and on its own tags, `<plugin>-v<version>`. Tags carry
the plugin's name so that each polyfill releases on its own. See
[`mcp-apps-cli-release.yml`](.github/workflows/mcp-apps-cli-release.yml): it
builds on each platform and packs the zip on every run. On a tag, it also
publishes the release and opens a pull request that updates only that
plugin's marketplace entry.

### 6. Before you open the pull request

For a Claude Code plugin, validate the marketplace and plugin:

```bash
claude plugin validate .
```

```bash
claude plugin validate polyfills/<extension>/<host>/<plugin subfolder>
```

Run the polyfill's tests, and run it once in the real host against a
server you didn't write. Say in the pull request what you ran and what you
saw.

## Recordings

Demo recordings (GIF and MP4) are kept on the
[`media` branch](https://github.com/idosal/AgentPolyfill/tree/media), not on
`main`, and CI fails if one is added to `main`. The exception is the videos the
host kit packs, in `docs/media/demos/muse-grok/`. On the `media` branch a
recording has the path a README would give it on `main`, for example
`docs/media/demos/<name>.gif`.

- **Embed a GIF** by its raw address:
  `https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/<name>.gif`.
- **Link a video** by its page on the branch:
  `https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/<name>.mp4`.
- **A still** (JPEG, PNG or WebP) stays on `main`, beside the page that shows
  it.

To add or replace a recording, commit it to the `media` branch: open a pull
request against `media` from a branch that starts at `media` (not at `main`),
or, with push access, from a clone:

```bash
git fetch origin media
git worktree add ../agentpolyfill-media media
cp <name>.gif ../agentpolyfill-media/docs/media/demos/
git -C ../agentpolyfill-media add docs/media
git -C ../agentpolyfill-media commit -m "Add the <name> recording"
git -C ../agentpolyfill-media push origin media
```

The website downloads its videos from one commit of that branch and checks
each against a SHA-256. Both are recorded in `site/media.json`: `store` names
the commit, and each video has its `sha256`. After changing a video the site
shows, set both in the same pull request to `main`
(`site/scripts/media.mjs` describes each step in its header).

## Bringing a polyfill to another host

An extension keeps one folder and one polyfill name, and each host gets an
adapter beside the others. Events and Skills are the examples
([`polyfills/events`](polyfills/events), [`polyfills/skills`](polyfills/skills)):
one `core/` with these forms:

- `claude-code/`: a Claude Code mod (Events has one; Skills doesn't, because
  Claude Code lists served skills itself).
- `codex/`: a Codex plugin.
- `pi/`: a Pi extension, listed in the root `pi.extensions` for the Git
  install, or installed on its own from `pi/extension/` in a clone.
- `opencode/`: an OpenCode plugin, installed from `opencode/plugin/`.
- `antigravity/`: an Antigravity plugin, installed from `antigravity/plugin/`.
- `copilot/`: a Copilot CLI plugin, installed from `copilot/plugin/` (Events
  only; Copilot has Skills built in).
- `hermes/`: a Hermes Agent plugin, installed from `hermes/plugin/`.

1. **Find the host's way in.** What can third-party code do there? It may run
   code inside the host or beside it, call tools, ask the user, or start a
   turn in an idle session. Each wire need of the extension is reached one
   of those ways, or it is a limit, written down with the host change that would remove it
   ([`docs/host-changes.md`](docs/host-changes.md)). The `create-polyfill`
   skill walks through this for a named host.
2. **Share the core.** If the host-neutral logic still lives inside the first
   host's adapter, move it into `polyfills/<extension>/core/` first, with its
   rule tests, in its own pull request. That way the existing host's behaviour
   is checked unchanged before another host depends on it.
3. **Write the adapter** in `polyfills/<extension>/<host>/`, under the rules
   in [step 2](#2-put-it-in-its-folder): a self-contained plugin or extension
   folder with that host's manifest, `core/` bundled into it, and the host's
   own tests beside it.
4. **Meet the contract in that host.** It needs its own README (step 3), with
   that host's install line, requirements, limits and stand-down, its own
   `SECURITY.md`, and a run in the real host against a server you
   didn't write.
5. **Document installation** using that host's distribution method (step 4),
   list it in a marketplace file where one exists, and add its CI (step 5).
   Add it to the polyfills table in the [README](README.md), in that host's
   column.

## Giving an adapter a copy other plugins can carry

A plugin author's setup command
([`add-polyfill.cjs`](examples/plugin-with-polyfill/add-polyfill.cjs)) copies
a polyfill into their plugin where its adapter has a bundled copy, and sets
up an offer to install the full polyfill where it has none. A copy is the
adapter's own code, built to serve the servers of the plugin that carries it.
It keeps these rules on every host:

- It serves the MCP servers its own plugin declares. It never reads the
  person's server configuration to serve from it.
- It does nothing while the full polyfill is installed and enabled.
- When several plugins carry a copy of the same polyfill, the newest version
  serves all of them, and the plugin name breaks a tie. A plugin whose
  `bundle.json` says `"combine": false` is served by its own copy alone.
- The polyfill's off switch turns every copy off, and the person can turn the
  copy off for one plugin.
- Whether it asks before it starts comes from the plugin's `bundle.json`, with
  the default in the manifest's `settings.ask`. An unattended run is not asked
  and the copy stays off for it.
- Every approval the full polyfill raises on that host is raised by the copy.
- Tool names, server keys, commands and state folders are named for the
  polyfill and, where they are per plugin, for the owning plugin.
- State lives in the host's folders, never inside the installed plugin.

Build the copy on the host's kit. It reads the installed plugins, elects the
copy that serves, keeps each plugin's answer and holds the claims.

| Host | Kit |
| --- | --- |
| Claude Code | [`polyfills/events/claude-code/mod/hooks/kit`](polyfills/events/claude-code/mod/hooks/kit) |
| Codex | [`polyfills/events/codex/src/bundle-kit`](polyfills/events/codex/src/bundle-kit) |
| Copilot CLI | [`polyfills/events/copilot/src/bundle-kit`](polyfills/events/copilot/src/bundle-kit) |
| Pi | [`polyfills/events/pi/src/bundle-kit`](polyfills/events/pi/src/bundle-kit) |
| OpenCode | [`polyfills/events/opencode/src/bundle-kit`](polyfills/events/opencode/src/bundle-kit) |
| Antigravity | [`polyfills/events/antigravity/src/bundle-kit`](polyfills/events/antigravity/src/bundle-kit) |
| Hermes Agent | [`tools/hermes/shared/BUNDLE_KIT.md`](tools/hermes/shared/BUNDLE_KIT.md) |
| Muse Code | [`polyfills/events/muse/src/bundle-kit`](polyfills/events/muse/src/bundle-kit) |

The settings, election and claim store the kits share are in
[`polyfills/events/core/src/bundle`](polyfills/events/core/src/bundle).

1. **Build the files** into `polyfills/<extension>/<host>/bundle/`, with the
   licence, the notices of any packages the build bundles, and a `README.md`
   for the person who finds the copy in a plugin: what it does on their
   machine, how to turn it off for one plugin and for all, and where its state
   is. Make the adapter's build check cover the copy, so the committed files
   are what the sources build.
2. **Write `bundle-manifest.json`** beside the adapter's `package.json`: the
   extension, host and version, the folder the copy takes in a plugin, each
   file, and the entry the setup command writes into the plugin's manifest.
   Start from another polyfill's manifest for the same host.
   `node tools/bundle-manifest.mjs` writes each file's SHA-256, and `--check`
   fails on a stale one, and on a version that differs between the manifest,
   its launch arguments and a copied `version.json` or `release.json`. The
   setup command refuses a file whose bytes do not match.
3. **Test it** beside the adapter's other tests: its own plugin's servers
   only, a second plugin's copy, `"combine": false`, both off switches, the
   question, and the full polyfill taking over. Add `test/real-bundles.*`,
   which sets a plugin up with the setup command and loads it in the real
   host. The setup command's own
   [tests](examples/plugin-with-polyfill/test/add-polyfill.test.mjs) install
   every manifest in the repository into a plugin, alone and together.
   `node examples/plugin-with-polyfill/test/real-hosts/run.mjs` loads one
   plugin with every copy a host can carry in each host installed on your
   machine, so run it after adding a copy to see that it lists beside the
   others. Add `--shared` to give Claude Code, Codex and Copilot CLI one plugin
   with one server list.
4. **Document it**: a "Bundle <Extension> in another plugin" section in the
   adapter's README, a "Bundled copy" section in its `SECURITY.md`, and the
   host's row in the [guide for plugin authors](site/guide/plugin-authors.md)
   and the [page for people who find a copy](site/guide/bundled-copies.md).
5. **Register it** in the
   [verification inventory](tools/formal-verification/coverage.json) with the
   `bundled` suite, its source and its tests, and add the kit's and the shared
   core's paths to the adapter's workflow, so a change to either reruns the
   copy's tests.

### Releasing the setup command

The setup command is also the npm package `agentpolyfill`, published from
[`examples/plugin-with-polyfill`](examples/plugin-with-polyfill). A published
version reads the setup files and the copies from the tag it was released at,
so a new copy reaches `npx agentpolyfill` with the next release of the
command. The file run from `main` reads `main`.

1. Set `version` in
   [`package.json`](examples/plugin-with-polyfill/package.json) and merge the
   change.
2. If Apps changed version, wait for the five-platform build on main and
   merge its generated marketplace update first. Check that the Claude Code
   Apps bundle manifest lists a SHA-256 and size for each helper. A CLI tag
   permanently selects the setup files from its own commit.
3. Tag the commit containing the final manifests `cli-v<version>` and push the tag.
   [`cli-release.yml`](.github/workflows/cli-release.yml) checks the tag
   against the version, runs the setup command's tests, writes the tag into
   the package as `setupRef`, installs that tarball in a fresh publisher,
   verifies the five downloads and automatic refresh, and publishes with provenance. A version with a
   suffix, such as `0.2.0-beta.1`, is published as `next` and leaves `latest`
   where it is.

The workflow publishes through npm's trusted publishing, so the package on
npmjs.com names `cli-release.yml` in this repository as its trusted publisher
and the repository holds no npm token.

## Listing a polyfill in the community directory

A polyfill you build and maintain in your own repository can be listed in
[`community/`](community/) without moving its code here. Open a pull request
that adds one entry to [`community/polyfills.json`](community/polyfills.json).
[`community/README.md`](community/README.md) has the fields and the rules.

Listed polyfills aren't reviewed, built or shipped by this project, and aren't
in its marketplaces. One that meets the contract can be proposed for
`polyfills/` later, by an issue.

## Security

Report a security issue privately, through this repository's
**Security → Report a vulnerability** form on GitHub, not in a public issue.
A polyfill whose README links another repository takes its reports there.

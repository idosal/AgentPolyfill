# agentpolyfill

Add a polyfill for an agentic protocol, such as an MCP extension or ARD, to your plugin, so its servers can use the protocol in hosts that do not support it yet. Where the host can carry a copy, the command copies the polyfill into your plugin, and the copy serves only your plugin's servers. On other hosts your plugin asks the person once whether to install the full polyfill.

Run this in your plugin's folder with Node.js 18 or later.

```sh
npx agentpolyfill add events
```

| Command | What it does |
| --- | --- |
| `add events` | Add Events on the hosts found in this plugin. Name a pair such as `events@codex` to choose a host. |
| `add --auto` | Read server code and probe unresolved servers to select bundles for each host. |
| `add --source-only` | Select bundles from local JavaScript and TypeScript without starting or contacting MCP servers. |
| `try` | Print the commands that load your plugin from its folder in each host. It runs none of them. |
| `doctor` | Say whether each copy will run, why not and how to fix it. It works offline and exits 1 if a copy will not run. Add `--json` for machine-readable output. |
| `list` | Show what each host has and what it can bundle or offer. |
| `check` | Preview a refresh. It exits 1 if a file would change. |
| `update` | Refresh the copies and offers already set up. |
| `remove events@codex` | Remove Events from Codex. Use `remove all` to remove every configured polyfill. |
| `help` | Show the commands. Use `help --all` for every option and `help --host codex` for what one host can carry. |
| `version` | Print the package version. |

Run `npx agentpolyfill add` at a terminal to choose hosts and polyfills. The ones your server code uses are already selected. Each choice lists the hosts it applies to in your plugin. Files is available for Codex, Copilot CLI, Pi, OpenCode, Hermes, Antigravity, Muse Code and Cursor / Grok Build. You see the command for your choices before you confirm.

A run with no arguments offers the same guide on first setup and refreshes a configured plugin. For scripts and CI, name the polyfills on the command line. Use `--no-input` to turn off questions.

The npm package reads setup files from its release by default. Use `--from` for a local checkout, `--ref` to pin a tag, branch or commit, and `--no-ref` to clear the plugin's pin.

For a bundled feature, ship the generated files with the publisher plugin.
Users install that plugin once through their host. Copilot CLI loads plugin
extensions with `--experimental`. Hermes requires permission before Events
can start a turn. Use `/<plugin>-events` to see the permission command for
the active profile.

[Try it and fix it](https://agentpolyfill.com/guide/try-and-fix) goes from setup to a release. Read the [plugin author guide](https://agentpolyfill.com/guide/plugin-authors) for the host manifests and setup options. The [command's folder](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill) in the repository also has an example plugin for each host.


## Try a Cursor or Grok Build plugin

From this checkout, stage the [Orchard example](cursor) in a new folder.
It runs a local sample server and bundles Skills, Tasks, Events, Files,
Server Cards and ARD. Use Node.js 22.13 or later.

```sh
node tools/cursor/stage.mjs /tmp/orchard-marketplace
node /tmp/orchard-marketplace/smoke.mjs
node --test tools/cursor/bundles.test.mjs
```

In **Customize → Browse Marketplace → Add Marketplace**, import that
folder from disk. Install `ap-orchard-demo` for yourself. Ask for the
planting guide, the first harvest event and the result of the harvest job.
Expect “Plant in the spring.”, event `e1` and `19 apples`. Uninstall the demo
and remove the Ap Orchard Test marketplace afterward.

For your own plugin use `--host cursor` or `--host grok-bot` with the checkout
CLI. [The author guide](../../site/guide/plugin-authors.md#cursor-grok-build-and-grok-bot)
covers server declarations, allowed jobs and origins. Grok Bot cloud loading
is experimental. A connected local marketplace entry did not expose tools
to the test Bot.

## Choose bundles from server capabilities

Run the preview in a plugin you trust, then apply the changes.

```sh
npx agentpolyfill add --auto --check
npx agentpolyfill add --auto
```

`--auto` starts with each server's declared entry point. For local JavaScript
and TypeScript it reads literal MCP registrations, discovery replies and tool
metadata. For example, a model-visible `registerAppTool` can select Apps, and
a server declaring `io.modelcontextprotocol/events` can select Events. The
CLI follows relative imports inside the plugin and labels matches `(source)`.
It skips unsupported bundles for each host. Add Server Cards and ARD explicitly.

**For CI without MCP startup or network discovery**, run this from the plugin
folder.

```sh
npx agentpolyfill add --source-only --check
```

Omit `--check` to bundle the matches. This mode reports unresolved servers and
stops without changes if it cannot select any family. Source analysis is
conservative. A missing match never excludes a server, removes a bundle or
changes the server command. Use a local CLI with `--from /path/to/AgentPolyfill`
and local release assets if you also need to avoid downloading the CLI or bundles.

**Both `--auto` and `--auto --check` can start local commands with your privileges
and contact configured Streamable HTTP endpoints.** The CLI probes servers
whose code is unavailable or ambiguous, including other languages and dynamic
registrations. Codex also needs a probe to confirm a Skills-only server.
Use `--auto --probe` to request a live inventory for every eligible server.
Naming families with `--auto` or passing `--auto --prune` also requests a live
inventory. Use HTTPS for remote servers. Plain
HTTP is limited to loopback. The installer follows no redirects and does not
read your host's credentials. For servers that require authentication, name
the extension explicitly or supply a capability manifest.

For example, for a Codex plugin with this `.mcp.json`, run the commands
above to detect Skills from Hugging Face. The original server continues to
provide its own tools. If the same plugin is also a Pi extension that
registers this URL in code, the run bundles Skills for Pi as well.

```json
{ "mcpServers": { "huggingface": { "url": "https://huggingface.co/mcp" } } }
```

The preview leaves installer files unchanged and exits 1 if setup would change
them. A server can still have startup side effects. The probe negotiates MCP
and reads the tool catalog only for hosts that can use Apps metadata. It never
calls a tool. A server that closes the initial discovery pipe without a reply
gets one legacy handshake retry within the same ten-second deadline.

For example, if a live probe finds Tasks on `jobs` and no extensions on `clock`, Codex
gets one Tasks bundle that skips `clock`. Each host gets its own selection.
The probe runs during development. Installing the resulting plugin adds no
extra probe. A plain `check` or `update` fingerprints declarations, local entry scripts,
the local modules read during detection and common package lockfiles, and prints a note
when they changed or the hints are more than seven days old. The note does not
change the exit code. It cannot detect changes in accounts or remote services.

Codex asks for a tool list during startup even when a publisher only serves
skills. For a local publisher with a plugin-relative `cwd` and an argument
list, `add --auto` installs a small stdio relay if discovery finds Skills
and no tools capability. It turns an unsupported startup `tools/list` into
an empty list. Real tool lists and other errors pass through. The relay
keeps the original working directory, arguments and environment. Run
`update --auto` after adding tools to remove the relay. Removing Skills
also restores the publisher command. A separate `--probe-config` cannot
opt a production command into this change.

Automatic exclusions expire after seven days. Once they expire, installed
families resume normal discovery under the host's existing permissions.
Node and Hermes verify each new exclusion against that server's launch
declaration, its local scripts and the set of shared lockfiles. Changing an
argument or environment value rechecks that server. Adding or removing a
lockfile rechecks every server that depends on the plugin. If the evidence changes, cannot be verified or exceeds
the budget of 32 portable paths and 8 MiB total, affected servers resume
discovery. Claude Code's Apps hook cannot verify hashes, so it honors only
explicit exclusions. Run `agentpolyfill doctor --explain` to check a changed
declaration or a new dependency. Run `add --auto` to pick up new families.
Explicit `--capabilities` settings have no automatic expiry. On Codex, when
they exclude every declared server from a requested family, setup keeps the
files and omits its launcher and hook. Rerun setup with an updated inventory
to enable the launcher. Unknown servers remain eligible. Automatic exclusions
retain a small startup check so stale hints can recover at the next launch.

```sh
npx agentpolyfill check
npx agentpolyfill update --auto
npx agentpolyfill add --auto --prune --check
npx agentpolyfill add --auto --prune
```

Refresh with the same `--probe-config` if you used one. By default, a refresh
keeps existing bundles. Only `--auto --prune` removes obsolete automatic copies. It
requires a complete result and leaves manual choices and edited settings in
place. Review the preview before pruning. An incomplete probe can still
confirm a family, but cannot rule out any families for that server.

The installer can read local declarations for Claude Code, Codex, Copilot CLI,
Antigravity, Hermes, Cursor / Grok Bot and Muse Code. Pi and OpenCode plugins
register their servers in code, so there it uses the servers the same plugin
declares for another host. Such a list can add a family. It never excludes a
server or removes a copy, because the servers in your code can differ from it.

If your servers appear only in code, give the installer a development file
inside the plugin. This replaces the set of servers to inspect. Keep the same
server names you register at runtime.

```json
{ "mcpServers": { "jobs": { "command": "node", "args": ["jobs.mjs"] } } }
```

```sh
npx agentpolyfill add --auto --probe-config dev.json
```

The installer recognizes Tasks, Events, Skills, Files and Apps. It skips
unavailable bundles. To choose the families yourself and use the probe just
to narrow which servers each bundle checks, run `add --auto events tasks`.

Remote servers, unresolved settings, changing tool catalogs and incomplete
probes keep runtime discovery for installed families. The probe cannot predict
what a different account will see. If access varies by account, leave that
server out of the development file and name the families it may need. To
avoid starting any servers, use `--source-only` or supply the inventory below.

### Share one Codex launcher for Tasks and Files

```sh
npx agentpolyfill add --host codex --auto --unified
npx agentpolyfill update --host codex --no-unified
```

With both families installed, `--unified` registers their tools under
`<publisher>-tasks` and keeps the Tasks session hook. The agent chooses each
operation. Listing or using one family never invokes a tool in the other.
Each family retains its own settings, consent, approval forms, upstream
connections and state. Concurrent checks of the same server in the same
thread share one outstanding Codex lookup. Each family applies its own
policy to a private copy of the answer. A native capability withdraws just
that family. The launcher verifies the Files helper before registration and
again before loading it on the first Files request. Tasks-only sessions
avoid loading the transfer runtime.

Use this when publishing a plugin with one local stdio server and no configured
environment variables or authentication. A shared launcher serves only that
publisher and opts out of grouping with peers. Additional servers, custom
credential forwarding and remote transports keep separate launchers. After
changing the server configuration, refresh the plugin before publishing.
A shared copy refuses an unsupported configuration at startup.

The installer remembers the layout. Removing either family restores the
other's own launcher. Use `--no-unified` to split the pair explicitly.
Changing the Files server name can affect saved host permissions and tool
references. With the default grouping setting, restart the session after
switching. The launcher keeps the original task handles when the publisher,
server and connection fingerprint match and the tool remains allowed.
Ambiguous handles stay parked. No task is started again. Explicit
`--no-combine` stores remain private to their publisher.

### Discover capabilities during a session

A slow server can finish discovery in the background. After 1.5 seconds,
`list_file_servers`, `list_task_servers` and `list_skills` can return the ready
entries and name pending checks. Repeat the listing for updates, or pass
`server` to wait for just that server. Concurrent requests for the same check
share the work within the adapter.

After a server reports that it lacks an extension, adapters that support
rechecking can try again on the next relevant request after 60 seconds.
Further misses double the delay up to five minutes. There is no idle polling
for discovery. Publisher exclusions and host permissions still apply.

`list_event_types` reads up to 20 upstream pages and returns up to 200 types
per server. Large listings use shorter descriptions. Pass `server` and
`event` for a complete definition, or use `query` to search names and
descriptions on pages already seen. Listing never starts a watch.

Pass `nextCursor` as `cursor` with the same `server` for another page.
A connection keeps up to 1,024 earlier definitions within a 4 MiB budget,
so the agent can still choose an earlier event to watch. Use
`cursor: "first"` to refresh that server. Refreshing or reconnecting clears
the previous pages and invalidates the old cursor.

### Find out why a copy does nothing

```sh
npx agentpolyfill doctor
npx agentpolyfill doctor --host codex --explain --json
npx agentpolyfill doctor --fix --check
npx agentpolyfill doctor --fix
```

Each copy is `ready` or `will not run`. A copy that will not run comes with the
reason and, where one command fixes it, that command. The reasons include a
missing file, an empty origins or registries list, a registration that is gone
from a hooks file or manifest, and a Codex server without a `cwd`. The command
exits 1 if any copy will not run. In the JSON, each copy has `ready`,
`problems` with a `reason` and an optional `fix`, and `notes`.

The report also lists offers and
distinguishes saved exclusions (`configuredExclusions`) from effective ones
(`excluded`). Add `--explain` for each server's discovery decision and its
reason. It reads local files without starting servers or downloading releases.
It cannot see the current host session, its consent decisions or live server
capabilities.

Use `--fix --check` to preview repairs. With `--fix`, the installer clears
stale automatic exclusions only for intact copies with unchanged settings.
When a script, argument or environment setting changes, repair keeps verified
exclusions for unaffected servers until their original expiry. Adding or
changing a shared dependency lockfile invalidates the exclusions that depend
on it. Repair leaves approval preferences, manual lists and edited files alone.
A changed fingerprint stays visible until you refresh with `add --auto`.

### Supply capabilities without starting servers

Give the installer a JSON file describing the extensions
each server supports. Here the jobs server produces reports, the feed supplies
events, and the clock needs no polyfill.

```json
{
  "servers": {
    "jobs": ["tasks", "files", "apps"],
    "feed": ["events"],
    "clock": []
  }
}
```

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs add --from . --plugin ./my-plugin --capabilities capabilities.json --check
node examples/plugin-with-polyfill/add-polyfill.cjs add --from . --plugin ./my-plugin --capabilities capabilities.json
```

Without a family argument, the installer selects the declared families available
on the chosen hosts. You can also name the families to install. Include
`skills` for servers that publish skills. Configure Server Cards and ARD
explicitly. Existing copies stay installed until you remove them.

Bundled adapters on Antigravity, Claude Code, Codex, Copilot CLI, Hermes,
Muse, Cursor / Grok Bot, OpenCode and Pi skip servers that explicitly omit the relevant extension.
Use the local server name from the publisher's manifest, before the host adds
a prefix. On Codex, if every declared server explicitly omits Events, Skills,
Tasks or Files, setup keeps that family's assets and omits its default launcher
and session hook. Run setup again with an updated inventory to enable it.
Automatic exclusions can expire, so their launchers stay registered and check
the evidence at startup before loading the adapter.
An unlisted server keeps normal discovery for the families you install.
Leave dynamic servers unlisted and name any families they might need on the
command line. Refresh the file when servers change and pass it again on update.
The installer reads this file without starting any server. It grants no access.

### Probe a development server

To preview one trusted command without editing a plugin, run the same probe
from the repository root with Node.js 18 or later.

```sh
node tools/probe-capabilities.mjs jobs -- node examples/plugin-with-polyfill/test/report-server.mjs
```

Review the output and combine server entries before using it. Omit a server
if discovery times out or the development setup lacks features enabled in
production. Credentials and account settings can change what a server reports.

### Copied files in your repository

Each copy has its own `.gitattributes`, which marks the copied files as
generated so GitHub collapses them in diffs. Your settings in `bundle.json`
stay visible. An update replaces edits to copied files and names each one. A
removal keeps edited files and lists them.

### Preferences and resume

A publisher can require separate permission with `--ask`. To review a choice,
use the control in your host.

- In Pi, type `polyfill preferences` and select the publisher and family.
- In OpenCode, open the publisher's entry in the command palette. The dialog
  shows the current choice, configured server count and reasons for skips.
- In Hermes, append `status` to the publisher command to inspect it. Use
  `preference` to open the choice in the gateway.
- In Claude Code, append `preference` to the publisher command. Dismissing
  the dialog keeps the existing choice.
- Codex shows the settings command on first use.

The default Codex layout includes SessionStart hooks for bundled Tasks and
Events. Trust the hooks in Codex to reconnect pending work when opening a
thread. The installer leaves custom hook paths and shared Claude Code layouts
alone. Without trusted hooks, use `list_tasks` or `list_watches` in the
original thread. Closing the session stops background work.

When switching to standalone Tasks or Events on Pi or Codex, keep the publisher
installed and reopen the same session after the bundled copy stops. The
standalone adapter can adopt pending task handles and non-webhook watches
whose publisher, server and permissions still match. It preserves watch cursors
and never restarts the original tool. A live owner, a conflicting handle or
a private webhook binding leaves the original record in place.

## Check bundled plugins

Run these commands from the repository root with Node 22.18 or later.

```sh
node --test --test-name-pattern='updates capability hints|--auto|--unified' examples/plugin-with-polyfill/test/add-polyfill.test.mjs
npm ci --prefix polyfills/events/core --ignore-scripts
npm ci --prefix polyfills/tasks/core --ignore-scripts
npm ci --prefix polyfills/skills/core --ignore-scripts
npm ci --prefix polyfills/files/core --ignore-scripts
node --test examples/plugin-with-polyfill/test/{discovery,takeover}.test.mjs
node examples/plugin-with-polyfill/test/real-hosts/codex-benchmark.mjs
node examples/plugin-with-polyfill/test/real-hosts/codex-benchmark.mjs --auto
node examples/plugin-with-polyfill/test/real-hosts/codex-benchmark.mjs --dual
node examples/plugin-with-polyfill/test/real-hosts/codex-benchmark.mjs --unified
node examples/plugin-with-polyfill/test/real-hosts/codex-performance.mjs
POLYFILL_BENCHMARK_JSON=hosts.json node examples/plugin-with-polyfill/test/real-hosts/run.mjs
```

The installer test measures setup and refresh for two independent publishers on
all eight layouts. The recovery test uses local stores for Codex and Pi.
The Codex benchmark requires the Codex CLI (CI uses 0.172.0). It measures three
publishers with six bundled families each, starts listing as soon as the thread
opens, then checks repeated listing, decline, approval and cancellation.
The `--auto` run repeats the workload with only the detected Tasks bundle.
Compare `--dual` with `--unified` for the same single publisher exposing Tasks
and Files. Both request the two catalogs concurrently and require zero tool
executions during discovery. The performance script alternates both layouts,
reports cold and warm p50 and p95 timings, and checks configuration reads.
The CLI release workflow runs the Codex benchmarks before publishing.
The host inventory checks cover the bundled tools, takeover by a standalone
plugin and the return of the bundled tools in a fresh session after removal.
Status inspection can launch a second set of helpers, counted separately in
the cumulative status sample. Schema bytes measure serialized JSON size.

The final command runs installed hosts in isolated profiles. It measures
inventory before and after installing one standalone family per host, checks
for duplicate registrations and unexpected publisher calls, and verifies
removal. Identifier bytes count names only. A missing host is reported as
skipped. Pass host names after `run.mjs` to limit the run.

When the Claude Code Apps release is available, the runner verifies its
helpers before starting the isolated host. Set `AGENTPOLYFILL_TEST_ASSETS`
to a folder of downloaded release helpers for an offline run.

To exercise an installed plugin over a real minute change, run the clock check on a machine with Claude Code, OpenCode 2.4 and loopback access.

```sh
node examples/plugin-with-polyfill/test/real-hosts/run.mjs --clock claude-code opencode
```

The check packages the [clock server](codex/server.mjs) unchanged for each host and runs the packed CLI with `add --auto`. It installs only the resulting publisher in each temporary profile. It calls `current_minute`, starts a watch for `minute.started`, waits for an idle session to wake, reads the event and stops the watch. Each host can take a little over a minute.

Claude Code uses a separate test observer to call its MCP client in an interactive terminal. OpenCode uses a scripted model on loopback and answers the host's watch and unwatch permission requests once each. Neither test needs an account or an API key.

The [single-process launcher example](prototype/README.md) is available for
development in this checkout.

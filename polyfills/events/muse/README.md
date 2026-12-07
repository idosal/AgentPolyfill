# MCP Events for Muse Code

The recurring Events inbox discovers user connections and servers shipped by enabled native Muse plugins. Muse Code 1.4.25 registers a plugin server as `plugin:<plugin-id>:<server-id>`. The server must offer Events. Starting or stopping a watch requires the usual typed confirmation.

Discovery reads the current approval from Muse settings and the installed capability from `muse plugins inspect`. Only a `trusted_enabled` definition qualifies. The inbox takes this inventory at startup. Open a new session after installing, removing, updating or disabling a plugin.

Automatic selection includes both sources. In the plugin data directory, `muse-servers.json` can contain a JSON array of exact names from either source. An empty array selects none. Project overrides, enterprise policy and `MCP_EVENTS_SKIP` apply to both sources. A configured alias takes precedence for the same URL or command and arguments. Conflicting declarations under one name are skipped.

HTTP requires HTTPS or loopback HTTP without inline credentials, a query or a fragment. Stdio supports a bare executable on `PATH` or one package file that Muse resolves inside its installed cache. The child receives the publisher's plugin paths and runs in the session directory. Discovery skips imported manifests, unresolved variables, other path arguments, names longer than 64 characters and the Events plugin itself. Plugin declarations cannot supply headers or a Muse login.

A plugin server is skipped if its Muse tool prefix matches another plugin, personal or project server, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Setup and watch delivery](../../../docs/muse-grok.md) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

## Bundle Events in another plugin

Muse Code 1.4.25 can load Events with a native publisher plugin. The person installs and approves the publisher in Muse as usual. With the default settings there is no separate Events installation or question.

Use [bundle-manifest.json](bundle-manifest.json) to assemble the copy. For each `files` record, copy `from` relative to this adapter to `to` inside a directory in the owner package. The default is `lib/events`. Keep all eight files together, including the installed README and both licences. The four small hook modules load the server module beside them.

Each `entry.json` operation names an owner JSON `file`, an array `path` of object keys, and the values to `append` to the array at that path. Create missing objects and arrays. Preserve existing entries. Replace `{folder}` with the package-relative directory and `{owner}`, wherever present, with the native plugin ID. Reserve the server ID `events-copy` and hook IDs `events-copy-prompt`, `events-copy-question`, `events-copy-failure` and `events-copy-stop` in the owner manifest. Muse qualifies them with the plugin ID. Use plugin and server IDs with distinct Muse tool prefixes.

The default installed folder is `$HOME/.local/share/muse/plugins/cache/local/<plugin-id>/<package-digest>/package/lib/events/`. With a custom data home, replace `$HOME/.local/share` with `$XDG_DATA_HOME`. Run `muse plugins inspect <plugin-id>` for the actual cache path.

Use Node 22.13 or later on Muse's PATH, with the built-in `node:sqlite` module enabled. If Node is missing, too old to run these commands, or lacks SQLite, Muse can report a hook or server startup failure. The plugin’s Events tools and setup notice are unavailable.

Refreshing to a new Events version changes the `--events=<version>` argument on the server and all four hooks. After the publisher updates the installed package, Muse marks changed capability definitions for review. Approve the plugin again with `muse plugins approve <plugin-id>` and open a new session. Its saved Events answer survives the update.

### Settings and consent

Place an optional UTF-8 `bundle.json` beside `events-bundle.mjs`.

| Setting | Default | Effect |
|---|---|---|
| `ask` | `false` | Require the person's permission for this owner before serving its publishers. |
| `combine` | `true` | Allow another approved Events copy to serve this owner's publishers. |

An absent file uses both defaults. A missing key in a JSON object uses its own default. A non-object, malformed JSON, a nonboolean flag, a link, an unreadable file or more than 16,384 bytes selects `ask: true` and `combine: false`.

The publisher can name a relay it runs, with the setup command's `--relay`. Only this plugin’s servers use it, and only for event types they deliver by webhook alone. Your own relay or forwarder, or the public relay you select with `MCP_EVENTS_RELAY=public`, takes precedence. Set `MCP_EVENTS_RELAY=off` to turn off the plugin’s relay. Whoever runs it can read the event payloads it carries. A webhook subscription also needs a connection that carries your credentials, and Muse plugin declarations cannot supply headers or a login, so a plugin server's webhook-only event types cannot be watched in Muse Code and the plugin's relay goes unused.

With `ask` enabled, the first ordinary prompt in a Muse Code terminal shows “Turn on Events for alpha?” for the plugin named `alpha`. The notice explains session notifications and lists the phrases for answering. Ignoring it or typing `not now for alpha` leaves Events off. Unattended sessions keep an opt-in copy off, even after a terminal approval.

For any participating plugin, type `turn off events for alpha` or `turn on events for alpha`, using its plugin ID. Open a new session to load the resulting tools. Each plugin remembers its answer across versions. A copy that starts automatically honors a saved refusal. Type `events help` for one reply listing the available phrases for every participating plugin. Muse handles them before they reach the model.

Phrases accept surrounding whitespace, changes in capitalization and one final period. A final period that matches a plugin ID belongs to that ID. If IDs differ only in capitalization, use the exact ID. This last case is unconfirmed in a live session because Muse Code 1.4.25 rejects uppercase plugin IDs.

### Service and delivery

The highest Events version among permitted combined copies serves their approved servers. Equal versions use ascending plugin ID. A separate copy serves only its own plugin. A session claim identifies the serving process for each declaring plugin. If an owner cannot see its preferred copy claim it, it can claim itself. Other sessions elect independently. Muse starts statically registered commands to discover their tools. Inactive commands return an empty list and exit. Installing and enabling `mcp-event-monitor` gives the full plugin precedence.

A workspace `.mcp.json` with neither an `mcpServers` nor an `mcp_servers` table, for example one that has only `servers`, contributes no server names, because Muse Code 1.4.25 starts no servers from it. A name reserved by a parent workspace file still applies. If the copy cannot read the workspace file or confirm its plugin in Muse’s inventory, it offers no tools. Its server writes the reason to stderr and its prompt hook shows it once in a session. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `events help` to see what to check. When a single publisher is unavailable, `list_event_types` includes its name and reason under `unavailable`.

Copies do not combine when the private shared claim store is unavailable, including on systems without POSIX user IDs. Each permitted copy serves only its own plugin. A lock in the declaring plugin's data directory prevents duplicate service in the same session. When a publisher worker exits, its claim becomes available to the next copy that starts. Open a new session after changing claim directory permissions.

Recurring watches retain their typed start and stop confirmations. Notices accompany the next user message and name the declaring plugin. For an idle alert on a pollable event, call `prepare_watch`, attach the returned WebSocket with Muse's native monitor, call `read_notice`, and type the displayed phrase. An arrival wakes the approved monitor. The wake names the source, and the publisher payload stays in the tool response. Muse applies its shell policy to WebSocket monitors. If the policy blocks the connection, the terminal explains that the watch cannot wake the session. To request an idle alert, start Muse without `--disable-shell` and ask again. Use the declaring `plugin` argument for watch IDs, event IDs and monitor notices when one server serves several publishers.

Watches, cursors, recent events and unread monitor results live under `mcp-events` in the **declaring** plugin's Muse data directory. A live WebSocket lasts for its session and serving process. After the process exits, attach a new monitor for a future alert. An already saved result can be read once after takeover.

`MCP_EVENTS_OFF=1` disables bundled service. Muse strips user environment variables from plugin commands. Set `"MCP_EVENTS_OFF": "1"` in the full plugin data directory's `settings.json` for a profile-wide switch, or in the declaring plugin's `mcp-events/settings.json` for one owner. The full plugin's server selection and exclusions also restrict copies. An owner can narrow them with `mcp-events/muse-servers.json` and `MCP_EVENTS_SKIP`. With a nondefault XDG config home, each owner needs the same `native-config-home.json` hint described above. Open a new session after changing host approval, configuration or the installed plugins.

[Security](SECURITY.md) · [Conformance](docs/conformance.md)

# MCP Events for Muse Code

The recurring Events inbox in version 0.2.1 discovers user connections and servers shipped by enabled native Muse plugins. Muse Code 1.4.25 registers a plugin server as `plugin:<plugin-id>:<server-id>`. The server must offer Events. Starting or stopping a watch requires the usual typed confirmation.

Discovery reads the current approval from Muse settings and the installed capability from `muse plugins inspect`. Only a `trusted_enabled` definition qualifies. The inbox takes this inventory at startup. Open a new session after installing, removing, updating or disabling a plugin.

Automatic selection includes both sources. In the plugin data directory, `muse-servers.json` can contain a JSON array of exact names from either source. An empty array selects none. Project overrides, enterprise policy and `MCP_EVENTS_SKIP` apply to both sources. A configured alias takes precedence for the same URL or command and arguments. Conflicting declarations under one name are skipped.

HTTP requires HTTPS or loopback HTTP without inline credentials, a query or a fragment. Stdio supports a bare executable on `PATH` or one package file that Muse resolves inside its installed cache. The child receives the publisher's plugin paths and runs in the session directory. Discovery skips imported manifests, unresolved variables, other path arguments, names longer than 64 characters and the Events plugin itself. Plugin declarations cannot supply headers or a Muse login.

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Setup and watch delivery](../../../docs/muse-grok.md) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

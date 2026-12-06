# MCP Skills for Muse Code

Version 0.4.1 lists skills from user connections and enabled native plugins in Muse Code 1.4.25. Each plugin publisher uses Muse's server name, `plugin:<plugin-id>:<server-id>`. The catalog contains metadata. Opening a publisher guide or reference uses the existing approval and content verification rules.

With automatic selection, an approved plugin server appears on the next native catalog refresh. To restrict the list, put exact server names in the JSON array in `muse-servers.json` in the reader's plugin data directory. An empty array selects none. The reader checks availability again before connecting. A disabled or removed publisher's entries disappear at the next refresh.

The reader uses Muse's `trusted_enabled` decision for the installed definition. It skips its own plugin, project overrides, managed configurations and ambiguous names. A user connection takes precedence for the same endpoint. HTTP requires a credential-free HTTPS or loopback HTTP URL. Stdio supports a bare executable on `PATH` or a single package file resolved inside Muse's cache. Imported manifests, unresolved variables, other path arguments and server names longer than 64 characters are skipped.

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Setup and guide approval](../../../docs/muse-grok.md) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

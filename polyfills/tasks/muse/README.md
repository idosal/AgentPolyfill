# MCP Tasks for Muse Code

Version 0.1.4 discovers user connections and servers shipped by enabled native plugins in Muse Code 1.4.25. A plugin publisher appears as `plugin:<plugin-id>:<server-id>`. Discovery grants no permission to run a job. To enable specific tools, use their exact names in `sources.json` in the Tasks plugin data directory.

```json
{
  "sources": {},
  "tools": { "plugin:garden:jobs": ["export_report"] }
}
```

Start a new session after changing the allowlist or adding a publisher. The adapter checks the current Muse connection before starting a job and before using its handle. Disabling or removing a publisher retires the handle on its next use. Explicit URL sources and the standalone connector use their existing allowlists.

A plugin server must have a current `trusted_enabled` decision and offer the Tasks extension. Project overrides and enterprise policy apply to discovered connections. An explicit Tasks URL takes precedence over a discovered connection to that endpoint. Between Muse settings and a plugin, the user connection takes precedence for the same endpoint. Conflicting declarations under one name are skipped.

Plugin HTTP servers require HTTPS or loopback HTTP without credentials, a query or a fragment. Stdio supports a bare executable on `PATH` or one file resolved inside the installed package. Imported manifests, unresolved variables, other path arguments, names longer than 64 characters and the Tasks plugin itself are skipped.

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Task lifecycle and settings](../../../docs/muse-grok.md#run-a-task) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

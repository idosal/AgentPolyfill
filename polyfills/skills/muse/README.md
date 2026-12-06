# MCP Skills for Muse Code

Version 0.4.1 lists skills from user connections and enabled native plugins in Muse Code 1.4.25. Each plugin publisher uses Muse's server name, `plugin:<plugin-id>:<server-id>`. The catalog contains metadata. Opening a publisher guide or reference uses the existing approval and content verification rules.

With automatic selection, an approved plugin server appears on the next native catalog refresh. To restrict the list, put exact server names in the JSON array in `muse-servers.json` in the reader's plugin data directory. An empty array selects none. The reader checks availability again before connecting. A disabled or removed publisher's entries disappear at the next refresh.

The reader uses Muse's `trusted_enabled` decision for the installed definition. It skips its own plugin, project overrides, managed configurations and ambiguous names. A user connection takes precedence for the same endpoint. HTTP requires a credential-free HTTPS or loopback HTTP URL. Stdio supports a bare executable on `PATH` or a single package file resolved inside Muse's cache. Imported manifests, unresolved variables, other path arguments and server names longer than 64 characters are skipped.

Plugin servers whose names produce the same Muse tool prefix are skipped, even with a named selection.

If Muse uses a custom configuration directory, the adapter needs its absolute XDG configuration home as a JSON string in `native-config-home.json` in the adapter's plugin data directory.

[Setup and guide approval](../../../docs/muse-grok.md) · [Muse plugin servers](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/)

## Bundle Skills in another plugin

From a checkout, run `node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host muse skills`.
The [manifest](bundle-manifest.json) installs the reader and its two hooks in `lib/skills` and appends their declarations to the owner’s native manifest. Reserve the IDs `skills-copy`, `skills-copy-prompt` and `skills-copy-open`. Use Node 22.13 or later with SQLite on Muse’s PATH.

The newest approved combined copy serves the participating plugins’ own servers. Equal versions use plugin ID order. Set `"combine": false` in `lib/skills/bundle.json` for independent service, or `"ask": true` to require a terminal opt-in. The default starts automatically. Opening a native guide still requires approval for the file read. Each version changes the approved command lines, so approve the updated plugin in Muse and start a new session.

The [installed README](bundle/README.md) gives the controls, data locations and approval details.

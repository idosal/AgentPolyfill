# MCP Server Cards for Muse Code

Install from a checkout of this branch. From the repository root, run

```sh
muse plugins install "$PWD/polyfills/server-cards/codex/plugin"
muse plugins approve mcp-server-cards
```

Muse may warn that the folder has more than one manifest and name the one it selected. That is expected, because the folder also serves Codex, and `.muse-plugin/plugin.json` is the right one.

Start a fresh Muse session in a trusted workspace. Ask which MCP server a known domain publishes and select a remote. Muse shows the endpoint, headers and a quoted `muse mcp add` command. Review and run that command yourself. Supply credentials through Muse. Remove a connection with `muse mcp remove <name>` and remove the plugin with `muse plugins remove mcp-server-cards`.

This plugin reads published Server Cards via a domain’s AI Catalog.

The bundle lives beside the Codex bundle and has its own Muse manifest. Development uses `npm ci` in the matching Codex folder and `npm test` here. See the [host setup and evidence](../../../docs/muse-grok.md), [conformance notes](docs/conformance.md) and [security model](SECURITY.md).

## Bundle Server Cards in another plugin

From the AgentPolyfill checkout, give the setup command your Muse Code plugin
folder and an origin that publishes cards. Repeat `--origin` for each site.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from . --plugin /path/to/plugin --host muse server-cards --origin https://docs.example.com
```

Muse loads the `cards-copy` server and `cards-copy-prompt` hook after you install
and approve the plugin. Keep the files in [the manifest](bundle-manifest.json)
together. The default folder is `lib/server-cards`. Its `bundle.json` accepts up
to 64 HTTPS origins, or HTTP on loopback. An empty or invalid list contributes
no origins. The one read-only tool, `cards_discover_mcp_servers`, describes
cards on those origins and prints add commands for compatible remotes.

The newest approved copy serves the combined origins, breaking version ties by
plugin ID. Set `"combine": false` to keep your plugin separate or `"ask": true`
to require a terminal choice before serving. Type `cards help` in Muse for
the per-plugin controls. The [installed README](bundle/README.md) gives the
state paths, Node requirement and global off switch.

Muse Code 1.4.25 lists the Cards and Events tools together in a fresh session.
The Cards preference phrases have yet to be confirmed in a live terminal session.

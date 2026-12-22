# ARD domain discovery for Muse Code

Install from a checkout of this branch. From the repository root, run

```sh
muse plugins install "$PWD/polyfills/ard/codex/plugin"
muse plugins approve ard-discovery
```

Muse may warn that the folder has more than one manifest and name the one it selected. That is expected, because the folder also serves Codex, and `.muse-plugin/plugin.json` is the right one.

Start a fresh Muse session in a trusted workspace. Ask which MCP server a known domain publishes and select a remote. Muse shows the endpoint, headers and a quoted `muse mcp add` command. Review and run that command yourself. Supply credentials through Muse. Remove a connection with `muse mcp remove <name>` and remove the plugin with `muse plugins remove ard-discovery`.

This plugin reads a known domain’s ARD v1.0 directory and ARD page links alongside the AI Catalog. Registry search is outside this adapter’s scope.

The bundle lives beside the Codex bundle and has its own Muse manifest. Development uses `npm ci` in the matching Codex folder and `npm test` here. See the [host setup and evidence](../../../docs/muse-grok.md), [conformance notes](docs/conformance.md) and [security model](SECURITY.md).

## Bundle ARD in another plugin

From the repository root, run the following with your plugin path and the origin it publishes.

```sh
node examples/plugin-with-polyfill/add-polyfill.cjs --from "$PWD" --plugin /path/to/plugin --host muse ard --origin https://example.com
```

The command copies the files in [bundle-manifest.json](bundle-manifest.json) into `lib/ard` and appends the `ard-copy` stdio server and `ard-copy-prompt` hook to the native manifest. Both use Node 22.13 or later with SQLite. Their `--ard=<version>` argument changes on update, so Muse asks the person to approve the changed capabilities.

List up to 64 HTTPS origins in `lib/ard/bundle.json`. HTTP is also allowed on loopback. An empty or invalid list contributes no origins. The default is `"ask": false`. Set it to `true` to ask once in a terminal session. The newest eligible copy serves the combined lists, with ties decided by plugin ID. Set `"combine": false` to keep this plugin’s list separate.

The copy offers `ard_copy_discover`. Registry search is unavailable on Muse Code. Type `ard help` for per-plugin controls. See the [installed copy’s README](bundle/README.md).

Muse Code 1.4.25 lists ARD and Events together and gives the full ARD plugin precedence. With ARD as the plugin’s only copy, its terminal shows the setup notice and accepts the help, decline, turn-on and turn-off phrases.

When the copy cannot confirm its plugin or read the workspace server settings, the prompt hook explains why it is inactive. Type `ard help` to see the reason.

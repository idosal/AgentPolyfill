# A plugin that brings a polyfill with it

An example Pi package whose MCP server would use MCP Events. The package
names `events` in its manifest. At the next startup with a dialog, Pi asks
once whether to install AgentPolyfill. Install adds Apps, Events, Skills,
Server Cards and Tasks together. Pi reloads them in the same session when
idle. The [guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)
explains how a plugin can bring a polyfill with it.

## Set your own plugin up

Copy [offer-polyfill.ts](offer-polyfill.ts) beside your package's
[package.json](package.json). Add these entries to the manifest, keeping
the extensions your package already lists.

```json
{
  "pi": { "extensions": ["./offer-polyfill.ts"] },
  "agentPolyfill": ["events"]
}
```

If this is your first explicit Pi resource list, keep the resources Pi
currently discovers under `extensions/`, `skills/`, `prompts/` and
`themes/` by listing them under the corresponding `pi` keys. If your
package uses a publication allowlist, include the copied file in it.

Name the forms your server uses in `agentPolyfill`. Pi supports `apps`,
`events`, `skills`, `server-cards` and `tasks` in this bundle. ARD needs a
separate install from a clone. The drop-in needs no build or dependencies.

## Try it

From the root of a clone, start Pi with the example loaded.

```sh
pi -e ./examples/plugin-with-polyfill/pi
```

When the bundle is missing, the startup dialog names the asking package,
the forms it wants and the publisher. **Not now** is selected first.
Pi finishes starting while the question is open.

- **Install** runs the Pi package installer. When the session is idle, the
  module runs its registered reload command. If Pi is busy or the reload
  fails, a notice gives `/reload`.
- **Not now** or dismissing the dialog leaves the package uninstalled. A
  notice gives the terminal command below. After installing, type
  `/reload` in the Pi terminal or restart the RPC client.
- The dialog and notices stay out of the conversation. The module records
  each requested form it asked about in `agent-polyfill/offered.json` in
  Pi's agent directory. Packages that copy the module share this history.
  A later startup can still ask about a newly requested form.
- The module checks configured packages, including filtered packages, and
  extension paths. A local install or a mirror with the same package
  identity counts. If any of the five forms is already installed, even
  turned off, the module skips the whole bundle to avoid a second copy.
  To add individual forms alongside that copy, install them from a clone.
- The module needs the Node.js Pi CLI and a readable package inventory.
  An unresolved package path, an unidentifiable package or a listing
  error leaves the decision for a later startup. Copies with both their
  package identity and entry point renamed can be indistinguishable from
  unrelated extensions.
- Print and JSON runs skip the dialog and record nothing. RPC reports a
  dialog even when its client is unattended. An RPC client must present
  the question to a person. An unanswered dialog defers other offers
  sharing that Pi agent directory until it closes.

To install by hand, run this in a terminal.

```sh
pi install git:github.com/idosal/AgentPolyfill
```

Then type `/reload` in the Pi terminal or restart the RPC client. A failed
install gives the same steps.

## Tests

From the root of a clone, run the package's tests with its pinned Pi CLI.

```sh
npm ci --prefix examples/plugin-with-polyfill/pi
npm test --prefix examples/plugin-with-polyfill/pi
```

With Pi already available, `PI_TEST_CLI` can name its absolute
`dist/bundle/cli.js` path instead. The RPC tests use temporary Pi homes,
a scripted model and a local package. Checked with Pi 1.6.0 and
Node.js 22.23.1 on macOS.

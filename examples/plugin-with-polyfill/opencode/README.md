# A plugin that brings a polyfill with it

An example OpenCode plugin whose MCP server would use MCP Events. If the
polyfill is missing, the local terminal asks once whether to install it.
Install adds the polyfill to OpenCode's global configuration. The
[guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)
explains why the choice belongs to the person who installs your plugin.

## Set your own plugin up

Copy one file beside your plugin's `package.json` and add two entries to
the manifest.

| File | What it holds |
| --- | --- |
| [`offer-polyfill.mjs`](offer-polyfill.mjs) | The terminal module. Copy it as it is and include it in your published package. |
| [`package.json`](package.json) | A top-level `"agentPolyfill": ["mcp-events"]` array and an `exports["./tui"]` entry pointing to `"./offer-polyfill.mjs"`. |

Keep your server entry under `exports["."]`. If you only have `main`, use
its value for `"."` when adding `exports`. The example's [server.js](server.js)
is its own server part. Your plugin uses its own.

If you already export a terminal part, keep its entry and call the module
inside its `setup(context)` function. Adjust the import path if needed.

```js
import { offerPolyfills } from './offer-polyfill.mjs'

// Inside setup(context)
void offerPolyfills(context)
```

The array is the only place you name the polyfills your plugin wants.
It accepts `mcp-events`, `mcp-skills`, `mcp-files-opencode`, `mcp-server-cards` and
`ard-discovery`. Tasks needs a clone. Apps has no OpenCode package.
The module needs no build step or additional dependencies.

## Try it

In a project's `opencode.json`, add the absolute path of this example to
`plugins`. For example, with the clone at `/work/AgentPolyfill`:

```json
{
  "plugins": ["/work/AgentPolyfill/examples/plugin-with-polyfill/opencode"]
}
```

Run `opencode` in the project. The terminal opens one selection dialog for
all missing polyfills. It names your plugin, the polyfills and their publisher.
Nothing goes into the conversation.

- **Not now** is selected first. Enter or Escape installs nothing. A toast
  gives the exact command for each polyfill.
- **Install** runs one `opencode plugin add` per missing polyfill. OpenCode
  watches its configuration. If a plugin has not loaded yet, the module
  requests a configuration reload and checks the running server again. A
  toast reports which plugins loaded and which need the project reopened.
  An install failure gives the command to try by hand.

For Events, the command is

```sh
opencode plugin add 'github:idosal/AgentPolyfill#main::path:polyfills/events/opencode/plugin'
```

The terminal remembers each choice, including a dismissal or an Install
answer followed by a failure, in the asking plugin's store. It also remembers
copies it identifies in the inventory, so removing one does not trigger
another offer. It checks the current project and its inherited configuration.
A matching plugin ID from another source counts, even when turned off. An
incomplete listing or an unidentified configured source leaves the question
for another terminal session.

Desktop, unattended runs and remote workspaces have no offer. Starting the
terminal with `--server` also skips it, including loopback connections.
Adding a plugin from GitHub requires access to the repository.

## Tests

```sh
node --test examples/plugin-with-polyfill/opencode/test/offer-polyfill.test.mjs
```

The tests use the terminal dialog, storage, client and process interfaces.
Checked in OpenCode 2.4.1 on macOS with Node.js 22. OpenCode 1.2.10 uses
an older plugin API.

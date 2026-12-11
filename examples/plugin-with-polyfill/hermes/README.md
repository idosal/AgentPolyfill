# A plugin that brings a polyfill with it

An example Hermes Agent plugin whose MCP server would use MCP Events. It
names `mcp-events` in its manifest and loads even if Events is missing.
On the first turn with a person in a local session, a tool can open Hermes's
own picker to offer the missing polyfill. The person can also open the picker
with a slash command. [Guide for plugin authors](https://agentpolyfill.com/guide/plugin-authors)

## Set your own plugin up

Copy [_offer_polyfill.py](_offer_polyfill.py) beside your plugin's
[__init__.py](__init__.py). Add the import and call to your existing entry point.

```python
from ._offer_polyfill import offer_polyfills

def register(ctx):
    offer_polyfills(ctx)
```

Append these entries to [plugin.yaml](plugin.yaml), keeping your existing entries.

```yaml
requires_plugins: [mcp-events]
provides_tools: [offer_polyfill]
provides_hooks: [pre_llm_call, pre_tool_call]
```

Name your polyfills only in `requires_plugins`. Hermes treats these dependencies
as advisory. The helper registers `/<your-plugin-name>-polyfills` in Python.
Hermes has no manifest key for slash commands. The helper needs no build or
additional Python packages.

| Plugin id | Directory under `polyfills/` |
| --- | --- |
| `mcp-events` | `events` |
| `mcp-skills` | `skills` |
| `mcp-server-cards` | `server-cards` |
| `mcp-tasks` | `tasks` |
| `mcp-files` | `files` |
| `ard-discovery` | `ard` |

Hermes has no Apps polyfill in this repository. Other advisory dependencies
stay out of the offer.

## Try it

From the root of a clone, copy the example to a new plugin directory in your
Hermes profile and enable it.

```sh
mkdir -p "${HERMES_HOME:-$HOME/.hermes}/plugins"
cp -R examples/plugin-with-polyfill/hermes "${HERMES_HOME:-$HOME/.hermes}/plugins/example-with-polyfill"
hermes plugins enable example-with-polyfill
```

Start a local Hermes session and send a message, or type
`/example-with-polyfill-polyfills` before sending one.

> example-with-polyfill works with mcp-events from AgentPolyfill
> (github.com/idosal/AgentPolyfill, an independent community project). Install it?

- **Not now** is first. Choosing it or dismissing the picker leaves Events
  uninstalled and gives the terminal command below.
- **Install** runs the Hermes installer for the plugins in the question.
  Hooks become active on load. Tools and prompt sections appear in the next
  session. If the current process cannot load the plugin, the notice gives
  `hermes gateway restart`.
- The automatic offer adds one line to the model's first turn. The model has
  to call `offer_polyfill`. The tool opens the native question picker and
  returns the result of the operation. A notice uses the current conversation
  where Hermes supports posting. The tool result also includes the notice.
  Hermes's approval card puts **Allow
  once** first and fixes that order. The question picker accepts **Install**
  only for the names shown. A saved **Always allow** cannot answer it.
- The slash command needs no model call. Its reply appears as command output.
  It also works if another plugin owns the `offer_polyfill` tool name.
- Several missing plugins share one question. The helper checks loaded plugins,
  `hermes plugins list --json`, and the profile's plugin directories. An exact
  name from any source counts, including a disabled copy. An unreadable
  inventory leaves the offer for another session.
- The asking plugin remembers answers, dismissals and existing copies in
  its own profile state. Removing a polyfill later leaves that record in place.
  Failure after **Install** also leaves it in place.
- The offer needs an in-process plugin and a local interactive viewer.
  Headless runs, delegated work, `--yolo`, `/yolo`, `hermes -z` and
  `approvals.mode: off` skip the question. A client that advertises picker
  support must present it to a person. The tool leaves an undelivered or
  expired question for later. For a slash command, Hermes returns the same
  empty answer for dismissal and timeout while the viewer stays connected.

To install Events by hand, run this in a terminal.

```sh
hermes plugins install idosal/AgentPolyfill/polyfills/events/hermes/plugin --enable
```

The helper runs this command without a terminal. If Hermes requires an answer
to its installation security warning, the person must run the command and
answer the warning there. A partial install that left a disabled copy gives
the `hermes plugins enable` command for that copy.

Events and Skills need Node.js 20 or later on the gateway. They use the
eligible servers in the profile's `mcp_servers`; `settings.servers` on the
plugin's entry in `config.yaml` limits them to the servers it names. Events
also needs `allow_gateway_injection: true` on its plugin entry to wake a
session. Tasks needs Node.js 22 and the injection grant for notifications.
[Hermes setup](https://agentpolyfill.com/guide/getting-started#hermes-agent)
and [Tasks setup](https://agentpolyfill.com/guide/tasks#hermes)

## Tests

```sh
python3 -m unittest discover -s examples/plugin-with-polyfill/hermes/test
hermes plugins validate examples/plugin-with-polyfill/hermes --json
```

With `HERMES_PYTHON` and `HERMES_SRC` pointing to an installed Hermes
runtime and its source, run the gateway checks against a local scripted model.

```sh
python3 examples/plugin-with-polyfill/hermes/test/gateway.py
```

Checked with Hermes Agent 0.23.6 on macOS. Desktop, Windows and Hermes 0.23.4 remain unconfirmed.
The picker and approval-mode checks use internal Hermes interfaces. The validator reports these imports as a warning.

# One launcher per publisher

This development example uses one stdio process for Tasks and Files. The
publisher builds a static catalog once, so listing tools imports neither
runtime. A call loads the family it belongs to. Simultaneous calls share the
load, and an import failure can be retried on the next request. A failed
operation is never replayed.

Run from the repository root with Node 22.18+ and the development dependencies
for Tasks, Files and Events installed.

```sh
node --test examples/plugin-with-polyfill/test/launcher.test.mjs
node examples/plugin-with-polyfill/prototype/report.mjs --catalog > /tmp/report-tools.json
node examples/plugin-with-polyfill/prototype/report.mjs /tmp/report-tools.json
```

The last command starts a local stdio server for a Codex MCP client. It uses
only the report fixture, keeps state in a temporary directory, and grants
no external download origins. Use a catalog generated from this checkout.

For an installed Codex plugin, see [the shared Tasks and Files launcher](../README.md#share-one-codex-launcher-for-tasks-and-files).
The installer defaults to separate helpers. This example omits marketplace
election and cross-publisher state. A single process cannot isolate credentials
between mutually untrusted modules. Use it only within one trust boundary.

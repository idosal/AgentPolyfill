# Bundled Events in Muse Code

Muse Code 1.4.25 on macOS supports native plugin MCP servers, typed prompt hooks and attached WebSocket monitors. A bundle registers one stdio server and three hooks. Bundled service needs Node 22.13 or later with built-in SQLite and writable local plugin data. Combining also requires a private POSIX claim store.

| Behavior | Contract |
|---|---|
| Scope | Only approved publisher declarations from permitted, enabled bundling plugins qualify. A user alias takes precedence. |
| Choice | A saved off excludes the plugin from separate and combined service. With no answer, automatic copies can serve and opt-in copies stay off. Only an opt-in copy shows a startup notice. The terminal handles the on and off phrases for either kind. |
| Election | The shared Events coordinator orders eligible versions and owner IDs and atomically claims each owner within a Muse session UUID. A missing peer claim permits a bounded fallback to the owner's own copy. Without the store, each permitted copy serves its own plugin. A worker exit releases that owner's claim. |
| State | The declaring plugin owns its subscriptions, cursors, stored events and unread one-shot result across changes of serving copy. |
| Delivery | The recurring inbox advances at the next user prompt. A confirmed, attached one-shot monitor can wake an idle session for a pollable event. Each delivery identifies the publisher. |
| Full plugin | On a fresh host load an enabled full plugin suppresses every copy. The full inbox can serve approved plugin declarations. |

Muse fixes a session's tool catalog when loading the plugins. An installation, approval or election change needs a new session. Muse may start an inactive command to initialize and list its tools. There is no conditional manifest registration or plugin question dialog.

The version preference requires mutually visible packages and a preferred copy that claims its owners within the startup wait. With differing inventories or a late launch, more than one copy can serve disjoint sets of owners. An owner must be able to verify its own package, settings, approval and session. A copy cannot establish permission from an unreadable host profile. Process failure ends an in-flight monitor attachment. A replacement can recover stored results and resume recurring watches.

[Shared settings, election and claim guarantees](../../core/src/bundle/README.md)

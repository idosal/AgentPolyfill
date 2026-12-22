# mcp-tasks core

The client side of MCP Tasks (SEP-2663, `io.modelcontextprotocol/tasks`, the
ext-tasks specification at revision 2026-07-28), shared by the Tasks polyfills.
Each host adapter bundles the client code it needs. The [Tasks guide](../../../site/guide/tasks.md)
lists the supported hosts and explains how each one collects approval and task input.

| File | What it is |
|---|---|
| `src/connection.ts` | A connection of the polyfill's own to one server, on revision 2026-07-28, declaring the extension on every request. `tools/call` and `tasks/*` are framed here, because MCP SDK 2.4.0 rejects a task result; over Streamable HTTP they carry `Mcp-Name: <taskId>`. |
| `src/catalog.ts` | Per-connection Tasks and Files tool lists. Overlapping reads share work. A positive server TTL is capped at 30 seconds. Change notifications invalidate the list. Approval always triggers a fresh comparison of the selected definition. |
| `src/protocol.ts` | The wire shapes, and the checks made on everything a server sends. |
| `src/subscriptions.ts` | Requests status for one task per `subscriptions/listen` stream. Checks the acknowledgement, subscription ID and task ID. Each connection allows up to 32 streams and waits up to five seconds for an acknowledgement. Other tasks use polling. |
| `src/runner.ts` | Applies notifications and poll results to the same task record. Announces completion, expiry, disappearance or a new question once. Restores ordinary polling if the stream ends. |
| `src/store.ts` | Each session's tasks on disk, private to the user. Every change is made to what the file holds at that moment, with other processes kept out. |
| `src/owner.ts` | Which process follows a session, which one is waking it, and which one is writing its file. A claim ends with the process that holds it. |
| `src/headers-helper.ts` | A server's `http_headers_helper`, run as Codex runs it. |
| `src/untrusted.ts` | How server text is shown, and secrets taken out of logs and answers. |
| `docs/client-rules.md` | Every MUST, SHOULD and MAY the extension puts on a client, with ids. |

Its tests run in the Codex form (`../codex/test/core-test.ts` and the rest).

## Options a bundled copy passes

Pass an `Identity` from `src/app.ts` as `AppOptions.identity`. Its fields are optional.

- `displayName` names the sender in wake lines, instructions and approval questions. It also prefixes outgoing request IDs. The default is `mcp-tasks`.
- `toolNames` maps local names such as `get_task_result` to the names the host shows. Unmapped tools keep their names. `app.tools()`, `app.call()` and the text they return use these names. If the host adds its own prefix, register the local name with the host and forward its call under the mapped name.
- `storeBase` overrides `AppOptions.base`. Combining copies use the same Tasks directory in the host's state folder, whoever leads. A copy with `combine: false` uses its own owner's Tasks directory. Give both a separate base from the full polyfill.
- `sessionsFolder` and `storeFile` default to `threads` and `tasks.json`. The path is `<storeBase>/<sessionsFolder>/<session>/<storeFile>`. Leaders sharing a store use the same layout so a successor can open a task by its existing handle.

Pass the owner's declared servers as `AppOptions.table`. The core discovers servers only from that table. For a group, `mergeServerTables([{ owner, table }, …])` in `src/upstream.ts` returns `{ table, sourceOf }`. Unique names keep their spelling. Repeated names, including skipped declarations, appear as `<owner>/<name>`. Use `sourceOf(presentedName)` for the original `{ owner, name }`. If two declarations would still have the same presented name, the helper throws.

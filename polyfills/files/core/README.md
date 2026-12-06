# mcp-files core

The download side of the **experimental** MCP Files extension
(`io.modelcontextprotocol/files`), shared by the Files polyfills. Each host's form
bundles it into its own folder: [Codex](../codex/README.md) and [Pi](../pi/README.md).

| File | What it is |
|---|---|
| `src/app.ts` | The plugin's tools: which servers offer the extension, what a tool takes, and calling one with the files it returns saved. |
| `src/connection.ts` | A connection of the polyfill's own to one server, on revision 2026-07-28, declaring `download` on every request. |
| `src/targets.ts` | What a server says about a file, checked against the extension's rules, and the request it leads to. |
| `src/addresses.ts` | Which addresses a download may connect to. |
| `src/download.ts` | The transfer, the checks on size and digest, and the limits. |
| `src/names.ts` | A file's name on disk, made from the server's. |
| `src/settings.ts` | The settings a person gives, the log, and which values are secret. |
| `src/schema.ts` | Leaving file arguments out of a tool's schema. |
| `docs/client-rules.md` | Every rule the extension puts on a client that downloads, with ids. |

How server text is cleaned and shown, how secrets are taken out, and how a server's
headers are put together come from the Tasks polyfill's [core](../../tasks/core).

Its tests run in the Codex form (`../codex/test/rules-test.ts` and the rest).

## Options a bundled copy passes

Pass an `identity` of type `Identity` to `new FilesApp` alongside the copy's
`table`. The app lists and calls servers from that table alone. An adapter
that reads the Files environment settings can instead spread
`...settings(env, identity)` into the app options to use the same names and paths.

| Field | What it names |
|---|---|
| `displayName` | The copy in instructions, questions and answers, for example “the Files copy in acme-deploys”. The default is `mcp-files`. |
| `stateBase` | The copy's own directory in the host's state folder. It supplies the location for the log and downloads. An explicit `log` callback or `downloads` path takes precedence for that output. |
| `logBaseName` | The log name before `.log`, for example `acme-files`. The default is `mcp-files`. |
| `downloadsFolder` | The directory under `stateBase` for saved files. The default is `downloads`. |
| `fallbackFileName` | The name for a download whose server supplied no usable name. The default is `file`. |
| `toolNames` | The public tool names, also used in descriptions and instructions. The defaults for `list`, `describe` and `call` are `list_file_servers`, `describe_file_tool` and `call_file_tool`. |
| `redactedResourceUri` | The URI shown in place of a hidden embedded resource address. The default is `urn:mcp-files:address-left-out` for the full polyfill. A copy with a different display name gets a URI containing its encoded name. |

For a combined copy, import `mergeServerTables` from `src/app.ts` and pass it
an array of `{ owner, table }` members. Pass the returned `table` to the app.
Unique names keep their spelling. Names declared by multiple members become
`<owner>/<name>`, including skipped servers. `sourceOf(presented)` returns
`{ owner, name }` or `undefined` for an unknown name. If two entries would still
have the same presented name, the helper throws before returning a table.

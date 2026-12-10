# mcp-files core

The **experimental** MCP Files extension
(`io.modelcontextprotocol/files`), shared by the Files polyfills. All seven host adapters bundle this client.

| File | What it is |
|---|---|
| `src/app.ts` | The plugin's tools: which servers offer the extension, what a tool takes, and calling one with the files it returns saved. |
| `src/connection.ts` | A connection of the polyfill's own to one server, on revision 2026-07-28, declaring `upload` and `download` throughout each logical call. |
| `src/targets.ts` | What a server says about a file, checked against the extension's rules, and the request it leads to. |
| `src/addresses.ts` | Which socket addresses a transfer may connect to. |
| `src/download.ts` | Download limits, integrity checks and private storage. |
| `src/upload.ts` | Local file inspection, approved reads, metadata, inline encoding and out-of-band transfer. |
| `src/names.ts` | A file's name on disk, made from the server's. |
| `src/settings.ts` | The settings a person gives, the log, and which values are secret. |
| `src/schema.ts` | Mapping file arguments to local paths, including array items and disjoint alternatives. |
| `docs/client-rules.md` | The client rules for uploads and downloads. |

How server text is cleaned and shown, how secrets are taken out, and how a server's
headers are put together come from the Tasks polyfill's [core](../../tasks/core).

Its tests run in the Codex form (`../codex/test/rules-test.ts` and the rest).

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops.

A local inspection error can reveal whether a path exists, its kind or a size bound, even when the host cannot show a question.

A separately approved call without a local file can return publisher text containing an earlier file’s contents or a storage credential that has left the session’s bounded redaction history.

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

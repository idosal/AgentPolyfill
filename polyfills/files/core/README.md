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

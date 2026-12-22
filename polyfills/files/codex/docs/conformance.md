# Files client conformance, in Codex

File tool approval, download origin restrictions and integrity checks apply to plugin servers and personal servers alike.

How this client (mcp-files for Codex, 0.1.4) stands against the File Uploads and Downloads
extension, **Experimental**, at commit `8a859b8` of
`modelcontextprotocol/experimental-ext-file-uploads`. The rules, with their ids and where
each is written, are in [`../../core/docs/client-rules.md`](../../core/docs/client-rules.md).

**Result:** 40 rules for a client that downloads.

- **Met:** 38.
- **Met by design:** A2, with no test of its own.
- **Not used:** D3, a MAY.

The optional `test/interop/pdf-tools-interop.ts` suite exercises an installed copy against
[PDF Tools](https://github.com/Open-Document-Alliance/PDF-Tools) at commit `c412286`: its own
MCP server, its side of the extension and its in-memory file store, over HTTP on loopback. Its
files are `url` targets with a size and a digest. `path` targets, `include` credentials and
target headers are covered only by this project's own test server.

**Upstream suite:** it has no Files scenarios. A set is proposed in
[experimental-ext-file-uploads#16](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/pull/16),
and hasn't been run.

Tests:

- `test/upload-test.ts` covers local file selection, descriptors, multipart requests and invalid targets. The shared flow tests cover both forms of an upload request, metadata rejection, retries, refusals and tools that return downloads after an upload.
- `test/rules-test.ts`: the shared client's rules one by one, against a local file server.
- `test/flow-test.ts`: the helper as Codex runs it, against `test/fixture-files-server.mjs`,
  over HTTP and stdio.
- `test/plugin-test.ts`: the committed bundle, the manifests, `.mcp.json`.

| Rule | Level | How it is met | Test |
|---|---|---|---|
| K0 | MUST (derived) | A server is used only on revision 2026-07-28 or later (`offerOf`). | rules "K0…"; flow "K0, K2, K3…" |
| K1 | MUST | The connection declares `upload` and `download`, on `server/discover`, `tools/list` and `tools/call`. | flow "a file is saved…" |
| K2 | MUST NOT | A server that doesn't advertise the extension is left alone, and named with the reason. | flow "K0, K2, K3…" |
| K3 | SHOULD NOT | So is one that advertises any `revision`: this client knows the initial one. | rules "K0…"; flow "K0, K2, K3…" |
| K4 | MUST | Other settings are ignored. | rules "K0…" |
| K5 | MUST NOT | `_meta` never reaches Codex. Where a server repeats one in its answer or a file's name, its address, query, signature and header values are taken out too. The answer of a result that lists more files than are read is left out. | rules "K5, X1…"; flow "K5, X1…" |
| K6 | SHOULD NOT | File arguments are presented as local path handles. Ambiguous and unsupported shapes are refused. | rules “K6”; upload tests |
| K7 | MUST NOT | A call with a file written by hand in an argument that takes one isn't made. | rules "K7…"; flow "K6, K7…" |
| D1 | MUST (derived) | One `GET`, with the target's headers. | rules "D1…" |
| D2 | MUST (derived) | Only `200`: this client sends no range request. | rules "D2…" |
| D3 | MAY | Not used. | |
| D4 | MUST | Both checked on the decoded bytes, in a temporary file. The file gets its name only after that, and a file that fails is deleted. | rules "D4, D5…"; flow "D13…"; the model |
| D5 | MUST | The transfer stops at the first byte past `size`. | rules "D4, D5…" |
| D6 | MUST | The name is reduced to a plain one, the type is shown only if it looks like one, and neither is trusted. Codex is told all of it is the server's data. | rules "D6, D7…" |
| D7 | MUST NOT | Only a base name is used, without controls, hidden characters, a leading dot or a name Windows reserves. | rules "D6, D7…" |
| D8 | MUST | Each call gets a new folder of its own in `$CODEX_HOME/mcp-files/downloads`, readable only by you. `MCP_FILES_DIR` is your choice of another place. | flow "a file is saved…", "the person chooses…" |
| D9 | MUST NOT | A file is given a name only if nothing has it. Two files of one name are numbered. | rules "D9…"; the model |
| D10 | MUST NOT | Files are written with mode 0600. | rules "D1…" |
| D11 | SHOULD NOT | An expired address isn't asked. | rules "D11…" |
| D12 | SHOULD | Files are fetched before the tool's result goes back to Codex. | flow "a file is saved…" |
| D13 | MUST NOT | One `tools/call` per answer of yours, whatever happens to it or its files. A redirect isn't followed, and the request can't be sent again by Node's HTTP client (which does so for a 421). | flow "D13…" (two tests); rules "an answer that says only…"; the model |
| T1 | MUST | `readTarget` | rules "T1…"; flow "several files…" |
| T2 | MUST | `readTarget`, `requestFor`. Loopback `http` only for an origin in `MCP_FILES_ORIGINS`. | rules "T2…" |
| T3 | MUST | `readTarget` | rules "T3…" |
| T4 | MUST | `readTarget` | rules "T4…" |
| T5 | MUST | Reported as a refusal. No authorization code runs on a file's address. | rules "D2, T5, T6…" |
| T6 | MUST | Reported. Nothing is asked of the place it points to. | rules "D2, T5, T6…" |
| T7 | MUST | `requestFor` | rules "T7…"; flow "T7…" |
| C1 | MUST | The `Authorization` header your configuration gives for that server, and no other header of it. | rules "C1, C2, C3…"; flow "a file is saved…", "C1…" |
| C2 | MUST NOT | Nothing is attached. The request has no cookies, no client certificate, and a connection of its own. | rules "C1, C2, C3…", "D1…"; flow "C2…" |
| C3 | MUST | Compared with the MCP address: this client does no authorization, so it learns no canonical URI. | rules "C1, C2, C3…" |
| A1 | MUST | The address is checked after the name is resolved, in the lookup the socket uses, so it can't change in between. Where plain `http` is allowed for being on this computer, it has to be a loopback one. | rules "A1…" (four tests); flow "A1…" |
| A2 | MUST | No proxy is used for a file, so the check in A1 is on the address reached. | by design |
| P1 | MUST (derived) | `requestFor` | rules "P1, P3…" |
| P2 | MUST (derived) | A redirect is followed while the connection is opened, within the server's own origin. Every call then goes to where it led, so a result has one address. | flow "P2…"; rules "an answer that says only…" |
| P3 | MUST | `requestFor` | rules "P1, P3…" |
| X1 | MUST | The log says how many files a tool returned and how many were saved. Failures are described in the plugin's own words. | flow "K5, X1…" |
| X2 | SHOULD | `MCP_FILES_ORIGINS` | rules "X2…"; flow "A1…" |
| X3 | SHOULD | 256 MB for one result's files together, and what arrived of those that fail their check. `MCP_FILES_MAX_MB` changes it. | rules "X3, X4…", "X3…"; flow "the person chooses…" |
| X4 | SHOULD | 10 files, 10 minutes for all of them, and 30 seconds with nothing sent. | rules "X3, X4…", "a transfer that breaks off…" |

"The model" is [`../../model/DownloadSave.tla`](../../model/DownloadSave.tla), checked with
Everystate, with traces of the shared download code.

## Beyond the rules: the contract's own checks

| What | Test |
|---|---|
| Anything but a yes sends nothing; nor does a call with nobody to ask | flow "anything but a yes…" |
| The question shows the arguments exactly as sent; a secret of yours isn't sent | flow "the question shows…" |
| A cancelled call stops, asks nothing, and leaves no part of a file | flow "cancelling the call…"; rules "a transfer that breaks off…"; the model |
| A server that was off is found once it runs; one that is slow holds up no other, and its process ends | flow "a server that was not running yet…", "a server that is slow to answer…" |
| A local server isn't started without a variable it takes from your environment, and is started once | flow "a local server that takes a variable…", "a local server is started once…" |
| What the question shows of an argument leaves nothing unseen | rules "what is shown…"; flow "the question shows…" |
| Stand-down at `initialize`, on `server/discover` and on a call; a call you approved is finished; `MCP_FILES_OFF=1` | flow "stand-down…" (two tests) |
| An installed copy of the plugin saves a file, where Node doesn't detect ES modules | plugin "an installed copy…" |
| Codex's `enabled`, `enabled_tools` and `disabled_tools` are honoured | flow "K0, K2, K3…" |
| The plugin doesn't connect to itself | flow "the plugin never connects to itself…" |

## Plugin HTTP servers

On Codex 0.172.0, a verified plugin Streamable HTTP declaration uses the
same credential variables and static headers as a personal server. Servers
requiring Codex-held sign-ins are skipped. File approval and download limits apply to both sources.

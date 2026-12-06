# Files client conformance for Hermes

mcp-files 0.2.0 uses the [shared Files client](../../core) for the experimental
File Uploads and Downloads extension at commit `8a859b8`. The [client rules](../../core/docs/client-rules.md)
and the [clause table](../../codex/docs/conformance.md) describe the protocol.
Hermes 0.23.6 supports installed portable package servers through the same
session and chooser as profile servers.

## Hermes integration

- Under K1, C1, D10 and K5 the tool is called once, the file is saved privately, and neither its address nor your credential reaches the answer.
- The question shows the server, the tool, its arguments and the folder, without a secret from the configuration.
- "Do not call it", or no answer from the chooser, calls nothing.
- A long question comes in parts, only the last offers to call, and "Do not call it" on an earlier part calls nothing.
- Each session has a connection of its own.
- Profile and portable plugin servers use the intersection of file and loaded grants. An absent list imposes no limit, an empty list grants none, and either skip list excludes a server.
- Servers with tool filters or cost settings are left to Hermes with a reason. Malformed commands and arguments are refused.
- A server taken off the list isn't called, even after a yes.
- The plugin reads its settings, including `dir`, from its profile entry.
- Typed final yes on an earlier page makes zero upstream calls.
- Each call reaches the endpoint from its own snapshot when two entries share a name.
- Numeric off flags and Hermes pre-spawn rejections appear with a reason.
- A new session ID on the same route retires the previous helper. A missing ID refuses the command.
- Edits to any Files setting or a raw server entry cancel a pending yes.
- Unexpected stdout EOF and unloading with a blocked writer reap the child and stop the writer.
- A replacement helper redacts retained targets. The newest targets fit within 1,200 strings and 1 MiB of serialized history.
- Non-finite numbers and outgoing frames over 4 MiB fail locally. An incoming frame at the limit is accepted. The first excess byte stops the helper, even without a newline.
- A late yes after the nine-minute lapse makes zero upstream calls.

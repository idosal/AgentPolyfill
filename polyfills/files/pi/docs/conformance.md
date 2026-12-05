# Files client conformance, in Pi

mcp-files for Pi 0.1.0 uses the shared client in [`../../core`](../../core). The rules of the File
Uploads and Downloads extension, **Experimental**, at commit `8a859b8`, are in
[`client-rules.md`](../../core/docs/client-rules.md), and how the client meets each, with its test, is in
[the Codex plugin's table](../../codex/docs/conformance.md). These are the checks of what is Pi's, in
Pi 1.8.0 with a scripted model:

| What | Test |
|---|---|
| K1, C1, D10, K5: the tool is called once, the file is saved privately, and neither its address nor your credential reaches Pi | host "Pi asks, calls the tool once…" |
| Anything but a yes sends nothing, and closing the dialog is a no | host "a no, or closing the question…"; ask "only a yes…" |
| A long question comes in parts that lose nothing, and only the last can be accepted | ask "a question is cut…", "only a yes…" |
| A tool Pi hides, excludes or doesn't know isn't listed or called | host "a tool Pi hides…" |
| A server that is turned off while Pi runs, or while the question is open, isn't called | host "a server that is switched off…" (two tests) |
| A server whose address changed after Pi read it, or that Pi rejects, isn't used | host "a server whose address changed…" |
| A local server runs in the environment Pi gives it | host "a local server runs as Pi runs it…" |
| A tool is matched to Pi's own name for it, and to no other's | ask "a tool is matched…" |
| With `--no-mcp`, or with no one to ask, nothing is called | host "where Pi reaches no MCP server…" |
| `MCP_FILES_OFF=1` registers nothing | host "MCP_FILES_OFF=1…" |
| The bundle is what the sources build to | bundle |

**Interop:** `test/interop/pdf-tools-interop.ts` runs the built extension in Pi against
[PDF Tools](https://github.com/Open-Document-Alliance/PDF-Tools) at commit `c412286`, with its own
in-memory file store: its tools are listed, a PDF it returns is saved with a matching size and digest,
and its refusal comes back as its answer.

**With a model choosing the tools** (Qwen 3.5 2B through Ollama, in Pi 1.8.0's RPC mode on macOS), no
request ran the server's tool more than once. Of five requests for a file, two got it through the
extension.

**In T3 Code 0.1.13** (its Pi provider running Pi 1.8.0 with this extension and a scripted model, on macOS):
T3 shows the whole question in its composer, with both choices; each of three yeses made one call and saved
one private file, and "Do not call it" called nothing.

**Upstream suite:** it has no Files scenarios.

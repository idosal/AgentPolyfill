# Files client conformance, in GitHub Copilot CLI

mcp-files for Copilot CLI 0.1.0 uses the shared client in [`../../core`](../../core). The rules of
the File Uploads and Downloads extension, **Experimental**, at commit `8a859b8`, are in
[`client-rules.md`](../../core/docs/client-rules.md), and how the client meets each, with its
test, is in [the Codex plugin's table](../../codex/docs/conformance.md). These are the checks of
what is Copilot's, with the extension joined to a stand-in for Copilot's session:

| What | Test |
|---|---|
| K1, C1, D10, K5: the tool is called once, the file is saved privately, and neither its address nor your credential reaches the model | host "Copilot shows the whole call in pages…" |
| The question shows every argument, in parts that fit the dialog, and only the last can be accepted | host "Copilot shows the whole call in pages…" |
| A no on any part, a closed dialog, a typed answer, a failed dialog, or no one to ask sends nothing | host "a no on any part…" |
| Only the tools a server's `tools` list names are used, and only for the session the extension joined | host "only the tools a server's entry lets Copilot offer…" |
| A question left open lapses, and a cancelled call cancels it | host "a question left open lapses…" |
| A server whose configuration changes while the question is open isn't called | host "a server whose configuration changes…" |
| An enabled plugin supplies its declared tool list. Disabling it during approval prevents the call | host "an installed plugin can supply a file tool…" |
| An entry changed on disk is used only once Copilot has loaded it | host "an entry that changed on disk…" |
| A call answered with an HTTP status that invites a resend isn't sent again; `MCP_FILES_OFF=1` registers nothing | host "an answer that invites a resend…" |
| The model is told at the session's start to use this tool and not the server's own as well | host "Copilot shows the whole call in pages…" |
| The bundle is what the sources build to | host "the bundle is what the sources build to…" |

**Checked by hand** in Copilot CLI 1.0.105's terminal on macOS, at 100 by 30, 80 by 24 and 80 by 18: the
extension loads with `--plugin-dir`, Copilot offers the model only the tools a server's `tools`
list names, and the extension lists the same; Copilot's prompt and every part of the question show
with their choices; a yes saves the file; "Do not call it" or Esc calls nothing. A local server
started by Copilot gets Copilot's environment without `GITHUB_TOKEN`, as the extension does.
With Copilot's own model choosing the tools, five requests for a file each ran the server's tool once,
through the extension, and three other questions didn't use it.

**Checked by hand** in VS Code 1.147.0's Copilot chat on macOS, with Copilot's own model and the
extension installed from the marketplace: VS Code asked once per chat to load it, Copilot's prompt
for `call_file_tool` came first, the question showed as a form in four parts, choosing "Call it and
save its files" on the last part saved the file with the server's tool run once, and "Do not call
it" called nothing.

**Upstream suite:** it has no Files scenarios.

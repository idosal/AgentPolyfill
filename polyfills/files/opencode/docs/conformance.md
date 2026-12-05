# Files client conformance, in OpenCode

mcp-files for OpenCode 0.1.0 uses the shared client in [`../../core`](../../core). The rules of
the File Uploads and Downloads extension, **Experimental**, at commit `8a859b8`, are in
[`client-rules.md`](../../core/docs/client-rules.md), and how the client meets each, with its
test, is in [the Codex plugin's table](../../codex/docs/conformance.md). These are the checks of
what is OpenCode's, in OpenCode 2.4.1 with a scripted model:

| What | Test |
|---|---|
| K1, C1, D10, K5: the tool is called once, the file is saved privately, and neither its address nor your credential reaches the model | host "OpenCode shows the whole call…" |
| The question goes to the session the call came from, is handed out once, and only its proof answers it | host "OpenCode shows the whole call…"; ask "the proof is handed out once…" |
| Anything but a yes sends nothing | host "a no, or a frontend that closes the question…" |
| A question nobody takes, or nobody answers, isn't asked; a session's questions come one at a time | ask "a question nobody takes…", "a session's questions come one after another…" |
| After the question, OpenCode's `deny` for the server's tool refuses the call, and its `ask` asks | host "OpenCode's own rules for the server's tool hold after the question…" |
| A server OpenCode doesn't connect, and a tool OpenCode doesn't have, aren't used | host "a server OpenCode does not connect…" |
| A call answered with an HTTP status that invites a resend isn't sent again | host "a server that answers a call with an HTTP status…" |
| The model is told to use this tool and not the server's own as well | host "OpenCode shows the whole call…" |
| The plugin folder is what the sources build to | bundle |

The shared client's own checks (`polyfills/files/codex/test/rules-test.ts`) also pass in OpenCode's
runtime, Bun 1.4.4, as `bun test`.

**Checked by hand** in OpenCode 2.4.1's terminal on macOS, at 80 by 24 and 70 by 20: every part of
the question shows with its choices, a yes saves the file, and "Do not call it" or Esc calls nothing.
In OpenCode Desktop 2.4.5 on macOS: the question is a confirmation dialog with all of it, "Do not call
it" has the focus, a yes saves the file, "Do not call it" calls nothing, and a window that isn't in focus
isn't asked, so the call is refused. With a model choosing the tools (one of OpenCode's free models), five requests for a file each ran
the server's tool once, through the plugin, and three other questions didn't use it.

**Upstream suite:** it has no Files scenarios.

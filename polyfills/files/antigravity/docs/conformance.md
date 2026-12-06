# Files client conformance, in Antigravity

mcp-files for Antigravity 0.1.0 uses the shared client in [`../../core`](../../core). The rules of
the File Uploads and Downloads extension, **Experimental**, at commit `8a859b8`, are in
[`client-rules.md`](../../core/docs/client-rules.md), and how the client meets each, with its
test, is in [the Codex plugin's table](../../codex/docs/conformance.md). These are the checks of
what is Antigravity's, with the built plugin run as its hooks and as its MCP server, as
Antigravity documents them:

| What | Test |
|---|---|
| K1, C1, D10, K5: the tool is called once, the file is saved privately, and neither its address nor your credential reaches the model | plugin "Antigravity's card shows the call…" |
| The card's first two lines name the tool and the server and show every argument; the ticket lets exactly that call run, once | plugin "Antigravity's card shows the call…" |
| A call through `call_mcp_tool` is asked about the same way | plugin "a call through call_mcp_tool…" |
| No ticket, another call's ticket, or a ticket from a turn that ended: nothing is called | plugin "without the ticket for exactly this call…" |
| A configuration that changes between the card and the call refuses the call | plugin "a server whose configuration changes…" |
| What the card can't show whole (too long, a secret) is refused; a server left alone is named with why; other servers' calls are let be; the IDE is refused | plugin "the hook refuses what the card could not show whole…" |
| A server's `enabledTools` and `disabledTools` hold; a change to them, or to the allowed origins, between the card and the call refuses it | plugin "a server's enabledTools and disabledTools hold…" |
| A secret with a quote in it is still found; a ticket is claimed by one process only | plugin "a secret with a quote in it…" |
| The tools that read need no ticket; `settings.json` can turn the plugin off | plugin "the tools that read need no ticket…" |
| A call answered with an HTTP status that invites a resend isn't sent again | plugin "a call answered with an HTTP status…" |
| The bundle is what the sources build to | plugin "the bundle is what the sources build to…" |

`agy plugin validate --strict` passes for [`../plugin`](../plugin).

**Checked by hand** in Antigravity CLI 1.5.25 through ACP on macOS, with Antigravity's own model:
the plugin's tools are reached through `call_mcp_tool` there, the hook issues the ticket for the
call, and approving the card saved the file with the server's tool run once. Declining the card
called nothing, and a question about the server's tools didn't use the plugin.

**Upstream suite:** it has no Files scenarios.

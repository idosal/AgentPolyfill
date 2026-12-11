# Files client conformance in Antigravity

Version 0.1.1 implements uploads and downloads on the experimental File Uploads and Downloads extension at revision `8a859b8`. The [shared client rules](../../core/docs/client-rules.md) cover file integrity, size, origins and credential handling.

On Antigravity CLI 1.5.25, personal and plugin servers use the same download and tool permissions. The server name in the approval card is the host’s qualified name for the plugin server. Its `enabledTools` and `disabledTools` apply to both listing and execution.

The hook asks before every transfer call. Its one-use ticket covers the server configuration, tool, arguments, approved local file revisions and download settings. Disabling the plugin or changing the approved configuration prevents execution. A declined or missing ticket makes no upstream tool call. The IDE lacks the required hook.

The client saves files privately. Neither the download address nor its credential is included in the tool result. The implementation of K1, C1, D10 and K5 is shared with [the Codex adapter](../../codex/docs/conformance.md).

---
name: mcp-files
description: Use before calling a tool of an MCP server to get the user a file (export, download, save as a CSV or PDF, generate a report or document to keep). It saves the file on this computer. Not for answering a question from a server's data.
---

# Getting a file from an MCP server

1. Call `list_file_servers` from the `mcp-files` plugin's MCP server.
2. If it names the server you need, call that server's tool with `call_file_tool`, and not directly: each call runs the tool, so calling both runs it twice. `describe_file_tool` shows what the tool takes. Antigravity asks the user before the call.
3. If it doesn't name the server, use the server's own tool as usual.

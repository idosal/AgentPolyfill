---
name: mcp-files
description: Use when a person wants to send a local file to an MCP tool or save a file that a tool returns.
---

# Sending and receiving files

1. Call `list_file_servers` from the `mcp-files` plugin.
2. If it names the server you need, call that server's tool with `call_file_tool`, and not directly: each call runs the tool, so calling both runs it twice. `describe_file_tool` shows what the tool takes. For each file argument, supply an object with a `localPath` containing the path the user selected.
3. The first `call_file_tool` returns a question and a phrase. Show the user both, word for word, and end your turn. When they have typed the phrase, call `call_file_tool` again with the same arguments. Never type the phrase yourself.
4. If it doesn't name the server, use the server's own tool as usual.

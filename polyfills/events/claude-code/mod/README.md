# mcp-events

MCP Events (SEP-3415) for Claude Code. Claude can watch events on your MCP
servers and act when one arrives, even while the session is idle.

If Claude has the built-in `McpEvents` tool, this plugin stays idle unless
you configure webhooks. Set `MCP_EVENTS_WEBHOOK_FALLBACK=1` to enable webhook
setup in that session. Set `MCP_EVENTS_OFF=1` to turn the plugin off.

Install it at the prompt of a `claude` session:

```
/plugin install mcp-events --marketplace idosal/AgentPolyfill
```

This folder is what Claude Code installs. Setup, settings, limits and safety
are in the polyfill's README:
https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/claude-code

Also available for Codex:
https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/codex

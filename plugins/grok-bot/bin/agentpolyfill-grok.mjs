#!/usr/bin/env node
// The Skills over MCP stdio server the AgentPolyfill Grok Bot plugin runs on the Bot's computer,
// with each skill read approved in Grok's chat. MCP Events is the plugin's remote connector.
const [command = 'skills'] = process.argv.splice(2, 1);
if (command !== 'skills') {
    process.stderr.write('Usage: agentpolyfill-grok [skills]\n');
    process.exit(2);
}
process.argv.push('--grok-chat-approval');
await import('../dist/skills.mjs');

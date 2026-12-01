#!/usr/bin/env node
// The two stdio servers the AgentPolyfill Grok Bot plugin runs on the Bot's computer: `skills`
// (Skills over MCP, each read approved in Grok's chat) and `events` (MCP Events, local mode:
// checked at the start of each reply). Each bundle reads its flags at load.
const [command] = process.argv.splice(2, 1);
if (command === 'skills') {
    process.argv.push('--grok-chat-approval');
    await import('../dist/skills.mjs');
} else if (command === 'events') {
    await import('../dist/events.mjs');
} else {
    process.stderr.write('Usage: agentpolyfill-grok skills|events\n');
    process.exit(2);
}

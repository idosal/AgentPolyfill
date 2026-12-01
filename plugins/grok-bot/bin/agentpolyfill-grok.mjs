#!/usr/bin/env node
// One package, two stdio MCP servers: `skills` (Skills over MCP, approved in Grok's chat) and
// `events` (MCP Events, checked by a "Watch an app" routine). Each bundle reads its flags at load.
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

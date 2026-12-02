#!/usr/bin/env node
// What the AgentPolyfill Grok Bot plugin runs on the Bot's computer:
//   skills   Skills over MCP: a publisher's skills, each read approved in Grok's chat
//   tasks    MCP Tasks: start, check and cancel a publisher's long jobs (or only the one the settings allow)
//   discovery   Server Cards and ARD: find the MCP servers a website publishes
// and, on the user's own Mac:
//   events   MCP Events on servers that need a login: sign in once, kept in the Keychain

const [command = 'skills'] = process.argv.splice(2, 1);
// A plugin setting that was never filled in arrives as its literal "${NAME}" placeholder.
const setting = (name) => {
    const value = process.env[name]?.trim();
    return value && !value.startsWith('${') ? value : undefined;
};

if (command === 'skills') {
    process.argv.push('--grok-chat-approval');
    await import('../dist/skills.mjs');
} else if (command === 'tasks') {
    if (process.argv.length === 2) {
        // With a publisher and a job set, only that job can start. Otherwise the user names a public
        // publisher in chat, and Grok's review of each start is the gate.
        const publisher = setting('TASKS_PUBLISHER');
        const tool = setting('TASKS_TOOL');
        if (/^(1|on|true|yes)$/i.test(setting('TASKS_CHAT_CHOICES') ?? '')) process.argv.push('--chat-choices');
        if (publisher && tool) process.argv.push('--publisher', publisher, '--allow-tool', tool);
        else {
            if (publisher || tool) process.stderr.write('agentpolyfill-grok tasks: set both TASKS_PUBLISHER and TASKS_TOOL to limit jobs to one; until then any public publisher can be named in chat.\n');
            process.argv.push('--grok-open');
        }
    }
    await import('../dist/tasks.mjs');
} else if (command === 'discovery') {
    await import('../dist/discovery.mjs');
} else if (command === 'events') {
    // Node warns that its SQLite module, used here only for a lock, is experimental.
    const warn = process.emitWarning;
    process.emitWarning = (w, ...rest) => (String(w).includes('SQLite') ? undefined : warn.call(process, w, ...rest));
    await import('../dist/events.mjs');
} else {
    process.stderr.write('Usage: agentpolyfill-grok skills | tasks | discovery | events\n');
    process.exit(2);
}

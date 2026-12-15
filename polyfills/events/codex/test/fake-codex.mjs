#!/usr/bin/env node
// Stands in for `codex` in the tests: records each `codex queue` it is given, and answers as
// Codex 0.170 does. FAKE_CODEX_LOG is where; FAKE_CODEX_MODE names a file whose content picks
// the answer: "ok" (default), "noresume" (queued, but no daemon to resume on), "fail", "old"
// (a Codex without `queue`), "norollout" (a ChatGPT desktop-app chat, not a local session),
// "queuehang" (the message is queued, as the log says, and then it hangs for 15 s before answering).

import { appendFileSync, existsSync, readFileSync } from 'node:fs';

if (process.argv.slice(2).join(' ') === 'features list') {
    console.log('mcp_tool_list_changed under development ' + (process.env.FAKE_REFRESH || 'false'));
    process.exit(0);
}

const mode = process.env.FAKE_CODEX_MODE && existsSync(process.env.FAKE_CODEX_MODE) ? readFileSync(process.env.FAKE_CODEX_MODE, 'utf8').trim() : 'ok';
const args = process.argv.slice(2);
// FAKE_CODEX_INVENTORY.broken lists marketplaces Codex cannot load, as JSON. As in Codex 0.172, one of them
// fails the whole plugin listing and its own listing by name, and the others still list by name.
// "*" there stands for a Codex with no --marketplace. FAKE_CODEX_INVENTORY.calls, if it exists, gets each listing.
if (args.join(' ') === 'plugin marketplace list --json') {
    const file = process.env.FAKE_CODEX_INVENTORY;
    if (file && existsSync(file + '.calls')) appendFileSync(file + '.calls', args.join(' ') + '\n');
    if (file && existsSync(file + '.broken') && JSON.parse(readFileSync(file + '.broken')).length) process.exit(1);
    let data;
    try { data = file ? JSON.parse(readFileSync(file + '.plugin')) : { installed: [] }; } catch {}
    console.log(JSON.stringify(data?.installed ? { marketplaces: [...new Set(data.installed.map(p => p.marketplaceName))].map(name => ({ name })) } : {}));
    process.exit(0);
}
if (['plugin list --json', 'mcp list --json'].includes(args.join(' ')) && mode === 'cataloghang') {
    await new Promise(resolve => setTimeout(resolve, 30000));
}
if (args[0] === 'mcp' && args[1] === 'get') {
    const file = process.env.FAKE_CODEX_INVENTORY;
    const row = file && JSON.parse(readFileSync(file + '.mcp')).find(r => r.name === args[2]);
    if (!row) process.exit(1);
    console.log(JSON.stringify(row)); process.exit(0);
}
const one = args[0] === 'plugin' && args.length === 5 && args[3] === '--marketplace' ? args[4] : undefined;
if (one === 'openai-curated-remote' && process.env.FAKE_CODEX_ACCOUNT_REPLY) {
    while (!existsSync(process.env.FAKE_CODEX_ACCOUNT_REPLY)) await new Promise(resolve => setTimeout(resolve, 20));
    process.stdout.write(readFileSync(process.env.FAKE_CODEX_ACCOUNT_REPLY));
    process.exit(0);
}
if (['plugin', 'mcp'].includes(args[0]) && args.slice(1, 3).join(' ') === 'list --json' && (args.length === 3 || one !== undefined)) {
    const file = process.env.FAKE_CODEX_INVENTORY;
    if (file && existsSync(file + '.calls')) appendFileSync(file + '.calls', args.join(' ') + '\n');
    const broken = file && existsSync(file + '.broken') ? JSON.parse(readFileSync(file + '.broken', 'utf8')) : [];
    if (args[0] === 'plugin' && broken.length && (one === undefined || broken.includes(one) || broken.includes('*'))) {
        process.stderr.write('Error: failed to load configured marketplace snapshot(s):\n- `' + (one ?? broken[0]) + '`: marketplace root does not contain a supported manifest\n');
        process.exit(1);
    }
    let text = file ? readFileSync(file + '.' + args[0], 'utf8') : args[0] === 'plugin' ? '{"installed":[]}' : '[]';
    if (one !== undefined) {
        let list;
        try { list = JSON.parse(text); } catch { /* Text that is not JSON is passed on as it is. */ }
        if (list) text = JSON.stringify({ ...list, installed: list.installed.filter(p => p.marketplaceName === one) });
    }
    process.stdout.write(text);
    process.exit(0);
}
if (process.env.FAKE_CODEX_LOG) {
    appendFileSync(
        process.env.FAKE_CODEX_LOG,
        JSON.stringify({ at: Date.now(), pid: process.pid, args, mode, leaked: Object.keys(process.env).filter((k) => k.startsWith('MCP_EVENTS_')) }) + '\n'
    );
}
if (mode === 'old') {
    process.stderr.write("error: unrecognized subcommand 'queue'\n");
    process.exit(2);
}
if (mode === 'norollout') {
    // What Codex answers for a ChatGPT desktop-app chat, whose thread is not a local rollout.
    const t = args[args.indexOf('--thread') + 1];
    process.stderr.write(`Error: failed to queue session message: thread/queue/add failed: failed to read thread: invalid thread-store request: no rollout found for thread id ${t} (code -32603)\n`);
    process.exit(1);
}
if (mode === 'fail') {
    process.stderr.write('Error: failed to queue session message\n');
    process.exit(1);
}
const thread = args[args.indexOf('--thread') + 1];
if (mode === 'queuehang') {
    // Codex has queued it (the session is woken); the answer comes late, or never if this is killed.
    setTimeout(() => process.stdout.write(`Queued message q-${Date.now()} for thread ${thread}.\n`), 15000);
} else {
if (mode === 'noresume') process.stderr.write(`Warning: message was queued, but could not resume thread ${thread}: start a local daemon or specify a server with --remote\n`);
process.stdout.write(`Queued message q-${Date.now()} for thread ${thread}.\n`);
}

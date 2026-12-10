// Serves a throwaway OpenCode 2.5 for session.py: this plugin (or the copy
// MCP_APPS_TEST_OPENCODE_PLUGIN names), the board server, MCP Apps on or off,
// the scripted model and one session. It prints what the terminal needs as one
// JSON line, prompts the session when asked on stdin (`show`), and stops when
// stdin closes.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { World } from '../../../../tools/opencode/harness.ts';

const apps = process.argv[2] !== 'off';
const world = new World({
    plugins: [process.env.MCP_APPS_TEST_OPENCODE_PLUGIN ?? fileURLToPath(new URL('..', import.meta.url))], release: '2.5',
    ...(apps ? {experimental: {mcp_apps: true}} : {}),
    mcp: {board: {type: 'local', command: [process.execPath, fileURLToPath(new URL('board-server.mjs', import.meta.url)), 'board.log']}}
});
try {
    await world.start();
    const sessionID = await world.createSession();
    console.log(JSON.stringify({url: world.url, password: world.password, project: world.project, sessionID, env: world.env, logs: world.logs}));
    for await (const line of createInterface({input: process.stdin})) {
        if (line.trim() === 'show') {
            await world.prompt(sessionID, 'CALL execute ' + JSON.stringify({code: 'return await tools.board.show_board({label: "terminal"})'}));
        }
    }
} finally {
    await world.stop();
}

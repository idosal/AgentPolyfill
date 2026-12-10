// A throwaway OpenCode 2.5 with the board server configured, its own client,
// and a session in which the scripted model calls the board from Code Mode.
import { readFileSync } from 'node:fs';
import type test from 'node:test';
import { OpenCode } from '@opencode/client';
import { World } from '../../../../tools/opencode/harness.ts';
import { appResults } from '../views.mjs';

const server = new URL('board-server.mjs', import.meta.url).pathname;

export async function boardWorld(t: test.TestContext, o: {apps: boolean; permissions?: {action: string; resource: string; effect: 'allow' | 'ask' | 'deny'}[]}) {
    const log = 'board.log';
    const world = new World({
        plugins: [], release: '2.5', permissions: o.permissions,
        ...(o.apps ? {experimental: {mcp_apps: true}} : {}),
        mcp: {board: {type: 'local', command: [process.execPath, server, log]}}
    });
    t.after(() => world.stop());
    await world.start();
    const client = OpenCode.make({baseUrl: world.url,
        headers: {authorization: 'Basic ' + Buffer.from('opencode:' + world.password).toString('base64')}});
    const sessionID = await world.createSession();
    const location = (await world.api<{data: {location: {directory: string}}}>('GET', '/api/session/' + sessionID)).data.location;
    const requests = () => readFileSync(world.project + '/' + log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    async function showBoard(label: string) {
        const since = (await world.session(sessionID)).time.idle ?? 0;
        await world.prompt(sessionID, 'CALL execute ' + JSON.stringify({code: 'return await tools.board.show_board(' + JSON.stringify({label}) + ')'}));
        await world.idle(sessionID, since, 60000);
        return appResults(await world.messages(sessionID));
    }
    return {world, client, sessionID, location, requests, showBoard};
}

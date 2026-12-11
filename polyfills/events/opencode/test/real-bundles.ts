// Runs against the installed OpenCode executable and a loopback scripted model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { World, waitFor, textOf, openCodeBin } from '../../../../tools/opencode/harness.ts';
import { installCopy } from './install-copy.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const binary = fileURLToPath(
    new URL('../../../../launch/tasks-cross-host/tools/opencode/node_modules/@opencode/cli-darwin-arm64/bin/opencode', import.meta.url)
);
process.env.OPENCODE_BIN ??= existsSync(binary) ? binary : openCodeBin();
assert.ok(existsSync(process.env.OPENCODE_BIN), 'Point OPENCODE_BIN at the installed OpenCode 2.4.1 executable');
const dir = mkdtempSync(join(tmpdir(), 'events-installed-'));
try {
    const plugins: string[] = [];
    const upstream = join(dir, 'upstream.jsonl');
    writeFileSync(upstream, '');
    for (const owner of ['beta', 'alpha']) {
        const folder = join(dir, owner);
        const table = {
            type: 'local',
            environment: { FIXTURE_UPSTREAM: upstream, FIXTURE_TICKET_DELIVERY: 'poll' },
            command: [process.execPath, '--no-warnings', join(root, '../claude-code/test/fixture-events-server.ts')]
        };
        await installCopy(
            folder,
            owner,
            'nested/events',
            `
            import {appendFileSync} from 'node:fs'
            export default {id:${JSON.stringify(owner)}, async setup(ctx) {
                appendFileSync(${JSON.stringify(join(dir, 'servers'))}, JSON.stringify([process.pid, ${JSON.stringify(owner)}])+'\\n')
                await ctx.mcp.transform(e=>e.set(${JSON.stringify(owner)},${JSON.stringify(table)}))
                if (process.env.EVENTS_TEST_TERMINAL && ${JSON.stringify(owner)} === 'beta') {
                    let last = ''
                    const poll = setInterval(async () => {
                        const tools = await ctx.tool.list()
                        const namespaces = JSON.stringify(tools.filter(t=>t.id.endsWith('list_event_types')).map(t=>t.id))
                        if (last !== namespaces) appendFileSync(${JSON.stringify(join(dir, 'tools'))},namespaces+'\\n')
                        last = namespaces
                    },200)
                    return () => clearInterval(poll)
                }
            }}`,
            `import {appendFileSync} from 'node:fs'
                export default { id:${JSON.stringify(owner)}, setup() {
                    const key=Symbol.for('events-test-terminal');
                    globalThis[key] ??= Math.random();
                    appendFileSync(${JSON.stringify(join(dir, 'terminals'))}, JSON.stringify([process.pid,globalThis[key],${JSON.stringify(owner)}])+'\\n')
                }}`
        );
        plugins.push(folder);
    }
    const tuiProject = join(dir, 'terminal-project');
    mkdirSync(tuiProject);
    writeFileSync(join(tuiProject, 'opencode.json'), JSON.stringify({ plugins }));
    const settings = join(dir, 'alpha', 'nested/events/bundle.json');
    writeFileSync(settings, '{"ask":true}');
    if (process.platform === 'darwin' && process.arch === 'arm64') {
        execFileSync('python3', [join(root, 'test', 'terminal.py'), process.env.OPENCODE_BIN!, dir, tuiProject], {
            stdio: 'inherit',
            timeout: 45000
        });
        rmSync(join(dir, 'terminal-home'), { recursive: true, force: true });
    } else console.log('The private terminal check needs the pinned macOS arm64 OpenTUI library.');
    rmSync(settings);
    for (const full of [false, true]) {
        const world: World = new World({
            plugins: full ? [...plugins, join(root, 'plugin')] : plugins,
            env: {
                OPENCODE_DB: ':memory:',
                OPENCODE_DISABLE_FFF: '1',
                OPENCODE_DISABLE_FILEWATCHER: '1',
                BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0'
            }
        });
        try {
            await world.start();
            const session = await world.createSession();
            async function turn(text: string) {
                const since = Date.now() - 1;
                await world.prompt(session, text);
                await world.idle(session, since);
                return world.llmRequests().at(-1)!;
            }
            const tools = (await turn('hello')).tools!.map((t) => t.function!.name!);
            const list = tools.filter((s) => s.endsWith('_list_event_types'));
            assert.equal(list.length, 1, JSON.stringify(tools));
            assert.equal(list[0] === 'mcp_events_list_event_types', full);
            const answer = (await turn('CALL ' + list[0] + ' {}')).messages.filter((m) => m.role === 'tool').at(-1);
            assert.deepEqual([...String(answer?.content).matchAll(/"server":\s*"([^"]+)"/g)].map((match) => match[1]).sort(), [
                'alpha',
                'beta'
            ]);
            assert.match(JSON.stringify(answer), /ticket.created/);
            if (!full) {
                const watch = list[0]!.replace('list_event_types', 'watch_event');
                const since = Date.now() - 1;
                await world.prompt(session, 'CALL ' + watch + ' {"plugin":"beta","server":"beta","event":"ticket.created"}');
                const request = await waitFor(async () => (await world.permissions(session))[0], 10000, 'watch permission');
                assert.equal(request.action, 'mcp_events_watch');
                assert.deepEqual(request.resources, ['beta:ticket.created']);
                await world.reply(session, request.id, 'once');
                await world.idle(session, since);
                appendFileSync(
                    upstream,
                    JSON.stringify({
                        eventId: 'evt_live',
                        name: 'ticket.created',
                        timestamp: new Date().toISOString(),
                        data: { title: 'fixture payload', priority: 'high' }
                    }) + '\n'
                );
                const wake = await waitFor(
                    async () => (await world.messages(session)).find((m) => m.type === 'synthetic' && textOf(m).includes('[beta]')),
                    15000,
                    'declaring plugin wake'
                );
                assert.doesNotMatch(textOf(wake), /fixture payload/);
                await waitFor(
                    () => world.lastSeen().some((line) => line.includes('[beta]') && line.includes('not typed by the user')),
                    10000,
                    'model turn after the idle-session wake'
                );
            }
            const pids = readFileSync(join(dir, 'servers'), 'utf8')
                .trim()
                .split('\n')
                .slice(-2)
                .map((row) => JSON.parse(row)[0]);
            assert.equal(pids[0], pids[1]);
            console.log((full ? 'Full' : 'Combined') + ' serves alpha and beta in OpenCode. Server plugins share PID ' + pids[0] + '.');
        } finally {
            await world.stop();
        }
    }
} finally {
    rmSync(dir, { force: true, recursive: true });
}

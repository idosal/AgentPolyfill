// Inspect Copilot's registered tools and operate an immediate-result fixture through session RPC.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { plugin, read } from './bundle-fixture.mjs';

const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
const runtime = process.env.COPILOT_CLI_DIST_DIR || join(cache, 'copilot/pkg', process.platform + '-' + process.arch, '1.0.121');
assert.equal(read(join(runtime, 'package.json')).version, '1.0.121');
const { CopilotClient, RuntimeConnection, approveAll } = await import(pathToFileURL(join(runtime, 'copilot-sdk/index.js')).href);
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'copilot-tasks-real-')));
const cleanup = () => rmSync(dir, { recursive: true, force: true });
process.once('exit', cleanup);

try {
    const alpha = plugin(dir, 'alpha', ['events', 'tasks']);
    const beta = plugin(dir, 'beta');
    for (const fallback of [false, true]) {
        const home = join(dir, fallback ? 'fallback' : 'stock');
        const env = { HOME: dir, TMPDIR: dir, PATH: process.env.PATH, COPILOT_HOME: home,
            COPILOT_CACHE_HOME: join(dir, 'cache'), COPILOT_CLI_DIST_DIR: runtime, COPILOT_AUTO_UPDATE: 'false',
            COPILOT_OFFLINE: 'true', COPILOT_TELEMETRY: 'false', COPILOT_PROVIDER_BASE_URL: 'http://127.0.0.1:1/v1',
            COPILOT_PROVIDER_API_KEY: 'none', COPILOT_MODEL: 'gpt-4.1', MCP_TASKS_FALLBACK: fallback ? '1' : '' };
        const binary = process.env.COPILOT_BIN || 'copilot';
        assert.match(execFileSync(binary, ['--binary-version'], { env, cwd: dir, encoding: 'utf8', timeout: 5000 }), /Copilot binary version: 1\.0\.121\b/);
        const cli = new CopilotClient({ mode: 'coding-agent', github: { useLoggedInUser: false },
            runtime: RuntimeConnection.forSpawnedStdio({ path: join(runtime, 'index.js'), workingDirectory: dir,
                baseDirectory: home, args: ['--experimental', '--no-auto-update', '--disable-client-telemetry'], env }) });
        try {
            let allow = false;
            const questions = [];
            const session = await cli.createSession({ model: 'gpt-4.1', workingDirectory: dir,
                plugins: { directories: [alpha.rootPath, beta.rootPath] }, extensions: { enabled: true },
                permissions: { onRequest: approveAll }, filesystem: { trustWorkingDirectory: 'session' },
                experiments: { enableExperimentalMode: true },
                interaction: { onElicitationRequest: ({ message, requestedSchema }) => {
                    const options = requestedSchema?.properties?.decision?.enum;
                    assert.ok(options?.[0] === 'Decline', message);
                    questions.push(message);
                    return { action: 'accept', content: { decision: allow ? options.at(-1) : options[0] } };
                } }
            });
            const ids = [alpha, beta].flatMap(owner => ['-tasks', '-tasks-inventory']
                .map(suffix => 'plugin:' + owner.name + ':' + owner.name + suffix));
            let names = [], extensions;
            for (let i = 0; i < 50; i++) {
                extensions = (await session.rpc.extensions.list()).extensions;
                await session.rpc.tools.initializeAndValidate();
                names = (await session.rpc.tools.getCurrentMetadata()).tools.map(tool => tool.name);
                const settled = ids.every(id => extensions.some(ext => ext.id === id && ext.status !== 'starting'));
                if (settled && names.includes('alpha_events_list_event_types') && (!fallback || names.includes('alpha_tasks_start_task'))) break;
                await delay(250);
            }
            for (const id of ids) {
                const entry = extensions.find(ext => ext.id === id);
                assert.ok(entry, id);
                if (!fallback || id !== 'plugin:beta:beta-tasks') assert.equal(entry.status, 'running', JSON.stringify(extensions));
            }
            assert.equal(names.filter(n => n.startsWith('alpha_events_')).length, 6);
            if (fallback) {
                const follower = extensions.find(ext => ext.id === 'plugin:beta:beta-tasks');
                console.log('Non-serving beta extension status after election: ' + follower.status + '.');
            }
            const tools = names.filter(n => /^(alpha|beta)_tasks_/.test(n)).sort();
            if (!fallback) {
                assert.deepEqual(tools, []);
                console.log('PASS stock experimental Copilot loaded the plugins and listed zero bundled Tasks tools beside six Events tools.');
                continue;
            }
            const expected = ['cancel_task', 'get_task', 'get_task_result', 'list_task_servers', 'list_tasks', 'provide_task_input', 'start_task'];
            assert.deepEqual(tools, expected.map(name => 'alpha_tasks_' + name));
            const run = (name, args = {}) => session.rpc.tools.execute({ name: 'alpha_tasks_' + name, arguments: args });
            const list = await run('list_task_servers');
            for (const p of [alpha, beta]) assert.match(list.textResultForLlm, new RegExp(p.name + '-queue: offers Tasks'));
            const start = () => run('start_task', { server: 'beta-queue', tool: 'echo', arguments: { text: 'fixture payload' } });
            const calls = () => readFileSync(join(beta.rootPath, 'requests.jsonl'), 'utf8').trim().split('\n')
                .map(line => JSON.parse(line)).filter(r => r.method === 'tools/call');
            assert.match((await start()).textResultForLlm, /chose not to start/);
            assert.equal(calls().length, 0);
            allow = true;
            assert.match((await start()).textResultForLlm, /echo: fixture payload/);
            assert.equal(calls().length, 1);
            assert.ok(questions.join('\n').includes('fixture payload'));
            console.log('PASS fallback listed seven Tasks tools and both owners. Decline sent zero starts and approval sent one.');
        } finally { await cli.stop(); }
    }
} finally { cleanup(); process.removeListener('exit', cleanup); }

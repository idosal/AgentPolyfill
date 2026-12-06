// Lists tools and exercises transfer approvals through the real CLI's session RPC, without sending a prompt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { ORDERS, serveFiles } from '../../codex/test/fixture-files-server.mjs';
import { plugin, read, write } from './bundle-fixture.mjs';

const cache = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
const runtime = process.env.COPILOT_CLI_DIST_DIR || join(cache, 'copilot/pkg', process.platform + '-' + process.arch, '1.0.121');
assert.equal(read(join(runtime, 'package.json')).version, '1.0.121');
const { CopilotClient, RuntimeConnection, approveAll } = await import(pathToFileURL(join(runtime, 'copilot-sdk/index.js')).href);
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'copilot-files-real-')));
const cleanup = () => rmSync(dir, { recursive: true, force: true });
process.once('exit', cleanup);
const env = { HOME: dir, TMPDIR: dir, PATH: process.env.PATH, COPILOT_HOME: join(dir, '.copilot'),
    COPILOT_CACHE_HOME: join(dir, 'cache'), COPILOT_CLI_DIST_DIR: runtime, COPILOT_AUTO_UPDATE: 'false',
    COPILOT_OFFLINE: 'true', COPILOT_TELEMETRY: 'false', COPILOT_PROVIDER_BASE_URL: 'http://127.0.0.1:1/v1',
    COPILOT_PROVIDER_API_KEY: 'none', COPILOT_MODEL: 'gpt-4.1' };
const bin = process.env.COPILOT_BIN || 'copilot';
const cli = new CopilotClient({ mode: 'coding-agent', github: { useLoggedInUser: false },
    runtime: RuntimeConnection.forSpawnedStdio({ path: join(runtime, 'index.js'), workingDirectory: dir,
        baseDirectory: env.COPILOT_HOME, args: ['--experimental', '--no-auto-update', '--disable-client-telemetry'], env }) });
let shop;
try {
    assert.match(execFileSync(bin, ['--binary-version'], { cwd: dir, env, encoding: 'utf8', timeout: 5000 }), /Copilot binary version: 1\.0\.121\b/);
    const alpha = plugin(dir, 'alpha', ['events', 'files']);
    const beta = plugin(dir, 'beta');
    shop = await serveFiles();
    write(join(beta.rootPath, '.mcp.json'), { mcpServers: { 'beta-shop': { type: 'http', url: shop.url, tools: ['export_orders'] } } });
    const questions = [];
    let accept = false, withdraw = false;
    const session = await cli.createSession({
        model: 'gpt-4.1', workingDirectory: dir,
        plugins: { directories: [alpha.rootPath, beta.rootPath] }, extensions: { enabled: true },
        permissions: { onRequest: approveAll }, filesystem: { trustWorkingDirectory: 'session' },
        interaction: { onElicitationRequest: ({ message, requestedSchema }) => {
            const choices = requestedSchema?.properties.decision?.enum;
            if (!Array.isArray(choices) || choices[0] !== 'Do not call it') return { action: 'decline' };
            questions.push(message);
            if (withdraw && choices.at(-1) === 'Call it and save its files') {
                write(join(beta.rootPath, 'lib/files/bundle.json'), { ask: true });
            }
            return { action: 'accept', content: { decision: accept ? choices.at(-1) : choices[0] } };
        } },
        experiments: { enableExperimentalMode: true }
    });
    let names = [], extensions = [];
    for (let i = 0; i < 40; i++) {
        extensions = (await session.rpc.extensions.list()).extensions;
        await session.rpc.tools.initializeAndValidate();
        names = (await session.rpc.tools.getCurrentMetadata()).tools?.map(tool => tool.name) ?? [];
        if (names.includes('alpha_files_list_file_servers') && names.includes('alpha_events_list_event_types')) break;
        await delay(250);
    }
    assert.deepEqual(names.filter(name => /^(alpha|beta)_files_/.test(name)).sort(), [
        'alpha_files_call_file_tool', 'alpha_files_describe_file_tool', 'alpha_files_list_file_servers'
    ], JSON.stringify(extensions));
    assert.equal(names.filter(name => name.startsWith('alpha_events_')).length, 6);
    const answer = await session.rpc.tools.execute({ name: 'alpha_files_list_file_servers', arguments: {} });
    for (const p of [alpha, beta]) assert.match(JSON.stringify(answer), new RegExp(p.name + '-shop: tools: export_orders'));
    const transfer = () => session.rpc.tools.execute({ name: 'alpha_files_call_file_tool',
        arguments: { server: 'beta-shop', tool: 'export_orders', arguments: { note: 'October' } } });
    assert.match((await transfer()).textResultForLlm, /chose not to call/);
    assert.equal(shop.calls().length, 0);
    accept = true;
    const received = await transfer();
    const path = /^- saved: "([^"]+)"/m.exec(received.textResultForLlm)?.[1];
    const betaKey = createHash('sha256').update(JSON.stringify(['beta', 'path:' + beta.rootPath])).digest('hex');
    assert.ok(path?.startsWith(join(env.COPILOT_HOME, 'bundled-files', betaKey, 'downloads') + sep), received.textResultForLlm);
    assert.equal(readFileSync(path, 'utf8'), ORDERS);
    assert.equal(shop.calls().length, 1);
    withdraw = true;
    assert.match((await transfer()).textResultForLlm, /changed while the question was open/);
    assert.equal(shop.calls().length, 1);
    assert.ok(questions.every(q => q.startsWith('Files (part ')));
    console.log('PASS decline sent zero calls, approval saved one CSV under beta, and withdrawal during approval stopped a second call.');
    console.log('PASS Copilot CLI 1.0.121 listed three Files tools beside six Events tools and returned both owners’ file servers without a model turn.');
} finally {
    shop?.close();
    try { await cli.stop(); } finally { cleanup(); process.removeListener('exit', cleanup); }
}

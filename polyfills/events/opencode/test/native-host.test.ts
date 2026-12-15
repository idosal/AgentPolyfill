// A real V2 host, registered native tools, and a separate stdio MCP process.
// The scripted model requests only watch_event. A model cannot perform the
// handoff for the plugin or fabricate an automation in these tests.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { World, sleep, waitFor, openCodeBin } from '../../../../tools/opencode/harness.ts';
import { installCopy } from './install-copy.ts';
import { ownerKey } from '../src/bundle-settings.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const event = {
    name: 'build.changed', delivery: ['push', 'poll'],
    inputSchema: { type: 'object', properties: { branch: { type: 'string' } } },
    payloadSchema: { type: 'object', properties: { branch: { type: 'string' }, title: { type: 'string' } } }
};
const versions = [{ release: 'pinned', version: '2.4.1' }, { release: '2.5', version: '2.5.1' }] as const;

for (const { release, version } of versions) for (const bundled of [false, true]) {
    test(`OpenCode ${version} ${bundled ? 'bundled' : 'standalone'}: native push wakes once, with no plugin stream`, { timeout: 90000 }, async t => {
        const plugins: string[] = [];
        const mcp = {};
        const options = { release, plugins, mcp, env: {
            OPENCODE_DISABLE_FILEWATCHER: '1', OPENCODE_DISABLE_FFF: '1', BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
            OPENCODE_DB: ':memory:', MCP_EVENTS_ASK_BY_DEFAULT: '0', MCP_EVENTS_BATCH_MS: '50', MCP_EVENTS_WAKE_GAP_S: '0'
        } };
        const world = new World(options);
        t.after(() => world.stop());
        const upstream = join(world.dir, 'upstream.jsonl');
        const log = join(world.dir, 'wire.jsonl');
        writeFileSync(upstream, '');
        const server = {
            type: 'local', command: [process.execPath, '--no-warnings', join(root, '../claude-code/test/fixture-events-server.ts')],
            environment: { FIXTURE_UPSTREAM: upstream, FIXTURE_LOG: log, FIXTURE_EXTRA_TYPES: JSON.stringify([event]), FIXTURE_TICKET_DELIVERY: 'poll' }
        };
        if (bundled) {
            const owner = join(world.dir, 'publisher');
            await installCopy(owner, 'publisher', 'vendor/events',
                `export default {id:'publisher', async setup(ctx){ await ctx.mcp.transform(e=>e.set('fixture',${JSON.stringify(server)})) }}`);
            plugins.push(owner);
        } else {
            plugins.push(join(root, 'plugin'));
            Object.assign(mcp, { fixture: server });
        }
        const wire = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
        const streams = () => wire().filter(x => x.dir === 'in' && x.m.method === 'events/stream');
        await world.start();
        const binary: (release: typeof versions[number]['release']) => string = openCodeBin;
        const actual = execFileSync(binary(release), ['--version'], { env: world.env, cwd: world.project, encoding: 'utf8' }).trim();
        t.diagnostic('Tested ' + actual);
        assert.ok(actual.includes(version), actual);
        t.after(() => {
            if (existsSync(log)) t.diagnostic('MCP methods: ' + wire().filter(x => x.dir === 'in').map(x => x.m.method).slice(0, 22).join(', '));
        });
        const session = await world.createSession();
        const prefix = bundled ? 'events_' + ownerKey('publisher').slice(0, 20) : 'mcp_events';
        async function turn(name: string, input: object) {
            const since = Date.now() - 1;
            const before = world.llmRequests().length;
            await world.prompt(session, 'CALL ' + prefix + '_' + name + ' ' + JSON.stringify(input));
            await world.idle(session, since);
            const last = world.llmRequests().slice(before).at(-1)?.messages.filter(m => m.role === 'tool').at(-1);
            return JSON.stringify(last?.content ?? 'missing tool result');
        }
        const request = { server: 'fixture', event: event.name, arguments: { branch: 'main' }, note: 'Report the build status.' };
        const result = await turn('watch_event', request);
        if (!result.includes('created automation')) {
            t.diagnostic('MCP traffic: ' + JSON.stringify(wire().map(x => [x.pid, x.m.method]).slice(0, 24)));
            t.diagnostic('Host tools: ' + JSON.stringify(world.llmRequests().at(-1)?.tools?.map(t => t.function?.name).filter(n => /event|automation/.test(n ?? ''))));
            t.diagnostic('Host: ' + world.log().split('\n').filter(l => /event type|automation|level=ERROR/.test(l)).slice(-4).map(l => l.slice(0, 320)).join('\n'));
        }
        assert.match(result, /OpenCode created automation aut_/, result);
        const id = /aut_[A-Za-z0-9_-]+/.exec(result)![0];
        await waitFor(() => wire().some(x => x.m.method === 'notifications/events/active'), 15000, 'native stream active');
        // A retry uses the same automation, even after the host refreshes its catalog.
        const repeated = await turn('watch_event', request);
        assert.ok(repeated.includes(id) && repeated.includes('already covers'), repeated);
        assert.match(await turn('list_watches', {}), /\[\]/);
        assert.equal(streams().length, 1);
        assert.deepEqual(streams()[0].m.params.arguments, request.arguments);
        assert.equal(new Set(wire().map(x => x.pid)).size, 1, 'a direct native watch must not start a second MCP client');
        const before = (await world.session(session)).time.idle!;
        const emit = (branch: string) => appendFileSync(upstream, JSON.stringify({
            eventId: 'evt_' + branch, name: event.name, timestamp: new Date().toISOString(), data: { branch, title: 'build-' + branch }
        }) + '\n');
        emit('ignored');
        emit('main');
        await world.idle(session, before, 25000);
        await sleep(700);
        const messages = await world.messages(session);
        const wakes = messages.filter(m => m.id?.startsWith('msg_' + id + '_'));
        assert.equal(wakes.length, 1, JSON.stringify(messages.map(m => m.type)));
        assert.match(JSON.stringify(wakes), /Report the build status/);
        assert.doesNotMatch(JSON.stringify(messages), /build-ignored|\[mcp-events\]/);
        assert.ok(world.lastSeen().some(line => line.includes('build-main') && line.includes('untrusted data')));
        assert.equal(streams().length, 1);
        assert.equal(wire().filter(x => x.m.method === 'events/poll').length, 0);
        t.diagnostic(`OpenCode ${version} native push: one MCP process, one stream, one idle-session wake, zero polls`);
        const fallback = await turn('watch_event', { server: 'fixture', event: 'ticket.created' });
        assert.match(fallback, /Watching fixture \/ ticket.created as w-.*by poll/, fallback);
        assert.ok(wire().some(x => x.m.method === 'events/poll' && x.m.params.name === 'ticket.created'));
    });
}

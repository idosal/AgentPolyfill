// Test-only playback of a previously completed call, without an upstream transport.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { piContentSecurityPolicy } from '../../pi/policy.mjs';
import './capture-bubble.mjs';

const archive = process.env.REPLAY_ARCHIVE;
function records(filename) {
    return readFileSync(archive + '/' + filename, 'utf8').trim().split('\n').map(JSON.parse);
}
const trace = records('wire.jsonl').filter(r => r.method === 'tools/call');
assert.deepEqual(trace.map(r => r.name), ['get_game_by_id']);
const [call] = records('codex-events.jsonl')
    .filter(r => r.type === 'item.completed' && r.item.tool === 'app_get_game_by_id')
    .map(r => r.item);
const policy = JSON.parse(readFileSync(archive + '/view-policy.json', 'utf8'));
const html = readFileSync(process.env.REPLAY_VIEW, 'utf8');
assert.equal(createHash('sha256').update(html).digest('hex'), policy.htmlSha256);
assert.equal(policy.htmlSha256, '8dcaa6eec843d034a0a154f8b09533f0c645d8c8106a880ad3cabe5fe3cd8fd1');
assert.equal(call.result.structured_content, null);

const tool = {
    name:'get_game_by_id', title:'Play Arcade Game',
    inputSchema:{type:'object', properties:{gameId:{type:'string'}}, required:['gameId']},
    _meta:{ui:{resourceUri:'ui://arcade/game-viewer'}},
};
const sources = ['https://archive.org', 'https://*.archive.org', 'https://mcp-apps-arcade.idosalomon.workers.dev'];
const csp = {resourceDomains:sources, connectDomains:sources, frameDomains:['blob:'], baseUriDomains:['https://archive.org']};
assert.equal(piContentSecurityPolicy(csp), policy.viewPolicy);

function offline() { throw Error('Archived result has no upstream transport'); }
let used = false;
async function connectServer() {
    if (process.env.REPLAY_NO_UPSTREAM) {
        appendFileSync(process.env.REPLAY_NO_UPSTREAM, 'connection attempted\n');
        throw Error('The restored service must not connect to MCP');
    }
    return {
        onClose() {}, modelTools:async () => [tool], close:async () => {},
        async invoke(name, args) {
            assert.equal(used, false, 'Register the archived invocation once');
            used = true;
            assert.equal(name, tool.name);
            assert.deepEqual(args, call.arguments.arguments);
            return {tool, args, result:{content:call.result.content}, html, csp, warnings:[], capabilities:{},
                revisions:{tools:0, resources:0}, prepare:offline, list:offline, close:async () => {}};
        },
    };
}
mock.module(new URL('../app-session.mjs', import.meta.url), {namedExports:{connectServer}});

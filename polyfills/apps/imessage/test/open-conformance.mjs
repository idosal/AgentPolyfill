import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentRequest } from '../agent-client.mjs';

// Exercise the normal service's session-bound owner capabilities. Pairing
// credentials stay on stdin and the resolved URL is piped to XCTest.
const [socket, tool, args] = process.argv.slice(2);
const pair = new URL(readFileSync(0, 'utf8').trim());
assert.equal(pair.hostname, '127.0.0.1');
const { tools, chatId } = await agentRequest(socket, '/catalog', {});
const descriptor = tools.find(item => item.name === tool);
assert.ok(descriptor);
const { invocation } = await agentRequest(socket, '/invoke', {
    chatId, tool, descriptor, args: JSON.parse(args), agentSession: 'claude:local-conformance', callId: 'test:conformance',
});
const response = await fetch(new URL('/v/' + invocation.id + '/open', pair), {
    headers: { Authorization: 'Bearer ' + pair.hash.slice(1) }, redirect: 'error',
});
assert.equal(response.status, 200);
process.stdout.write((await response.json()).url);

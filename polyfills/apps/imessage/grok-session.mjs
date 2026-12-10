// Grok Bot can invoke shell commands on its computer. Keep one upstream MCP connection
// for the private conversation so separate shell calls preserve the same session binding.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { lstat, chmod } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, isAbsolute } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { agentRequest } from './agent-client.mjs';
import { requestBody } from './http-body.mjs';

const [mode, socket, command, ...args] = process.argv.slice(2);
if (!['serve', 'list', 'call'].includes(mode) || !isAbsolute(socket ?? ''))
    throw Error('Use serve|list|call ABSOLUTE_PRIVATE_SOCKET. For serve, append the upstream command and arguments.');
const parent = await lstat(dirname(socket));
if (!parent.isDirectory() || parent.uid !== process.getuid() || (parent.mode & 0o077))
    throw Error('Choose a socket in a private directory owned by this user.');
if (mode !== 'serve') {
    const params = mode === 'call' ? await requestBody(process.stdin) : {};
    const answer = await agentRequest(socket, '/' + mode, params);
    console.log(JSON.stringify(answer));
    if (answer.isError) process.exitCode = 1;
} else {
    if (!command) throw Error('Supply the fixed upstream Messages connector command.');
    const client = new Client({name: 'grok-bot-imessage', version: '1'});
    const local = createServer(async (req, res) => {
        try {
            if (req.method !== 'POST' || !['/list', '/call'].includes(req.url)) {
                res.writeHead(404).end();
                return;
            }
            const body = await requestBody(req);
            let result;
            if (req.url === '/list') result = await client.listTools();
            else {
                assert.equal(typeof body.name, 'string');
                result = await client.callTool({name: body.name, arguments: body.arguments ?? {}}, undefined, {timeout: 125000});
            }
            res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(result));
        } catch {
            res.writeHead(400).end('{}');
        }
    });
    try {
        await client.connect(new StdioClientTransport({command, args}));
        local.listen(socket);
        await once(local, 'listening');
        await chmod(socket, 0o600);
        console.log('Messages connector ready.');
        await new Promise(resolve => {
            client.onclose = resolve;
            process.once('SIGINT', resolve);
            process.once('SIGTERM', resolve);
        });
    } finally {
        local.close();
        local.closeAllConnections();
        await client.close();
    }
}

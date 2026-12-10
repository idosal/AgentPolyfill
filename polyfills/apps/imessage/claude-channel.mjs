// A dedicated channel process owns one admitted iMessage conversation.
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { isReceiverConfirmation } from './receiver-enrollment.mjs';
import { checkAdmission, openChannel } from './channel-client.mjs';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { agentRequest, canonical } from './agent-client.mjs';

const { socket, channel } = JSON.parse(await readFile(process.argv[2], 'utf8'));
const catalog = () => agentRequest(socket, '/catalog', {});
let { tools, chatId, nativeReplies } = await catalog();
const mcp = new Server(
    { name: 'imessage-apps', version: '1' },
    {
        capabilities: { tools: {}, experimental: { 'claude/channel': {} } },
        instructions:
            'This session serves one iMessage conversation. For an app tool, copy message_id from the current iMessage channel event into channel_message_id, and put the original MCP arguments under arguments. Its result appears in the paired MCP Apps inbox. ' + (nativeReplies ? 'Send your actual final text using reply and the same channel_message_id to deliver it as an app bubble.' : ''),
    },
);
const instance = randomUUID();
const agentSession = 'claude:' + instance;
const admitted = new Map();
let ready = false;
function expire() {
    for (const [id, expires] of admitted) if (expires <= Date.now()) admitted.delete(id);
}
function requireEvent(id) {
    expire();
    if (!admitted.has(id)) throw Error('This call requires an admitted iMessage event.');
}
const pending = [];
mcp.oninitialized = async () => {
    ready = true;
    for (const event of pending.splice(0)) await mcp.notification(event);
};
async function forwardEvent(event) {
    if (event.params.meta.chat_id !== chatId || !event.params.meta.user || !event.params.meta.message_id)
        return;
    if (nativeReplies && isReceiverConfirmation(event.params.content)) {
        if (chatId === 'iMessage;-;' + event.params.meta.user &&
            !(await checkAdmission(upstream, chatId)).isError)
            await agentRequest(socket, '/receiver-confirm', {chatId, actor:event.params.meta.user, text:event.params.content});
        return;
    }
    expire();
    const id = event.params.meta.message_id;
    if (admitted.has(id)) return;
    if (admitted.size >= 64) admitted.delete(admitted.keys().next().value);
    admitted.set(id, Date.now() + 15 * 60 * 1000);
    // Preserve the sender's text. Approved app data travels in a separate channel attribute.
    try {
        const {context} = await agentRequest(socket, '/model-context', {chatId, agentSession}, 2000);
        if (context) event.params.meta.mcp_app_context = JSON.stringify(context);
    } catch { /* A gateway outage must not drop an admitted iMessage. */ }
    if (ready) await mcp.notification(event);
    else if (pending.length < 32) pending.push(event);
}
let forwarding = Promise.resolve();
const upstream = await openChannel(channel, event => {
    forwarding = forwarding.catch(() => {}).then(() => forwardEvent(event));
    return forwarding;
});
const replyTool = (await upstream.listTools()).tools.find((t) => t.name === 'reply');
if (!replyTool) throw Error('Configure an iMessage channel with a reply tool.');
const alias = (name) =>
    /^[A-Za-z0-9_-]{1,60}$/.test(name) && !name.startsWith('hash_')
        ? 'app_' + name
        : 'app_hash_' + createHash('sha256').update(name).digest('hex').slice(0, 48);
mcp.setRequestHandler(ListToolsRequestSchema, async () => {
    const next = await catalog();
    if (next.chatId !== chatId) throw Error('Conversation binding changed.');
    tools = next.tools;
    return {
        tools: [
            nativeReplies ? {
                ...replyTool,
                inputSchema: {
                    ...replyTool.inputSchema,
                    required: [...replyTool.inputSchema.required, 'channel_message_id'],
                    properties: { ...replyTool.inputSchema.properties, channel_message_id: { type: 'string' } },
                },
            } : replyTool,
            ...(nativeReplies ? [{name:'imessage_delivery', description:'Read the delivery status of the app cards for an admitted iMessage.',
                inputSchema:{type:'object',properties:{channel_message_id:{type:'string'}},required:['channel_message_id']}}] : []),
            ...tools.map(({ name, description, inputSchema, annotations }) => ({
                name: alias(name),
                description,
                annotations,
                inputSchema: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['channel_message_id', 'arguments'],
                    properties: {
                        channel_message_id: {
                            type: 'string',
                            description: 'message_id of the admitted iMessage being answered',
                        },
                        arguments: inputSchema,
                    },
                },
            })),
        ],
    };
});
mcp.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    expire();
    if (!admitted.size)
        throw Error('Await an admitted iMessage in this dedicated channel.');
    const args = req.params.arguments ?? {},
        name = req.params.name;
    if (name === 'imessage_delivery' && nativeReplies) {
        const id = args.channel_message_id;
        requireEvent(id);
        const access = await checkAdmission(upstream,chatId);
        if (access.isError) return access;
        const result = await agentRequest(socket,'/reply-status',{chatId,turn:agentSession + ':' + id});
        const current = await checkAdmission(upstream,chatId);
        if (current.isError) return current;
        requireEvent(id);
        return {content:[{type:'text',text:JSON.stringify(result)}]};
    }
    if (name === 'reply') {
        if (typeof args.text === 'string' && args.text.split('\n').some(line => isReceiverConfirmation(line.trim())))
            throw Error('Receiver confirmations can only originate in Messages.');
        if (args.chat_id !== chatId) throw Error('Different chat.');
        if (!nativeReplies) return upstream.callTool(req.params);
        const { channel_message_id, ...plain } = args;
        requireEvent(channel_message_id);
        if (plain.files?.length) return upstream.callTool({ name: 'reply', arguments: plain });
        if (typeof plain.text === 'string' && plain.text.trim()) {
            const turn = 'claude:' + instance + ':' + channel_message_id;
            // Wait for the opening calls before checking the official channel's current policy.
            const { ids } = await agentRequest(socket, '/prepare-reply', {chatId, turn});
            // The official channel checks its current admission policy for this chat. A zero-row
            // history request performs that check without retrieving any messages.
            const access = await checkAdmission(upstream, chatId);
            if (access.isError) return access;
            requireEvent(channel_message_id);
            const sent = await agentRequest(socket, '/reply', {
                chatId, turn, text: plain.text, prepared: ids,
            });
            if (sent.handled) {
                return { content: [{ type: 'text', text: sent.status === 'unconfirmed'
                    ? 'App reply unconfirmed. Check imessage_delivery. Do not repeat the tool.'
                    : 'App reply ' + sent.status + '.' }] };
            }
        }
        return upstream.callTool({ name: 'reply', arguments: plain });
    }
    requireEvent(args.channel_message_id);
    const descriptor = tools.find((tool) => alias(tool.name) === name);
    if (!descriptor) throw Error('Unknown tool.');
    const access = await checkAdmission(upstream, chatId);
    if (access.isError) return access;
    requireEvent(args.channel_message_id);
    // New JSON-RPC request IDs are normal on retry. Bind native calls to the originating message.
    const callId = nativeReplies
        ? 'claude:' + createHash('sha256').update(JSON.stringify([chatId, args.channel_message_id, descriptor.name, canonical(args.arguments)])).digest('hex')
        : 'claude:' + instance + ':' + extra.requestId;
    const { result, invocation } = await agentRequest(socket, '/invoke', {
        chatId,
        tool: descriptor.name,
        args: args.arguments,
        descriptor,
        agentSession,
        turn: 'claude:' + instance + ':' + args.channel_message_id,
        callId,
    });
    if (invocation && !nativeReplies) {
        // Failure to deliver a notification must never cause the original tool to be retried.
        try {
            const sent = await upstream.callTool({
                name: 'reply',
                arguments: {
                    chat_id: chatId,
                    text: 'Open ' + invocation.label + ' in MCP Apps in this conversation.',
                },
            });
            if (sent.isError) throw Error('Reply failed.');
        } catch {
            console.error('Channel reply unavailable. The result remains in the paired inbox.');
        }
    }
    const stillAdmitted = await checkAdmission(upstream, chatId);
    if (stillAdmitted.isError) return stillAdmitted;
    requireEvent(args.channel_message_id);
    return result;
});
const transport = new StdioServerTransport();
mcp.onclose = () => {
    void upstream.close();
};
upstream.onclose = () => {
    void mcp.close();
};
await mcp.connect(transport);

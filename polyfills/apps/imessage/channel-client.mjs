// The official Mac channel owns incoming admission, the Messages database and ordinary text delivery.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';

export async function openChannel(config, onMessage) {
    const client = new Client({ name: 'imessage-apps-channel', version: '1' }, { capabilities: {} });
    client.setNotificationHandler(z.object({
        method: z.literal('notifications/claude/channel'),
        params: z.object({ content: z.string(), meta: z.record(z.string(), z.string()) }),
    }), onMessage);
    try {
        await client.connect(new StdioClientTransport({
            command: config.command, args: config.args ?? [], cwd: config.cwd, env: config.env, stderr: 'inherit',
        }));
        return client;
    } catch (error) {
        await client.close();
        throw error;
    }
}

export function checkAdmission(channel, chatId) {
    return channel.callTool({ name: 'chat_messages', arguments: { chat_guid: chatId, limit: 0 } });
}

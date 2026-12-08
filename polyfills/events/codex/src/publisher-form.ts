import type { Ask } from './bundle-kit/choice.ts';

export const loginTool = {
    name: 'publisher_login', title: 'Manage server sign-in',
    description: 'Sign in separately to a configured MCP server that requested authorization, or sign out. Codex asks before opening the browser or removing the grant.',
    inputSchema: { type: 'object', properties: {
        server: { type: 'string', description: 'The server name shown by the plugin.' },
        action: { type: 'string', enum: ['sign_in', 'sign_out'] }
    }, required: ['server', 'action'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
};

export function loginApproval(meta: Record<string, unknown>, ask?: Ask) {
    const turn = meta['x-codex-turn-metadata'] as {turn_trigger?: unknown} | undefined;
    if (!ask || !['user', 'composer'].includes(String(turn?.turn_trigger))) return;
    return async (message: string) => {
        const answer = await ask(message, 'Continue');
        return answer?.action === 'accept' && (answer.content as {decision?: unknown})?.decision === 'on';
    };
}

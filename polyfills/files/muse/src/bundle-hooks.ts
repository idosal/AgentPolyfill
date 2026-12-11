import type { Member } from '../../../events/muse/src/bundle-host.ts';
import { ASK_AGAIN, confirmFromPrompt, showQuestion } from './confirm.ts';
import { withSettings } from './muse.ts';

import { displayQuestion } from './question-display.ts';

type Json = Record<string, unknown>;

// Muse's kit checks the session, qualified tool name and current claims before invoking this hook.
export async function fileHook(event: string, input: Json, session: string, members: Member[]) {
    if (event === 'UserPromptSubmit' && typeof input.prompt === 'string') {
        let approved: string | undefined;
        try {
            for (const member of members) {
                const enabled = withSettings(process.env, member.base).MCP_FILES_OFF !== '1';
                const question = confirmFromPrompt(member.base, session, input.prompt, enabled);
                if (question === ASK_AGAIN) return { decision: 'block', reason: ASK_AGAIN };
                if (question) approved = `Files for ${member.owner}: you approved this call: ${question.split('\n')[0]}`;
            }
        } catch {
            return { decision: 'block', reason: 'Files could not secure the confirmation store. Restart the plugin before continuing.' };
        }
        if (approved) return {
            systemMessage: approved,
            hookSpecificOutput: { hookEventName: event, additionalContext: 'Call call_file_tool again with exactly the same arguments.' }
        };
    }
    if (event === 'PostToolUse') {
        for (const member of members) {
            if (withSettings(process.env, member.base).MCP_FILES_OFF === '1') continue;
            if (showQuestion(member.base, session, input.tool_response, displayQuestion)) return;
        }
    }
}

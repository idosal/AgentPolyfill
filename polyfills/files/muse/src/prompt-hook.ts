// mcp-files for Muse: the UserPromptSubmit hook. When the person's message is the phrase of the session's open
// question, that is their yes: it is recorded for that question (./confirm.ts), and the model is told to make the
// call again. Nothing else in a message counts.

import { readFileSync } from 'node:fs';
import { ASK_AGAIN, confirmFromPrompt } from './confirm.ts';
import { enabled, sessionOf, stateDir, withSettings } from './muse.ts';

function main(): void {
    const input = JSON.parse(readFileSync(0, 'utf8')) as { hook_event_name?: unknown; session_id?: unknown; prompt?: unknown };
    const session = sessionOf(input.session_id);
    if (input.hook_event_name !== 'UserPromptSubmit' || !session || typeof input.prompt !== 'string') return;
    const base = stateDir();
    const env = withSettings(process.env, base);
    const question = confirmFromPrompt(base, session, input.prompt, env.MCP_FILES_OFF !== '1' && enabled(env));
    if (!question) return;
    if (question === ASK_AGAIN) {
        process.stdout.write(JSON.stringify({decision:'block', reason:ASK_AGAIN}));
        return;
    }
    process.stdout.write(
        JSON.stringify({
            systemMessage: `mcp-files: you approved this call: ${question.split('\n')[0]}`,
            hookSpecificOutput: {
                hookEventName: 'UserPromptSubmit',
                additionalContext: "[mcp-files] The user's message is the yes call_file_tool asked for. Call call_file_tool again with exactly the same arguments as before: any other call needs a new yes."
            }
        })
    );
}

try {
    main();
} catch {
    process.stdout.write(JSON.stringify({ decision: 'block', reason: 'mcp-files could not secure the confirmation store. Restart the plugin before continuing.' }));
}

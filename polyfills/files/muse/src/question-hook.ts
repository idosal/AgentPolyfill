// mcp-files for Muse: the PostToolUse hook. After call_file_tool asks for a yes, it shows the person the whole
// question and its phrase itself, so what they approve doesn't depend on what the model repeats.

import { readFileSync } from 'node:fs';
import { openQuestion } from './confirm.ts';
import { CALL_TOOL, enabled, sessionOf, stateDir, withSettings } from './muse.ts';

function main(): void {
    const input = JSON.parse(readFileSync(0, 'utf8')) as { hook_event_name?: unknown; tool_name?: unknown; tool_response?: unknown; session_id?: unknown };
    if (input.hook_event_name !== 'PostToolUse' || input.tool_name !== CALL_TOOL) return;
    const session = sessionOf(input.session_id);
    if (!session) return;
    const base = stateDir();
    const env = withSettings(process.env, base);
    if (env.MCP_FILES_OFF === '1' || !enabled(env)) return;
    const open = openQuestion(base, session);
    if (!open || typeof input.tool_response !== 'string') return;
    const message = `${open.question}\n\nTo approve, type exactly: ${open.phrase}`;
    if (!input.tool_response.includes(message)) return;
    process.stdout.write(
        JSON.stringify({
            systemMessage: message,
            hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: '[mcp-files] Show the user the question and the exact phrase to type, and end your turn.' }
        })
    );
}

try {
    main();
} catch {
    // The tool's result still holds the question.
}

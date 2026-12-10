import { writeFileSync } from 'node:fs';
import { literalBlock } from '../../core/src/markup.ts';

export function displayQuestion(question: string, phrase: string) {
    const systemMessage = literalBlock([question, '', 'To approve, type exactly: ' + phrase].join('\n'));
    writeFileSync(1, JSON.stringify({ systemMessage, hookSpecificOutput: {
        hookEventName: 'PostToolUse', additionalContext: 'The confirmation question is ready. End your turn and wait for the user.'
    } }));
}

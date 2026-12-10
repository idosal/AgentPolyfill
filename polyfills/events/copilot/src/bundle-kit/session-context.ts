// A server copy's sessionStart hook. Copilot defers plugin MCP tool descriptions and drops plugin
// server instructions, so guidance about the copy's tools reaches the model as additional context.
import type { Family } from '../../../core/src/bundle/family.ts';
import type { Member } from './bundle.ts';
import { choice } from './choice.ts';

/** True for a copy that serves this session or can still ask to, and false once it is off for any reason. */
export function guidesSession(family: Family, home: string, member: Member | undefined): member is Member {
    return !!member && (member.permitted || (member.ask && choice(family, home, member.key) === undefined));
}

/** Prints the hook's answer. A copy whose lookup fails adds nothing, and the session starts as usual. */
export function printSessionContext(guidance: () => string | undefined) {
    let text: string | undefined;
    try { text = guidance(); } catch { /* The server reports the failure when Copilot starts it. */ }
    process.stdout.write(JSON.stringify(text ? { additionalContext: text } : {}) + '\n');
}

// Use the same host-issued, one-use approval as AgentPolyfill's Server Cards and Events.
import { digestOf, ownArgs, readHookInput, redeemTicket, runHook, runStop } from '../../server-cards/antigravity/src/gate.ts';

const [mode, server, dir] = process.argv.slice(2);
const tools = ['confirm_delegation', 'answer_delegation'];
// The card shows what is sent: a character that shows as nothing, or turns the line around, and a space but the
// ordinary one, is written as its escape. The same set as the Tasks client's start question.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|[^\S ]/gu;
const escaped = char => Array.from({ length: char.length }, (_, i) => '\\u' + char.charCodeAt(i).toString(16).padStart(4, '0')).join('');
const shown = value => JSON.stringify(value)?.replace(HIDDEN, escaped);
if (mode === 'redeem') {
    const { tool, args } = await readHookInput();
    const ticket = redeemTicket(dir, args.agentpolyfill_ticket, tool, digestOf(ownArgs(args)));
    process.stdout.write(JSON.stringify(ticket));
} else if (mode === 'stop') {
    await runStop(() => dir);
} else {
    const handlers = Object.fromEntries(tools.map(tool => [tool, (args) => {
        const description = tool === 'confirm_delegation'
            ? shown(args.message)
            : shown({ question: args.prompt, answer: args.answer });
        if (typeof description !== 'string' || description.length > 6000) return { deny: 'The proposal is too long for review.' };
        return { ask: `A2A: ${tool === 'confirm_delegation' ? 'send a message' : 'send this answer'} to ${shown(args.destination)}?\n${description}`,
            digest: digestOf(args) };
    }]));
    await runHook({ server, tools, gate: () => ({ handlers, dir }) });
}

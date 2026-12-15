import type { ToolAnswer } from '../../core/src/host.ts';
import { secrets, type Redactor } from '../../core/src/untrusted.ts';

export function asPiResult(answer: ToolAnswer, targets?: Redactor) {
    const scrub = (s: string) => secrets.scrub(targets ? targets.scrub(s) : s);
    const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
        { type: 'text', text: scrub(answer.text) }
    ];
    let omitted = false;
    for (const block of answer.content ?? []) {
        if (block.type === 'text' && typeof block.text === 'string') content.push({ type: 'text', text: scrub(block.text) });
        else if (block.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string' && !targets?.holds(block) && !secrets.holds(block)) {
            content.push({ type: 'image', data: block.data, mimeType: block.mimeType });
        } else if (block.type === 'resource_link' || (block.type === 'resource' && typeof (block.resource as { text?: unknown })?.text === 'string')) {
            content.push({ type: 'text', text: scrub(JSON.stringify(block)) });
        } else omitted = true;
    }
    if (omitted) content.push({ type: 'text', text: 'A result block could not be represented in Pi.' });
    return { content, details: {}, ...(answer.isError ? { isError: true } : {}) };
}

import type { ToolAnswer } from '../../core/src/host.ts';
import { secrets } from '../../core/src/untrusted.ts';

export function asPiResult(answer: ToolAnswer) {
    const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
        { type: 'text', text: secrets.scrub(answer.text) }
    ];
    let omitted = false;
    for (const block of answer.content ?? []) {
        if (block.type === 'text' && typeof block.text === 'string') content.push({ type: 'text', text: secrets.scrub(block.text) });
        else if (block.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string' && !secrets.holds(block)) {
            content.push({ type: 'image', data: block.data, mimeType: block.mimeType });
        } else if (block.type === 'resource_link' || (block.type === 'resource' && typeof (block.resource as { text?: unknown })?.text === 'string')) {
            content.push({ type: 'text', text: secrets.scrub(JSON.stringify(block)) });
        } else omitted = true;
    }
    if (omitted) content.push({ type: 'text', text: 'A result block could not be represented in Pi.' });
    return { content, details: {}, ...(answer.isError ? { isError: true } : {}) };
}

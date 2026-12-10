/** CommonMark code blocks preserve every line, including a backtick fence inside a filename. */
export function literalBlock(text: string): string {
    const longest = Math.max(2, ...Array.from(text.matchAll(/`+/g), m => m[0].length));
    const fence = '`'.repeat(longest + 1);
    return [fence, text, fence].join('\n');
}

/** A CommonMark code span keeps a single card line literal, including runs of backticks. */
export function literalLine(text: string): string {
    const runs = Array.from(text.matchAll(/`+/g), m => m[0].length);
    if (!runs.length) return '`' + text + '`';
    const fence = '`'.repeat(Math.max(...runs) + 1);
    return fence + ' ' + text + ' ' + fence;
}

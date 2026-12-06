// A question in pieces that a host's dialog shows whole. A terminal draws a dialog at the size it has, and what
// doesn't fit is out of sight, so a long argument could hide what comes before it.

/** Letters of many scripts, and most symbols, take two columns. */
const widthOf = (c: string) => (c.codePointAt(0)! < 0x1100 ? 1 : 2);

/** A text in pieces of at most `rows` lines of `columns`. */
export function pages(text: string, columns: number, rows: number): string[] {
    const lines: string[] = [];
    for (const line of text.split('\n')) {
        let row = '';
        let wide = 0;
        for (const c of line) {
            const width = widthOf(c);
            if (wide + width > columns) {
                // After the last space, if a word began on this line.
                const at = row.lastIndexOf(' ') + 1 || row.length;
                lines.push(row.slice(0, at));
                row = row.slice(at);
                wide = [...row].reduce((n, x) => n + widthOf(x), 0);
            }
            row += c;
            wide += width;
        }
        lines.push(row);
    }
    const out: string[] = [];
    for (let at = 0; at < lines.length; at += rows) out.push(lines.slice(at, at + rows).join('\n'));
    return out;
}

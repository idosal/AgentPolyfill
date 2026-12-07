import {
    allocateImageId, getPngDimensions, renderImage, truncateToWidth, visibleWidth,
    type ImageDimensions, type ImageProtocol, type TuiMouseEvent, type TuiMouseEventResult
} from '@earendil-works/pi-tui';

type Grid = { cols: number; rows: number };
type Cell = [string, string, string, number?];
type PointerInput = { kind: 'pointer'; type: 'down' | 'up' | 'move'; fine: { x: number; y: number }; button?: 'left' | 'middle' | 'right' }
    | { kind: 'wheel'; by: number };

function color(hex: string, code: number) {
    if (!/^#[a-f0-9]{6}$/i.test(hex)) return '';
    const rgb = parseInt(hex.slice(1), 16);
    return '\x1b[' + code + ';2;' + (rgb >> 16) + ';' + ((rgb >> 8) & 255) + ';' + (rgb & 255) + 'm';
}

function cellRowWidth(text: string) {
    // ASCII, box drawing, block elements, Braille and sextants are one column
    // each. A sextant occupies two UTF-16 code units. For text with marks,
    // emoji or any other character, Pi measures the whole grapheme sequence.
    if (/[^\x20-\x7e\u2500-\u259f\u2800-\u28ff\u{1fb00}-\u{1fb3b}]/u.test(text)) return visibleWidth(text);
    let columns = 0;
    for (const _ of text) columns++;
    return columns;
}

/** Map terminal-local input back to the grid of the last frame actually drawn. */
export class AppSurface {
    private cells = ['Opening MCP App…'];
    private cellWidth = 0;
    private readonly encoded = new WeakMap<Cell[], {width:number; row:string}>();
    private picture?: { png: string; dimensions: ImageDimensions };
    private frame?: Grid;
    private drawn?: { box: Grid; scaleX: number; scaleY: number };
    private imageLines?: { width: number; height: number; lines: string[] };
    private held?: 'left' | 'middle' | 'right';
    private readonly imageId?: number;
    private readonly protocol: ImageProtocol | null;
    private readonly send: (event: PointerInput) => void;
    constructor(protocol: ImageProtocol | null, send: (event: PointerInput) => void) {
        this.protocol = protocol;
        this.send = send;
        if (protocol === 'kitty') this.imageId = allocateImageId();
    }
    setImage(png: string, grid: Grid) {
        const dimensions = getPngDimensions(png.slice(0, 32)); // Only the 24-byte PNG header contains the dimensions.
        if (!dimensions) return;
        this.picture = { png, dimensions };
        this.frame = grid;
        this.invalidate();
    }
    setCells(frame: Cell[][], cols: number) {
        this.cellWidth = 0;
        this.cells = frame.map(line => {
            const cached = this.encoded.get(line);
            if (cached) {
                this.cellWidth = Math.max(this.cellWidth, cached.width);
                return cached.row;
            }
            let row = '', plain = '', foreground = '', background = '', attributes = 0;
            for (const [text, fg, bg, flags = 0] of line) {
                if (flags !== attributes) {
                    // SGR 22 clears bold and dim together. Inverse is independent.
                    if ((flags ^ attributes) & 5) {
                        row += '\x1b[22m';
                        if (flags & 1) row += '\x1b[1m';
                        if (flags & 4) row += '\x1b[2m';
                    }
                    if ((flags ^ attributes) & 2) row += flags & 2 ? '\x1b[7m' : '\x1b[27m';
                    attributes = flags;
                }
                if (fg !== foreground) row += color(fg, 38) || '\x1b[39m';
                if (bg !== background) row += color(bg, 48) || '\x1b[49m';
                foreground = fg;
                background = bg;
                const glyphs = text.replace(/[\x00-\x1f\x7f-\x9f]/g, '');
                row += glyphs;
                plain += glyphs;
            }
            // Measure only the glyphs, once. Parsing every colour escape on
            // every render can cost more than drawing the row.
            const width = cellRowWidth(plain);
            this.cellWidth = Math.max(this.cellWidth, width);
            row += '\x1b[0m';
            this.encoded.set(line, {width, row});
            return row;
        });
        this.frame = { cols, rows: frame.length };
    }
    invalidate() { this.imageLines = undefined; }

    render(width: number, height: number): string[] {
        if (this.picture && this.protocol && this.frame) {
            if (this.imageLines?.width === width && this.imageLines.height === height) return this.imageLines.lines;
            const image = renderImage(this.picture.png, this.picture.dimensions, {
                maxWidthCells: Math.max(1, width - 2), maxHeightCells: height, moveCursor: false, imageId: this.imageId
            });
            if (image) {
                this.drawn = { box: { cols: image.columns, rows: image.rows },
                    scaleX: this.frame.cols / image.columns, scaleY: this.frame.rows / image.rows };
                // Pi reserves every image row. iTerm2 draws from the last reserved row.
                const lines: string[] = Array(image.rows).fill('');
                if (this.protocol === 'iterm2') {
                    const up = image.rows > 1 ? '\x1b[' + (image.rows - 1) + 'A' : '';
                    lines[image.rows - 1] = up + image.sequence;
                } else lines[0] = image.sequence;
                this.imageLines = { width, height, lines };
                return lines;
            }
        }
        // Character cells are clipped, never scaled.
        this.drawn = this.frame && { box: { cols: Math.min(width, this.frame.cols), rows: Math.min(height, this.frame.rows) },
            scaleX: 1, scaleY: 1 };
        const rows = this.cells.slice(0, height);
        return this.frame && width >= this.cellWidth ? rows : rows.map(line => truncateToWidth(line, width));
    }
    handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
        if (!this.drawn) return;
        const { box, scaleX, scaleY } = this.drawn;
        const inside = event.x >= 0 && event.x < box.cols && event.y >= 0 && event.y < box.rows;
        if (!inside && !(this.held && (event.type === 'drag' || event.type === 'release'))) return;
        const fine = {
            x: (event.x + 0.5) * scaleX,
            y: (event.y + 0.5) * scaleY
        };
        const move = () => this.send({ kind: 'pointer', type: 'move', fine, button: this.held });
        switch (event.type) {
            case 'press':
                if (event.button === 'none' || this.held) return;
                this.held = event.button;
                this.send({ kind: 'pointer', type: 'down', fine, button: this.held });
                return { capture: true, render: false };
            case 'release':
                if (!this.held) return;
                this.send({ kind: 'pointer', type: 'up', fine, button: this.held });
                this.held = undefined;
                break;
            case 'move': case 'drag':
                move();
                break;
            case 'wheel':
                move();
                if (event.wheelDelta) this.send({ kind: 'wheel', by: Math.sign(event.wheelDelta) });
                break;
            case 'click':
                // The browser synthesizes its click from the preceding press and release.
                break;
        }
        return { handled: true, render: false };
    }
}

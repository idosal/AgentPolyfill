import { decodeKittyPrintable, isKeyRelease, parseKey } from '@earendil-works/pi-tui';

export function terminalInput(data: string): {text:string} | {key:string} | undefined {
    if (data.startsWith('\x1b[200~') && data.endsWith('\x1b[201~')) {
        return {text:data.slice(6, -6).replace(/\r\n?/g, '\n')};
    }
    if (isKeyRelease(data)) return;
    const key = parseKey(data);
    // The active keyboard layout may produce a different character from the physical key.
    const decoded = decodeKittyPrintable(data);
    if (decoded && /[^\x20-\x7e]/.test(decoded) && !/[\x00-\x1f\x7f-\x9f]/.test(decoded)) return {text:decoded};
    if (key) return {key};
    const text = decoded ?? data;
    if (text && !/[\x00-\x1f\x7f-\x9f]/.test(text)) return {text};
}

/** Name a key from Pi's parser as the renderer expects it. */
export function rendererKey(name: string) {
    const parts = name.split('+');
    const base = parts.pop() || '+';
    if (base === 'clear') return; // The keypad's 5 with Num Lock off. The renderer would type the word.
    const shift = parts.includes('shift');
    const key = base === 'enter' ? 'return' : base === 'space' ? ' ' : base === 'pageUp' || base === 'pageDown' ? base.toLowerCase()
        : shift && /^[a-z]$/.test(base) ? base.toUpperCase() : base;
    return {kind:'key', key, shift, ctrl:parts.includes('ctrl'), meta:parts.includes('alt')};
}

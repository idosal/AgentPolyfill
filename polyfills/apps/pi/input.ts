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

// A file's name on disk, made from the one the server gave (D6, D7): a plain base name on every
// platform, that shows as what it is, and that no other file of the same result has (D9).

import { extname } from 'node:path';
import { UNSEEN } from '../../../tasks/core/src/untrusted.ts';

export { exact as exactly } from '../../../tasks/core/src/untrusted.ts';

/** The most a name takes on disk: file systems allow 255 bytes, and a copy's number has to fit. */
const MAX_BYTES = 200;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\.|$)/i;

function cut(name: string, bytes: number): string {
    if (Buffer.byteLength(name) <= bytes) return name;
    const ext = Buffer.byteLength(extname(name)) <= 20 ? extname(name) : '';
    let stem = '';
    for (const c of name.slice(0, name.length - ext.length)) {
        if (Buffer.byteLength(stem + c + ext) > bytes) break;
        stem += c;
    }
    return stem + ext;
}

export function safeName(given: string | undefined, fallback?: string): string {
    let name = (given ?? '').normalize('NFC').split(/[/\\]/).at(-1)!;
    name = name.replace(UNSEEN, '').replace(/[<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim();
    // A leading dot hides a file, and Windows drops trailing dots and spaces.
    name = cut(name, MAX_BYTES).replace(/[. ]+$/, '');
    if (!name) return fallback === undefined ? 'file' : safeName(fallback);
    if (name.startsWith('.')) name = `_${name.replace(/^\.+/, '')}`;
    return WINDOWS_DEVICE.test(name) ? `_${name}` : name;
}

/** The name, or the name with a number, that isn't in `taken` yet, on a file system that ignores case. It is then. */
export function uniqueName(name: string, taken: Set<string>): string {
    const ext = extname(name);
    const stem = name.slice(0, name.length - ext.length);
    let out = name;
    for (let n = 2; taken.has(out.normalize('NFKC').toLowerCase()); n++) out = `${stem}-${n}${ext}`;
    taken.add(out.normalize('NFKC').toLowerCase());
    return out;
}

import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export function bundleSettings(folder: string): { ask: boolean; combine: boolean } {
    const file = join(folder, 'bundle.json');
    const invalid = { ask: true, combine: false };
    let fd: number;
    try {
        if (!lstatSync(file).isFile()) return invalid;
        fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { ask: false, combine: true } : invalid;
    }
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > 16_384) return invalid;
        const bytes = Buffer.alloc(16_385);
        let length = 0;
        while (length < bytes.length) {
            const count = readSync(fd, bytes, length, bytes.length - length, null);
            if (!count) break;
            length += count;
        }
        if (length === bytes.length) return invalid;
        const settings = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
        if (
            !settings ||
            typeof settings !== 'object' ||
            Array.isArray(settings) ||
            (Object.hasOwn(settings, 'ask') && typeof settings.ask !== 'boolean') ||
            (Object.hasOwn(settings, 'combine') && typeof settings.combine !== 'boolean')
        )
            return invalid;
        return { ask: settings.ask ?? false, combine: settings.combine ?? true };
    } catch {
        return invalid;
    } finally {
        closeSync(fd);
    }
}

export const ownerKey = (owner: string) => createHash('sha256').update(owner).digest('hex');
/** Keep an owner label on one line, including when OpenCode accepts a control or a delimiter in its ID. */
export const ownerLabel = (owner: string) => owner.replace(/[^A-Za-z0-9._@/ -]/gu, (c) => '\\u{' + c.codePointAt(0)!.toString(16) + '}');
export const choicePath = (base: string, owner: string) => join(base, 'choices', ownerKey(owner), 'answer');

export function readChoice(file: string): boolean | undefined {
    try {
        return lstatSync(file).isFile() && lstatSync(file).size === 3 && readFileSync(file, 'utf8') === 'on\n';
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : false;
    }
}

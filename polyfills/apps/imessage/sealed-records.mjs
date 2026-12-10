import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function sealedRecords(key, scope) {
    function seal(label, data) {
        const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(JSON.stringify([scope, label])));
        const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    }
    function open(label, raw) {
        const bytes = Buffer.from(raw), cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12));
        cipher.setAAD(Buffer.from(JSON.stringify([scope, label])));
        cipher.setAuthTag(bytes.subarray(12,28));
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
    }
    return {seal, open};
}

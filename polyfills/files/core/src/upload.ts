// The model supplies paths. Only this module opens them and constructs wire file arguments.
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type BigIntStats } from 'node:fs';
import { open } from 'node:fs/promises';
import { Agent as HttpAgent, request as httpRequest } from 'node:http';
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https';
import { basename, dirname, extname, join, posix, win32 } from 'node:path';
import { LocalError } from '../../../tasks/core/src/untrusted.ts';
import { lookupOnly, refuseLiteral } from './addresses.ts';
import type { Limits } from './download.ts';
import { checkWindowsDrive } from './windows-drive.ts';
import { bindFiles } from './schema.ts';
import { readUploadTarget, requestFor, type Origin, type Request, type UploadTarget } from './targets.ts';

type Json = Record<string, unknown>;
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
const TYPES: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', html: 'text/html', json: 'application/json', xml: 'application/xml', pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

type File = { path: string; revision: string; contentHash: string; at: string[]; digest: boolean; input: Json & { id: string; name: string; mimeType: string; size: number }; bytes?: Buffer };
function revision(stat: BigIntStats) {
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('-');
}

/** Classify both the supplied spelling and its base before resolving anything on disk. */
export function localAbsolute(path: string, cwd?: string, platform = process.platform) {
    const paths = platform === 'win32' ? win32 : posix;
    const check = (value: string) => {
        if (/^[\\/]{2}/.test(value) || /^[a-z][a-z\d+.-]+:[\\/]{2}/i.test(value)) throw new LocalError('Use a local drive. A network path or device namespace cannot be inspected');
        if (platform === 'win32' && win32.parse(value).root && !/^[a-z]:[\\/]/i.test(value))
            throw new LocalError('Use an absolute local drive path or a path relative to the session directory');
        const segments = value.split(platform === 'win32' ? /[\\/]/ : '/');
        if (segments.includes('..') || (platform === 'win32' && segments.some(s => s !== '.' && /[. ]$/.test(s))))
            throw new LocalError('Use a path without a .. parent segment');
    };
    check(path);
    if (paths.isAbsolute(path)) return paths.normalize(path);
    if (!cwd) throw new LocalError('Use an absolute local file path in this session');
    check(cwd);
    if (!paths.isAbsolute(cwd)) throw new LocalError('Use an absolute local file path in this session');
    return paths.resolve(cwd, path);
}

export function inspectFile(path: string, cwd?: string) {
    const absolute = localAbsolute(path, cwd);
    try {
        if (process.platform === 'win32') checkWindowsDrive(absolute);
        const canonical = join(realpathSync(dirname(absolute)), basename(absolute));
        localAbsolute(canonical);
        const stat = lstatSync(canonical, { bigint: true });
        if (!stat.isFile()) throw new LocalError('Only regular files can be sent. A directory, symbolic link or special file cannot be sent');
        return { path: canonical, revision: revision(stat), size: Number(stat.size) };
    } catch (e) {
        if (e instanceof LocalError) throw e;
        throw new LocalError('The local file could not be inspected. Use an absolute local file path in this session');
    }
}

const openFlags = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;

function checkRevision(stat: BigIntStats, expected: string) {
    if (!stat.isFile() || revision(stat) !== expected) throw new LocalError('The file changed while approval was pending');
}

/** Read only the validated byte count, through one descriptor, before issuing a question. */
function hashFile(file: ReturnType<typeof inspectFile>) {
    const fd = openSync(file.path, openFlags);
    try {
        checkRevision(fstatSync(fd, {bigint:true}), file.revision);
        const hash = createHash('sha256');
        const buffer = Buffer.alloc(Math.min(file.size, 64 * 1024));
        for (let pos = 0; pos < file.size;) {
            const n = readSync(fd, buffer, 0, Math.min(buffer.length, file.size - pos), pos);
            if (!n) throw new LocalError('The file changed while it was being read');
            hash.update(buffer.subarray(0, n));
            pos += n;
        }
        checkRevision(fstatSync(fd, {bigint:true}), file.revision);
        return hash.digest('base64url');
    } finally { closeSync(fd); }
}

export function prepare(schema: Json, given: Json, cwd: string | undefined, offer: { upload: boolean; maxInlineBytes: number }, limits: Limits) {
    const files: File[] = [];
    let total = 0;
    const args = bindFiles(schema, given, (path, slot, at) => {
        const file = inspectFile(path, cwd);
        const name = basename(file.path);
        const ext = extname(name).slice(1).toLowerCase();
        const mimeType = Object.hasOwn(TYPES, ext) ? TYPES[ext]! : 'application/octet-stream';
        if (slot.accept?.length && !slot.accept.some(a => {
            const accept = a.toLowerCase();
            if (accept.startsWith('.')) return name.toLowerCase().endsWith(accept);
            return accept === '*/*' || accept === mimeType || accept.endsWith('/*') && mimeType.startsWith(accept.slice(0,-1));
        })) throw new LocalError('The file type is outside the argument’s accept list');
        if (slot.maxSize !== undefined && file.size > slot.maxSize) throw new LocalError('The file exceeds the argument’s maxSize');
        total += file.size;
        if (files.length >= limits.files || total > Math.min(limits.bytes, MAX_UPLOAD_BYTES)) throw new LocalError('The files exceed the upload count or total byte limit');
        const input = { id: 'file-' + (files.length + 1), name, size: file.size, mimeType };
        files.push({ ...file, contentHash: hashFile(file), input, digest: slot.digest, at });
        return input;
    });
    const inline = total === 0 || total <= offer.maxInlineBytes;
    if (!inline && !offer.upload) throw new LocalError('The files exceed the server’s maxInlineBytes and it does not advertise out-of-band upload');
    const summary = files.map(f => ({ argument: f.at, path: f.path, size: f.input.size + ' bytes', type: f.input.mimeType }));
    const binding = files.length ? createHash('sha256').update(JSON.stringify(files.map(f => [f.at, f.path, f.revision, f.contentHash]))).digest('hex') : '';
    return { files, args, inline, summary, binding };
}

export type Prepared = ReturnType<typeof prepare>;

/** Reopen the regular file without following its final component; read a bounded, immutable copy. */
export async function loadFiles(plan: Prepared, signal: AbortSignal) {
    for (const file of plan.files) {
        if (process.platform === 'win32') checkWindowsDrive(file.path);
        const handle = await open(file.path, openFlags).catch(() => { throw new LocalError('The approved file could not be opened'); });
        try {
            const verify = async () => {
                const stat = await handle.stat({ bigint: true });
                checkRevision(stat, file.revision);
            };
            await verify();
            const bytes = Buffer.alloc(file.input.size);
            let offset = 0;
            while (offset < bytes.length) {
                signal.throwIfAborted();
                const { bytesRead } = await handle.read(bytes, offset, Math.min(bytes.length - offset, 1024 * 1024), offset);
                if (!bytesRead) throw new LocalError('The file changed while it was being read');
                offset += bytesRead;
            }
            await verify();
            const hash = createHash('sha256').update(bytes).digest('base64url');
            if (hash !== file.contentHash) throw new LocalError('The file changed while approval was pending');
            if (file.digest) file.input.digest = { algorithm: 'sha-256', value: hash };
            if (bytes.length && plan.inline) file.input.data = bytes.toString('base64');
            else if (bytes.length) file.bytes = bytes;
        } finally { await handle.close(); }
    }
}

function transfer(file: File, target: UploadTarget, request: Request, signal: AbortSignal, idleMs: number) {
    const headers: Record<string, string | string[]> = Object.create(null);
    for (const [key, value] of request.headers) {
        const lower = key.toLowerCase(), old = headers[lower];
        headers[lower] = old === undefined ? value : Array.isArray(old) ? [...old, value] : [old, value];
    }
    const chunks: Buffer[] = [];
    if (target.form) {
        const boundary = randomBytes(24).toString('hex');
        headers['content-type'] = 'multipart/form-data; boundary=' + boundary;
        for (const { name, value } of target.form.fields) chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
        const base = file.input.name.split(/[/\\]/).at(-1);
        const filename = base && base !== '.' && base !== '..' ? base.replaceAll('"','%22').replaceAll('\r','%0D').replaceAll('\n','%0A') : 'file';
        chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${target.form.fileField}"; filename="${filename}"\r\nContent-Type: ${file.input.mimeType}\r\n\r\n`), file.bytes!, Buffer.from(`\r\n--${boundary}--\r\n`));
    } else chunks.push(file.bytes!);
    headers['content-length'] = String(chunks.reduce((n, b) => n + b.length, 0));
    if (request.only) refuseLiteral(request.url, request.only);
    return new Promise<void>((done, fail) => {
        const options = { method: target.method, headers, signal, lookup: request.only ? lookupOnly(request.only) : undefined };
        const req = request.url.protocol === 'https:' ? httpsRequest(request.url, { ...options, agent: new HttpsAgent() }) : httpRequest(request.url, { ...options, agent: new HttpAgent() });
        const timeout = () => req.destroy(new LocalError('The storage connection timed out'));
        const first = setTimeout(timeout, idleMs);
        req.on('socket', socket => socket.once('connect', () => clearTimeout(first)));
        req.setTimeout(idleMs, timeout);
        req.once('close', () => clearTimeout(first));
        req.once('error', () => fail(new LocalError('The storage connection failed')));
        req.once('response', res => {
            const status = res.statusCode ?? 0;
            res.destroy();
            if (status >= 200 && status < 300 && req.writableFinished) done();
            else fail(new LocalError('Storage did not accept the complete transfer (HTTP ' + status + ')'));
        });
        for (const chunk of chunks) req.write(chunk);
        req.end();
    });
}

/** Validate the entire batch before sending its first byte. No failed request is replayed. */
export async function sendUploads(result: Json, plan: Prepared, from: Origin, signal: AbortSignal, limits: Limits) {
    const pending = new Map(plan.files.filter(f => f.bytes).map(f => [f.input.id, f]));
    if (!pending.size || !Array.isArray(result.uploads) || result.uploads.length !== pending.size || typeof result.requestState !== 'string') throw new LocalError('The server returned an invalid upload request');
    if (result.inputRequests !== undefined && result.inputRequests !== null) throw new LocalError('The server asked questions in its upload request, which it may not');
    const batch = result.uploads.map(raw => {
        const target = readUploadTarget(raw);
        if ('refused' in target) throw new LocalError(target.refused);
        const file = pending.get(target.fileId);
        if (!file) throw new LocalError('The server repeated or requested an unexpected file');
        pending.delete(target.fileId);
        const request = requestFor(target, from);
        if ('refused' in request) throw new LocalError(request.refused);
        if (request.only) refuseLiteral(request.url, request.only);
        return { file, target, request };
    });
    const active = AbortSignal.any([signal, AbortSignal.timeout(limits.totalMs)]);
    const fresh = (t: UploadTarget) => { if (t.expiresAt !== undefined && t.expiresAt <= Date.now()) throw new LocalError('The upload target expired'); };
    for (const { target } of batch) fresh(target);
    for (const { file, target, request } of batch) {
        active.throwIfAborted();
        fresh(target);
        await transfer(file, target, request, active, limits.idleMs);
    }
    active.throwIfAborted();
    return result.requestState;
}

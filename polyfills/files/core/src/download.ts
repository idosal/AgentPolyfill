// Fetches the files a tool returned and keeps the ones that check out. Rule ids are the ones in
// ../docs/client-rules.md.

import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, open as openFile, rm, unlink } from 'node:fs/promises';
import { Agent as HttpAgent, get as httpGet, type IncomingMessage } from 'node:http';
import { Agent as HttpsAgent, get as httpsGet } from 'node:https';
import { join } from 'node:path';
import { Transform, type Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { describeError, LocalError } from '../../../tasks/core/src/untrusted.ts';
import { lookupOnly, refuseLiteral } from './addresses.ts';
import { PLUGIN } from './identity.ts';
import { safeName, uniqueName } from './names.ts';
import { FILES_EXTENSION, MAX_LISTED, readTarget, requestFor, type DownloadTarget, type Origin, type Refused, type Request } from './targets.ts';

export type Limits = {
    /** The most one result's files may take on disk, and so the most one file may. */
    bytes: number;
    /** The most files fetched for one result. */
    files: number;
    /** How long one result's downloads may run, and how long one may send nothing. */
    totalMs: number;
    idleMs: number;
};
export const LIMITS: Limits = { bytes: 256 * 1024 * 1024, files: 10, totalMs: 10 * 60 * 1000, idleMs: 30 * 1000 };

export type Saved = { path: string; size: number; mimeType: string; digest: boolean };
export type Outcome = { saved: Saved } | { name?: string; notSaved: string };

export type DownloadOptions = {
    from: Origin;
    /** The folder to save in: asked for once, when the first file is about to be fetched. */
    folder: () => Promise<string>;
    limits?: Limits;
    signal?: AbortSignal;
    userAgent?: string;
    fallbackFileName?: string;
    log?: (message: string) => void;
    now?: () => number;
};

const DECODERS: Record<string, () => Duplex> = { gzip: () => createGunzip(), 'x-gzip': () => createGunzip(), deflate: () => createInflate(), br: () => createBrotliDecompress() };

/** The decoders that undo a response's Content-Encoding, last applied first. */
function decodersFor(res: IncomingMessage): Duplex[] {
    const encodings = (res.headers['content-encoding'] ?? '').split(',').map((e) => e.trim().toLowerCase()).filter((e) => e && e !== 'identity');
    if (encodings.length > 2 || encodings.some((e) => !Object.hasOwn(DECODERS, e))) throw new LocalError('it was sent in an encoding this plugin cannot undo');
    return encodings.reverse().map((e) => DECODERS[e]!());
}

/** The response to a target's GET. Never follows a redirect, never reuses a connection, never answers a challenge (T5, T6, C2). */
function open(request: Request, idleMs: number, userAgent: string, signal: AbortSignal): Promise<IncomingMessage> {
    if (request.only) refuseLiteral(request.url, request.only);
    const secure = request.url.protocol === 'https:';
    const headers: Record<string, string | string[]> = { 'user-agent': userAgent, accept: '*/*', 'accept-encoding': 'identity' };
    const set = new Map<string, string[]>();
    for (const [name, value] of request.headers) set.set(name.toLowerCase(), [...(set.get(name.toLowerCase()) ?? []), value]);
    for (const [name, values] of set) headers[name] = values.length > 1 ? values : values[0]!;
    // An agent of its own: no proxy, no pooled connection that skipped the address check.
    const options = { headers, signal, ...(request.only ? { lookup: lookupOnly(request.only) } : {}) };
    return new Promise((done, fail) => {
        const req = secure ? httpsGet(request.url, { ...options, agent: new HttpsAgent() }) : httpGet(request.url, { ...options, agent: new HttpAgent() });
        const silent = () => req.destroy(new LocalError(`its address sent nothing for ${Math.round(idleMs / 1000)} s`));
        // Node's own timeout starts once there is a connection: the first one covers getting it, too.
        const first = setTimeout(silent, idleMs);
        req.on('close', () => clearTimeout(first));
        req.on('response', (res) => {
            clearTimeout(first);
            req.setTimeout(idleMs, silent);
            done(res);
        });
        req.on('error', fail);
    });
}

/**
 * Gives a finished file its name, unless something has it: a link fails on a name that exists. Where the file
 * system has no links, copy into a file we exclusively created so only its owner cleans up a failed copy.
 */
export async function publish(part: string, path: string, hardLink: typeof link = link, o: Pick<DownloadOptions, 'log' | 'signal'> = {}): Promise<void> {
    const there = new LocalError('a file of that name is there already');
    try {
        await hardLink(part, path);
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw there;
        const dest = await openFile(path, 'wx', 0o600).catch((openError) => {
            if (openError.code === 'EEXIST') throw there;
            throw openError;
        });
        try {
            await pipeline(createReadStream(part), dest.createWriteStream(), { signal: o.signal });
        } catch (error) {
            await dest.close().catch(() => {});
            await unlink(path).catch(() => o.log?.('could not remove the incomplete destination file'));
            throw error;
        }
    }
    await unlink(part).catch(() => o.log?.('file saved, but its temporary file could not be removed'));
}

/** Fetches one file into the folder under its name there, or leaves nothing behind (D1, D2, D4, D5, D9, D10). */
export async function fetchFile(target: DownloadTarget, request: Request, folder: string, name: string, o: { idleMs: number; signal: AbortSignal; userAgent?: string; log?: (message: string) => void; /** Told of every byte, as it arrives and as it is kept. */ took?: (arrived: number, kept: number) => void }): Promise<Saved> {
    const part = join(folder, `.${randomBytes(8).toString('hex')}.part`);
    let res: IncomingMessage | undefined;
    try {
        res = await open(request, o.idleMs, o.userAgent ?? PLUGIN, o.signal);
        const status = res.statusCode ?? 0;
        if (status !== 200) throw new LocalError(status >= 300 && status < 400 ? 'its address redirects somewhere else, which the extension does not allow' : status === 401 || status === 403 ? `its address refused the request (HTTP ${status})` : `its address answered HTTP ${status}`);
        const hash = createHash('sha256');
        let size = 0;
        let arrived = 0;
        /** Passes a chunk on while `within` says there may be more. */
        const metered = (within: (chunk: Buffer) => boolean) =>
            new Transform({
                transform(chunk: Buffer, _encoding, done) {
                    const ok = within(chunk);
                    o.took?.(arrived, size);
                    done(ok ? null : new LocalError('it is larger than the server said'), chunk);
                }
            });
        const decoders = decodersFor(res);
        // A compressed file can be a little longer than the file, and no more: one that unpacks to nothing would never end.
        const most = target.size + Math.ceil(target.size / 100) + 65536;
        await pipeline(
            [
                res,
                metered((chunk) => (arrived += chunk.length) <= (decoders.length ? most : target.size)),
                ...decoders,
                metered((chunk) => {
                    hash.update(chunk);
                    return (size += chunk.length) <= target.size;
                }),
                createWriteStream(part, { flags: 'wx', mode: 0o600 })
            ],
            { signal: o.signal }
        );
        if (size !== target.size) throw new LocalError('it is smaller than the server said');
        if (target.digest !== undefined && hash.digest('base64url') !== target.digest) throw new LocalError('its contents do not match the digest the server gave');
        o.signal.throwIfAborted();
        const path = join(folder, name);
        await publish(part, path, link, o);
        return { path, size, mimeType: target.mimeType, digest: target.digest !== undefined };
    } catch (e) {
        await rm(part, { force: true }).catch(() => o.log?.('could not remove the temporary download file'));
        throw e;
    } finally {
        res?.destroy();
    }
}

/** Why a transfer failed, in this plugin's own words: never the address, its headers or the server's text (X1). */
function whyNot(e: unknown, o: { signal?: AbortSignal; timedOut: boolean }): string {
    if (e instanceof LocalError) return e.message;
    if (o.signal?.aborted) return 'the call was cancelled';
    if (o.timedOut) return 'it took too long';
    const code = (e as { code?: unknown })?.code;
    if (code === 'ABORT_ERR' || code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ECONNRESET') return 'the connection ended before the whole file arrived';
    if (typeof code === 'string' && code.startsWith('Z_')) return 'its encoding is broken';
    if (typeof code === 'string' && /^(CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_)/.test(code)) return 'its address has no valid certificate';
    return describeError(e);
}

/** Fetches a result's files in the order the server listed them, one at a time. */
export async function downloadAll(targets: (DownloadTarget | Refused)[], o: DownloadOptions): Promise<Outcome[]> {
    const limits = o.limits ?? LIMITS;
    const out: Outcome[] = [];
    const taken = new Set<string>();
    const deadline = AbortSignal.timeout(limits.totalMs);
    const signal = o.signal ? AbortSignal.any([o.signal, deadline]) : deadline;
    let left = limits.bytes;
    for (const [i, target] of targets.entries()) {
        if ('refused' in target) {
            out.push({ notSaved: target.refused });
            continue;
        }
        const no = (why: string) => out.push({ ...(target.name === undefined ? {} : { name: target.name }), notSaved: why });
        if (i >= limits.files) {
            no(`only the first ${limits.files} files of a result are fetched`);
            continue;
        }
        if (target.expiresAt !== undefined && target.expiresAt <= (o.now ?? Date.now)()) {
            no('its address has expired');
            continue;
        }
        if (target.size > left) {
            no(`it would take this result's files past the limit of ${mb(limits.bytes)}`);
            continue;
        }
        const request = requestFor(target, o.from);
        if ('refused' in request) {
            no(request.refused);
            continue;
        }
        // What a file that fails took counts too, as it arrived: it may have unpacked to nothing.
        let took = 0;
        try {
            signal.throwIfAborted();
            const saved = await fetchFile(target, request, await o.folder(), uniqueName(safeName(target.name, o.fallbackFileName), taken), { idleMs: limits.idleMs, signal, userAgent: o.userAgent, log: o.log, took: (...n) => (took = Math.max(...n)) });
            took = saved.size;
            out.push({ saved });
        } catch (e) {
            no(whyNot(e, { signal: o.signal, timedOut: deadline.aborted }));
        }
        left -= took;
    }
    return out;
}

export const mb = (bytes: number): string => (bytes >= 1024 * 1024 ? `${+(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${+(bytes / 1024).toFixed(1)} KB` : `${bytes} bytes`);

/** The parameters of an address that are its credential, whatever else is in it. */
const SIGNS = /sig|token|key|secret|cred|auth|pass/i;
const PUBLIC_HEADERS = new Set(['accept', 'content-type', 'date', 'if-modified-since', 'if-unmodified-since', 'x-ms-version']);

/**
 * Addresses, query credentials and non-public header values, including those on refused targets (K5, X1).
 * An oversized list cannot be scrubbed completely.
 */
export function targetSecrets(result: Record<string, unknown>, from: Origin, downloads?: string): string[] | undefined {
    const files = (result._meta as Record<string, unknown> | undefined)?.[FILES_EXTENSION] as { downloads?: unknown } | undefined | null;
    const raw = Array.isArray(files?.downloads) ? (files.downloads as unknown[]) : [];
    if (raw.length > MAX_LISTED) return undefined;
    const out: unknown[] = [];
    const found = new Set<string>();
    for (const entry of raw) {
        if (typeof entry !== 'object' || entry === null) continue;
        const t = entry as Record<string, unknown>;
        out.push(t.url, t.path);
        if (typeof t.headers === 'object' && t.headers !== null) {
            for (const [name, value] of Object.entries(t.headers)) {
                if (typeof value === 'string' && value.length && !PUBLIC_HEADERS.has(name.toLowerCase())) found.add(value);
            }
        }
        if (typeof t.url === 'string' && URL.canParse(t.url)) {
            const { search, searchParams } = new URL(t.url);
            out.push(search);
            // A value that is the file's name, as in `?filename=`, isn't a secret. One that signs the address always is.
            const isName = (v: string) => typeof t.name === 'string' && t.name !== '' && (t.name.includes(v) || v.includes(t.name));
            for (const [name, value] of searchParams) if (SIGNS.test(name) || (value.length >= 16 && !isName(value))) out.push(value);
        }
        const read = readTarget(entry);
        const request = 'refused' in read ? read : requestFor(read, from);
        if (!('refused' in request)) out.push(request.url.href);
    }
    for (const s of out) if (typeof s === 'string' && s.length >= 8 && !downloads?.includes(s)) found.add(s);
    // Longest first, so an address isn't left half replaced by its own path.
    return found.size > 1000 ? undefined : [...found].sort((a, b) => b.length - a.length);
}

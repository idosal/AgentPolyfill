// What a server says about the files a tool returned, checked against the Files extension's rules
// before anything is fetched. Rule ids are the ones in ../docs/client-rules.md.

import { isIP } from 'node:net';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export const FILES_EXTENSION = 'io.modelcontextprotocol/files';
/** The first protocol revision the extension is defined for. */
export const FIRST_REVISION = '2026-07-28';
/** These settings stay the same throughout a logical call. */
export const CLIENT_CAPABILITIES: Json = { extensions: { [FILES_EXTENSION]: { upload: {}, download: {} } } };

/** Whether a server's capabilities let this client use the extension, and why not (K0, K2, K3, K4). */
export function offerOf(capabilities: unknown, revision: string | undefined): { offered: true; upload: boolean; maxInlineBytes: number } | { offered: false; why: string } {
    const extensions = isObject(capabilities) ? capabilities.extensions : undefined;
    const settings = isObject(extensions) ? extensions[FILES_EXTENSION] : undefined;
    if (!isObject(settings)) return { offered: false, why: 'it does not offer the Files extension' };
    if ((revision ?? '') < FIRST_REVISION) return { offered: false, why: `the Files extension is defined from protocol revision ${FIRST_REVISION} on, and this server speaks an earlier one` };
    if (settings.revision !== undefined && settings.revision !== null) return { offered: false, why: 'it offers a revision of the experimental Files extension that this plugin does not know' };
    return { offered: true, upload: isObject(settings.upload), maxInlineBytes: typeof settings.maxInlineBytes === 'number' && Number.isSafeInteger(settings.maxInlineBytes) && settings.maxInlineBytes > 0 ? settings.maxInlineBytes : 0 };
}

export type DownloadTarget = {
    name?: string;
    mimeType: string;
    size: number;
    /** SHA-256 over the whole file, base64url without padding. */
    digest?: string;
    url?: URL;
    path?: string;
    headers: [string, string][];
    credentials: 'omit' | 'include';
    /** In milliseconds. Advisory: the latest time to start. */
    expiresAt?: number;
};
export type Refused = { refused: string };

const MEMBERS = new Set(['name', 'mimeType', 'size', 'digest', 'url', 'path', 'headers', 'credentials', 'expiresAt', '_meta']);
const DIGEST_MEMBERS = new Set(['algorithm', 'value', '_meta']);
const PATH = /^(?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9\-_~.]+)+$/;
const DIGEST = /^[A-Za-z0-9_-]{43}$/;
const DATE = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;
/** The time of an RFC 3339 date, if there is such a day and hour: `Date.parse` takes 30 February for 2 March. */
function timeOf(v: unknown): number | undefined {
    if (typeof v !== 'string' || !DATE.test(v)) return undefined;
    const [year, month, day, hour] = v.split(/[-Tt:]/).map(Number) as [number, number, number, number];
    const time = Date.parse(v);
    return day <= new Date(Date.UTC(year, month, 0)).getUTCDate() && hour < 24 && !Number.isNaN(time) ? time : undefined;
}
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE = /^(?:[\x21-\x7e\x80-\xff](?:[\t \x21-\x7e\x80-\xff]*[\x21-\x7e\x80-\xff])?)?$/;

/** Fetch's forbidden request headers, with the two the extension names itself. */
const FORBIDDEN = new Set(['authorization', 'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'access-control-request-private-network', 'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'permissions-policy', 'referer', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via']);
const METHOD_OVERRIDE = new Set(['x-http-method', 'x-http-method-override', 'x-method-override']);
/** Refused as well where the request goes to the server's own address (T4). */
const REWRITE = new Set(['forwarded', 'x-original-url', 'x-rewrite-url', ...METHOD_OVERRIDE]);

function forbidden(name: string, value: string): boolean {
    const n = name.toLowerCase();
    if (FORBIDDEN.has(n) || n.startsWith('proxy-') || n.startsWith('sec-')) return true;
    return METHOD_OVERRIDE.has(n) && value.split(',').some((m) => /^\s*(?:connect|trace|track)\s*$/i.test(m));
}

/** A member whose value is null is absent. */
const present = (o: Json, key: string): unknown => (Object.hasOwn(o, key) && o[key] !== null ? o[key] : undefined);
const onlyDefines = (o: Json, members: Set<string>) => Object.keys(o).every((k) => members.has(k) || o[k] === null);

function absoluteUrl(v: string): URL | undefined {
    // Read before WHATWG parsing, which drops whitespace and turns backslashes into slashes.
    const m = /^https?:\/\/([^/?#]+)/i.exec(v);
    // eslint-disable-next-line no-control-regex
    if (!m || m[1]!.includes('@') || /[\u0000- \u007f\\]/.test(v)) return undefined;
    try {
        return new URL(v);
    } catch {
        return undefined;
    }
}

/** One entry of `downloads`, or why it is refused (T1 to T4, apart from what depends on the server). */
export function readTarget(v: unknown): DownloadTarget | Refused {
    const no = (why: string): Refused => ({ refused: why });
    if (!isObject(v)) return no('it is not a download target');
    if (!onlyDefines(v, MEMBERS)) return no('it has a member the extension does not define');

    const name = present(v, 'name');
    const mimeType = present(v, 'mimeType');
    const size = present(v, 'size');
    const credentials = present(v, 'credentials');
    if (name !== undefined && typeof name !== 'string') return no('its name is not text');
    if (typeof mimeType !== 'string') return no('it has no mimeType');
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return no('its size is not a whole number of bytes');
    if (credentials !== 'omit' && credentials !== 'include') return no('its credentials are neither "omit" nor "include"');

    const digest = present(v, 'digest');
    let sha256: string | undefined;
    if (digest !== undefined) {
        if (!isObject(digest) || !onlyDefines(digest, DIGEST_MEMBERS) || present(digest, 'algorithm') !== 'sha-256') return no('its digest is not a SHA-256 one');
        const value = present(digest, 'value');
        if (typeof value !== 'string' || !DIGEST.test(value)) return no('its digest is not a SHA-256 one');
        sha256 = value;
    }

    const address = readAddress(v);
    if ('refused' in address) return address;
    return { ...address, mimeType, size, ...(name === undefined ? {} : { name }), ...(sha256 ? { digest: sha256 } : {}) };
}

type AddressFields = Pick<DownloadTarget, 'url' | 'path' | 'headers' | 'credentials' | 'expiresAt'>;
function readAddress(v: Json): AddressFields | Refused {
    const no = (refused: string) => ({ refused });
    const credentials = present(v, 'credentials');
    if (credentials !== 'include' && credentials !== 'omit') return no('its credentials are neither "omit" nor "include"');
    const expires = present(v, 'expiresAt');
    const expiresAt = timeOf(expires);
    if (expires !== undefined && expiresAt === undefined) return no('its expiresAt is not a date with a time zone');

    const rawUrl = present(v, 'url');
    const path = present(v, 'path');
    if ((rawUrl === undefined) === (path === undefined)) return no('it does not have exactly one of url and path');
    const url = typeof rawUrl === 'string' ? absoluteUrl(rawUrl) : undefined;
    if (rawUrl !== undefined && !url) return no('its url is not an absolute https address');
    if (path !== undefined && (typeof path !== 'string' || !PATH.test(path))) return no('its path is not one the extension allows');

    const rawHeaders = present(v, 'headers');
    if (rawHeaders !== undefined && !isObject(rawHeaders)) return no('its headers are not an object');
    const headers: [string, string][] = [];
    for (const [h, value] of Object.entries(rawHeaders ?? {})) {
        if (value === null) continue;
        if (typeof value !== 'string' || !HEADER_NAME.test(h) || !HEADER_VALUE.test(value)) return no('one of its headers is not a valid HTTP header');
        if (forbidden(h, value)) return no('it sets a header a server may not set');
        if ((path !== undefined || credentials === 'include') && (REWRITE.has(h.toLowerCase()) || h.toLowerCase().startsWith('x-forwarded-'))) return no('it sets a forwarding header on a request to the server\'s own address');
        headers.push([h, value]);
    }
    return { credentials, headers, ...(url ? { url } : {}), ...(typeof path === 'string' ? { path } : {}), ...(expiresAt === undefined ? {} : { expiresAt }) };
}

/** The most entries of one result that are read. More than any tool returns, and little enough to check. */
export const MAX_LISTED = 100;

/** The download targets of a tool result, each read or refused. */
export function downloadsOf(result: Json): (DownloadTarget | Refused)[] {
    const files = isObject(result._meta) ? present(result._meta, FILES_EXTENSION) : undefined;
    if (files === undefined) return [];
    const downloads = isObject(files) ? present(files, 'downloads') : undefined;
    if (!Array.isArray(downloads)) return [{ refused: 'the server\'s list of files is not one the extension defines' }];
    if (downloads.length > MAX_LISTED) return [{ refused: 'the server lists more files than this plugin reads' }];
    return downloads.map(readTarget);
}

/** Where a target's bytes come from, for the connection its result came over. */
export type Origin = {
    /** The address MCP requests went to, after any redirect. Absent over stdio. */
    mcpAddress?: URL;
    /** The Authorization header sent on them, if there is one. */
    authorization?: string;
    /** The operator's allowlist. When set, `omit` addresses outside it are refused, and it alone may permit loopback http or an address that isn't public. */
    allowed?: ReadonlySet<string>;
};
export type Request = {
    url: URL;
    headers: [string, string][];
    /** Which addresses the connection may be made to (A1): public ones, or, where plain http is allowed for being on this computer, loopback ones. */
    only?: 'public' | 'loopback';
};

export function isLoopback(url: URL): boolean {
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host.endsWith('.localhost') || (isIP(host) === 4 && host.startsWith('127.')) || host === '::1';
}

/** The request a target asks for, or why this client doesn't make it (T2, T7, C1 to C3, A1, P1 to P3, X2). */
export function requestFor(target: AddressFields, from: Origin): Request | Refused {
    const headers = [...target.headers];
    const include = target.credentials === 'include';
    const mcp = from.mcpAddress;
    if (!mcp && (!target.url || include)) return { refused: 'a local server may only give an address of its own, with no credentials' };
    if (include && from.authorization) headers.push(['Authorization', from.authorization]);

    if (target.path !== undefined) {
        const url = new URL(mcp!.href);
        url.hash = '';
        url.pathname = url.pathname.replace(/\/$/, '') + target.path;
        if (url.protocol === 'https:' || from.allowed?.has(url.origin)) return { url, headers };
        return isLoopback(url) ? { url, headers, only: 'loopback' } : { refused: 'the server is reached over plain http, so the file would be too' };
    }

    const url = target.url!;
    const listed = from.allowed?.has(url.origin) ?? false;
    if (url.protocol !== 'https:' && !(listed && isLoopback(url))) return { refused: isLoopback(url) ? 'its address is plain http on this computer, and MCP_FILES_ORIGINS doesn\'t list it' : 'its address is not an https one' };
    if (include && url.origin !== mcp!.origin) return { refused: 'it asks for the server\'s credential to be sent to another address' };
    if (!include && from.allowed && !listed) return { refused: 'its address is not in your list of allowed ones' };
    return { url, headers, ...(url.protocol !== 'https:' ? { only: 'loopback' as const } : listed ? {} : { only: 'public' as const }) };
}

export type UploadTarget = AddressFields & {
    fileId: string;
    method: 'PUT' | 'POST';
    form?: { fields: { name: string; value: string }[]; fileField: string };
};
const UPLOAD_KEYS = new Set(['fileId', 'method', 'form', 'url', 'path', 'headers', 'credentials', 'expiresAt', '_meta']);
const FORM_KEYS = new Set(['fields', 'fileField', '_meta']);
const FIELD_KEYS = new Set(['name', 'value', '_meta']);
const formName = (v: unknown): v is string => typeof v === 'string' && !!v && !/["\\\x00-\x1f\x7f-\x9f]/.test(v);

export function readUploadTarget(v: unknown): UploadTarget | Refused {
    const no = (refused: string) => ({ refused });
    if (!isObject(v) || !onlyDefines(v, UPLOAD_KEYS) || typeof v.fileId !== 'string') return no('the upload target has invalid members');
    const address = readAddress(v);
    if ('refused' in address) return address;
    const method = present(v, 'method') ?? 'PUT';
    if (method !== 'PUT' && method !== 'POST') return no('the upload method must be PUT or POST');
    const form = present(v, 'form');
    const target: UploadTarget = { ...address, method, fileId: v.fileId };
    if (form === undefined) return target;
    if (method !== 'POST' || address.headers.some(([k]) => /^(content-(type|encoding|range|digest)|repr-digest)$/i.test(k))) return no('the multipart target has an incompatible method or header');
    if (!isObject(form) || !onlyDefines(form, FORM_KEYS) || !formName(form.fileField) || !Array.isArray(form.fields)) return no('the multipart form is invalid');
    const fields = [];
    for (const f of form.fields) {
        if (!isObject(f) || !onlyDefines(f, FIELD_KEYS) || !formName(f.name) || f.name === form.fileField || typeof f.value !== 'string' || /[\r\n\0]/.test(f.value)) return no('a multipart form field is invalid');
        fields.push({ name: f.name, value: f.value });
    }
    return { ...target, form: { fileField: form.fileField, fields } };
}

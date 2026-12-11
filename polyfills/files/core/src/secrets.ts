// Target credentials belong to one host session. A replacement client for that session can share its memory.
export type TargetMemory = { targets: string[] };
type Hide = (text: string) => string;

// Keep exact-only values in the string history shared with the Hermes Python bridge.
// Raw credentials (including values beginning with this prefix) still receive normal scrubbing.
const EXACT = '\u0000exact:';

export function hideTargets(text: string, targets: readonly string[], exactValues = true): string {
    const marker = '[download address]';
    for (const secret of targets) {
        if (exactValues && secret.startsWith(EXACT) && text === secret.slice(EXACT.length)) return marker;
        if (!text.includes(secret)) continue;
        // A short header value may occur in the replacement itself, including on a second scrub.
        text = marker.includes(secret)
            ? text.split(marker).map((s) => s.replaceAll(secret, marker)).join(marker)
            : text.replaceAll(secret, marker);
    }
    return text;
}

/** Check the original keys and values: a quote or backslash in a credential changes when JSON is written. */
export function holdsSecret(value: unknown, hide: Hide, hideKey = hide): boolean {
    if (typeof value === 'string' || typeof value === 'number') return hide(String(value)) !== String(value);
    if (typeof value !== 'object' || value === null) return false;
    return Object.entries(value).some(([key, v]) => hideKey(key) !== key || holdsSecret(v, hide, hideKey));
}

/** Retain addresses and credentials from an upload handshake, including a refused second batch. */
export function uploadSecrets(result: Record<string, unknown>, endpoint: URL | undefined, fileTypes: ReadonlyMap<string, string>): string[] {
    const found = new Set<string>();
    const add = (value: unknown) => {
        if (typeof value === 'string' && value) found.add(value);
    };
    const stagingValue = (v: unknown, name = '') => {
        const credential = /token|secret|signature|credential|password|authorization|cookie|policy|(?:^|[-_])(?:sig|key|pin)(?:$|[-_])/i.test(name);
        if (typeof v === 'string' && v) add(v.length < 12 && !credential ? EXACT + v : v);
    };
    stagingValue(result.requestState);
    for (const raw of Array.isArray(result.uploads) ? result.uploads : []) {
        if (typeof raw !== 'object' || !raw) continue;
        add(raw.url);
        add(raw.path);
        if (typeof raw.url === 'string' && URL.canParse(raw.url)) {
            const url = new URL(raw.url);
            add(url.href);
            add(url.search);
            for (const [key, value] of url.searchParams) stagingValue(value, key);
        }
        if (endpoint && typeof raw.path === 'string' && raw.path.startsWith('/')) {
            const url = new URL(endpoint);
            url.hash = '';
            url.pathname = url.pathname.replace(/\/$/, '') + raw.path;
            add(url.href);
        }
        if (raw.headers && typeof raw.headers === 'object') {
            for (const [name, value] of Object.entries(raw.headers)) {
                // The person already saw this exact MIME type before the initial call.
                if (name.toLowerCase() === 'content-type' && value === fileTypes.get(raw.fileId)) continue;
                stagingValue(value, name);
            }
        }
        if (Array.isArray(raw.form?.fields)) for (const field of raw.form.fields) stagingValue(field?.value, typeof field?.name === 'string' ? field.name : '');
    }
    return [...found];
}

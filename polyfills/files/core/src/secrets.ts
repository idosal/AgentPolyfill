// Target credentials belong to one host session. A replacement client for that session can share its memory.
export type TargetMemory = { targets: string[] };
type Hide = (text: string) => string;

export function hideTargets(text: string, targets: readonly string[]): string {
    const marker = '[download address]';
    for (const secret of targets) {
        if (!text.includes(secret)) continue;
        // A short header value may occur in the replacement itself, including on a second scrub.
        text = marker.includes(secret)
            ? text.split(marker).map((s) => s.replaceAll(secret, marker)).join(marker)
            : text.replaceAll(secret, marker);
    }
    return text;
}

/** Check the original keys and values: a quote or backslash in a credential changes when JSON is written. */
export function holdsSecret(value: unknown, hide: Hide): boolean {
    if (typeof value === 'string' || typeof value === 'number') return hide(String(value)) !== String(value);
    if (typeof value !== 'object' || value === null) return false;
    return Object.entries(value).some(([key, v]) => hide(key) !== key || holdsSecret(v, hide));
}

/** Retain addresses and credentials from an upload handshake, including a refused second batch. */
export function uploadSecrets(result: Record<string, unknown>, endpoint: URL | undefined, fileTypes: ReadonlyMap<string, string>): string[] {
    const found = new Set<string>();
    const add = (value: unknown) => {
        if (typeof value === 'string' && value) found.add(value);
    };
    add(result.requestState);
    for (const raw of Array.isArray(result.uploads) ? result.uploads : []) {
        if (typeof raw !== 'object' || !raw) continue;
        add(raw.url);
        add(raw.path);
        if (typeof raw.url === 'string' && URL.canParse(raw.url)) {
            const url = new URL(raw.url);
            add(url.href);
            add(url.search);
            for (const value of url.searchParams.values()) add(value);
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
                add(value);
            }
        }
        if (Array.isArray(raw.form?.fields)) for (const field of raw.form.fields) add(field?.value);
    }
    return [...found];
}

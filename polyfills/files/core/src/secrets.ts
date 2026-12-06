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

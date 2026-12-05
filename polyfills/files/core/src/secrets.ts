// Target credentials belong to one host session. A replacement client for that session can share its memory.
export type TargetMemory = { targets: string[] };
type Hide = (text: string) => string;

export function hideTargets(text: string, targets: readonly string[]): string {
    return targets.reduce((t, secret) => t.split(secret).join('[download address]'), text);
}

/** Check the original keys and values: a quote or backslash in a credential changes when JSON is written. */
export function holdsSecret(value: unknown, hide: Hide): boolean {
    if (typeof value === 'string' || typeof value === 'number') return hide(String(value)) !== String(value);
    if (typeof value !== 'object' || value === null) return false;
    return Object.entries(value).some(([key, v]) => hide(key) !== key || holdsSecret(v, hide));
}

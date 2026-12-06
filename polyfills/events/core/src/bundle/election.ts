type Copy = { owner: string; version: string; combine: boolean; permitted: boolean };

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;

function parts(version: string): string[] {
    const match = semver.exec(version);
    if (!match) return [];
    const pre = match[4]?.split('.') ?? [];
    if (pre.some(id => /^0\d+$/.test(id))) return [];
    return [...match.slice(1, 4), ...pre];
}

function newest(a: string[], b: string[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i], y = b[i];
        if (x === y) continue;
        // A release beats any prerelease. All other equal prefixes favor the longer version.
        if (x === undefined) return i === 3 ? -1 : 1;
        if (y === undefined) return i === 3 ? 1 : -1;
        const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
        if (nx !== ny) return nx ? 1 : -1;
        if (nx && x.length !== y.length) return y.length - x.length;
        return x < y ? 1 : -1;
    }
    return 0;
}

export function elect<T extends Copy>(copies: readonly T[]): { combined: T[]; first: T | undefined } {
    const candidates = copies.filter(c => c.combine === true && c.permitted === true)
        .map(copy => ({ copy, version: parts(copy.version) }));
    candidates.sort((a, b) => {
        const rank = newest(a.version, b.version);
        if (rank !== 0 || a.copy.owner === b.copy.owner) return rank;
        return a.copy.owner < b.copy.owner ? -1 : 1;
    });
    const combined = candidates.map(c => c.copy);
    return { combined, first: combined[0] };
}

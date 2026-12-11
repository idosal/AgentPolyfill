import type { ServerTable } from '../../../tasks/core/src/upstream.ts';

/** Combines the declared and skipped servers, retaining the owner of each presented name for host checks. */
export function mergeServerTables(members: readonly { owner: string; table: ServerTable }[]) {
    const entries = members.map(({ owner, table }) => ({
        owner, table, names: new Set([...Object.keys(table.servers), ...Object.keys(table.skipped)])
    }));
    const counts = new Map<string, number>();
    for (const { names } of entries) {
        for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    const table: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
    const sources = new Map<string, { owner: string; name: string }>();
    for (const { owner, table: member, names } of entries) {
        for (const name of names) {
            const presented = counts.get(name) === 1 ? name : `${owner}/${name}`;
            // A literal name containing a slash can coincide with another member's qualified name.
            if (sources.has(presented)) throw new Error(`Ambiguous Files server name "${presented}"`);
            sources.set(presented, { owner, name });
            if (Object.hasOwn(member.servers, name)) table.servers[presented] = member.servers[name]!;
            if (Object.hasOwn(member.skipped, name)) table.skipped[presented] = member.skipped[name]!;
        }
    }
    return { table, sourceOf: (presented: string) => sources.get(presented) };
}

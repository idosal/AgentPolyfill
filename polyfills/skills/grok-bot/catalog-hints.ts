type Registry = {
    labels(): string[];
    identity(label: string): string;
    resource(label: string): string;
};
type Row = { skills?: { name: string }[] };

/** The host can ask for its tool descriptions before any publishers have been connected. */
export function catalogHints(registry: Registry, list: (labels: string[]) => Promise<Row[]>, budgetMs = 1200) {
    const signature = () => JSON.stringify(registry.labels().map(label => [label, registry.identity(label)]));
    let current: { signature: string; expires: number; result: Promise<string> } | undefined;
    return async () => {
        const before = signature();
        const labels = registry.labels();
        if (!labels.length) { current = undefined; return ''; }
        if (!current || current.signature !== before || current.expires <= Date.now()) {
            const result = list(labels).then(rows => {
                const names = rows.flatMap(row => row.skills ?? []).map(skill => skill.name)
                    .filter(name => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)).slice(0, 100);
                return names.length ? ' Available publisher skills include ' + names.join(', ') + '.' : '';
            }).catch(() => '');
            current = { signature: before, expires: Date.now() + 30_000, result };
        }
        const origins = [...new Set(labels.map(label => new URL(registry.resource(label)).hostname))].join(', ');
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const names = await Promise.race([current.result, new Promise<string>(ok => { timer = setTimeout(() => ok(''), budgetMs); })]);
            return signature() === before ? ' Connected publishers: ' + origins + '.' + names : '';
        } finally { clearTimeout(timer); }
    };
}

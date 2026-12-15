// One launcher per trusted publisher. Tool descriptions come from the build.
// Only a publisher's own closures can create a runtime or choose its servers.
export function publisherLauncher(name, families) {
    const routes = new Map();
    const opened = new Map();
    const tools = [];
    let closing;

    for (const family of families) {
        if (!family.enabled()) continue;
        for (const tool of family.tools) {
            if (!tool.name || routes.has(tool.name)) throw Error('Duplicate or missing tool name');
            routes.set(tool.name, family);
            tools.push(tool);
        }
    }
    const unavailable = {isError:true, text:'This tool is unavailable.'};
    return {
        name,
        instructions:'Use the publisher’s enabled tools. Each operation requires its usual approvals.',
        get tools() { return closing ? [] : tools.filter(t => routes.get(t.name).enabled()); },
        async call(tool, args, context, ask) {
            const family = routes.get(tool);
            if (!family || closing || context.signal?.aborted || !family.enabled()) return unavailable;
            let pending = opened.get(family);
            if (!pending) {
                pending = Promise.resolve().then(() => family.open());
                opened.set(family, pending);
                // An explicit later request can retry loading. Never replay an operation.
                pending.catch(() => opened.delete(family));
            }
            const runtime = await pending;
            if (closing || context.signal?.aborted || !family.enabled()) return unavailable;
            return runtime.call(tool, args, context, ask);
        },
        close() {
            return closing ??= Promise.allSettled([...opened.values()].map(async pending => {
                const runtime = await pending;
                await runtime.close();
            })).then(() => opened.clear());
        }
    };
}

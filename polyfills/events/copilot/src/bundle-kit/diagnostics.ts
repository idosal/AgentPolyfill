// Only messages built here or at a named lookup may reach the session.
export class LookupFailure extends Error {}

export const pluginListFailure = () => new LookupFailure('Copilot could not confirm the installed plugins from plugins.list, so run copilot plugin list to check the installation.');
export const serverListFailure = () => new LookupFailure('Copilot could not confirm the configured servers from mcp.listConfigured, so open /mcp in this session.');

const written = new Set<string>();
export function warn(message: string) {
    if (!written.has(message)) {
        written.add(message);
        process.stderr.write(message + '\n');
    }
}

const timelines = new WeakMap<object, Set<string>>();
export async function notice(session: { log?(text: string): Promise<void> }, message: string) {
    warn(message);
    const seen = timelines.get(session) ?? new Set<string>();
    if (seen.has(message)) return;
    seen.add(message);
    timelines.set(session, seen);
    try { await session.log?.(message); } catch { /* stderr also reaches the host log. */ }
}

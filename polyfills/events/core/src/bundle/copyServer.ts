import { basename, posix } from 'node:path';

type Copy = { key?: string };
const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

export function codexCopy(server: unknown): Copy | undefined {
    if (!record(server) || server.command !== 'node' || server.cwd !== '.') return;
    const args = server.args;
    if (Array.isArray(args) && args.length === 2 && args[1] === '--bundled' &&
        typeof args[0] === 'string' && basename(args[0]) === 'helper.js') return {};
}

export function antigravityCopy(server: unknown): Copy | undefined {
    if (!record(server) || !Array.isArray(server.args)) return;
    for (const arg of server.args) {
        const match = typeof arg === 'string' && /^--agentpolyfill-([a-z0-9-]+)-bundle(?:=.*)?$/.exec(arg);
        if (match) return { key: match[1] };
    }
}

export function museCopy(capability: unknown): Copy | undefined {
    if (!record(capability) || typeof capability.id !== 'string' || !capability.id.endsWith('-copy')) return;
    const command = capability.command;
    if (!Array.isArray(command)) return;
    const script = command.at(-2), flag = command.at(-1);
    if (typeof script !== 'string' || !script.endsWith('-bundle.mjs') || typeof flag !== 'string') return;
    const match = /^--([a-z][a-z0-9-]{0,31})=(.+)$/.exec(flag);
    if (match) return { key: match[1] };
}

export function copilotCopy(server: unknown): Copy | undefined {
    if (!record(server) || !Array.isArray(server.args) || server.args.at(-1) !== '--bundled') return;
    const script = server.args.find(arg => typeof arg !== 'string' || !arg.startsWith('-'));
    const prefix = '${PLUGIN_ROOT}/lib/';
    if (typeof script !== 'string' || !script.startsWith(prefix)) return;
    const path = posix.normalize(script.replaceAll('\\', '/'));
    if (path.startsWith(prefix) && !path.endsWith('/')) return {};
}

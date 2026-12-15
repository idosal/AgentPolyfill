// Pi loads its MCP module once. Its connections retain the declaring extension's
// path even when another extension registers the same name and configuration.
import { nativeBridge, checkDispatch } from './native.mjs';

export const routingKey = 'agentpolyfill.pi.apps.routing.v1';

export function createRouter(full = nativeBridge) {
    const groups = new Set();
    const connections = new Map();
    const refs = new WeakMap();
    const collected = new FinalizationRegistry(ref => connections.delete(ref));
    let pending;
    function select(owner) {
        if (full.started || full.interactive) return full;
        if (owner.entry.scope === 'extension') {
            for (const group of groups) if (group.owns(owner)) return group;
        }
    }
    const mode = bridge => bridge ? (bridge.interactive ? 'viewer' : 'catalog') : 'native';
    // Pi negotiates capabilities only at initialize. A saved answer can change
    // while Pi is connected. Update the affected connections after kit election.
    function changed() {
        if (pending) return;
        pending = setImmediate(() => {
            pending = undefined;
            for (const [ref, previous] of connections) {
                const owner = ref.deref();
                if (!owner || owner.closed) { connections.delete(ref); continue; }
                if (mode(select(owner)) !== previous) {
                    connections.delete(ref);
                    void owner.reconnect().catch(() => {}); // Pi records and displays connection errors.
                }
            }
        });
    }
    return {
        full, changed,
        add(owns) {
            const bridge = Object.create(nativeBridge);
            bridge.owns = owner => groups.has(bridge) && owns(owner);
            groups.add(bridge);
            changed();
            return {bridge, stop() { groups.delete(bridge); changed(); }};
        },
        capabilities(owner) {
            const bridge = select(owner);
            let ref = refs.get(owner);
            if (!ref) {
                ref = new WeakRef(owner);
                collected.register(owner, ref);
                refs.set(owner, ref);
            }
            connections.set(ref, mode(bridge));
            return bridge?.capabilities() ?? {};
        },
        catalog(owner, client, tools) {
            const bridge = select(owner);
            if (bridge) bridge.connected?.(owner, client);
            return bridge?.catalog(client, tools) ?? tools;
        },
        call(owner, client, name, args, options) {
            checkDispatch(owner, client, name, args);
            const bridge = select(owner);
            return bridge ? bridge.call(owner, client, name, args, options) : client.callTool(name, args, options);
        },
    };
}

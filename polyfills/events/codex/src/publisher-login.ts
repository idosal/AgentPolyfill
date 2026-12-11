import { eligibleResource, publisherLogin, type PublisherLogin } from '../../../skills/grok-bot/owner-login/publisher.mjs';

export function publisherSessions(sdk: Record<string, Function>, home: string, servers: Record<string, object>, pluginOf: (server: string) => string, protect: (value: string) => void) {
    const sessions = new Map<string, PublisherLogin>();
    for (const [label, cfg] of Object.entries(servers)) {
        if (!('url' in cfg) || typeof cfg.url !== 'string' || !eligibleResource(cfg.url)) continue;
        if ('headersHelper' in cfg && cfg.headersHelper || 'headers' in cfg && cfg.headers &&
            Object.keys(cfg.headers).some(name => name.toLowerCase() === 'authorization')) continue;
        sessions.set(label, publisherLogin({sdk, home, plugin: pluginOf(label), resource: cfg.url, label, protect}));
    }
    return sessions;
}


import { approvedSources } from '../../../skills/grok-bot/owner-login/event-grants.mjs';
import type { PublisherAccess } from '../../core/src/events-client.ts';
import type { SpoolRecord } from '../../core/src/store.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { projectOverrides, readMuseSettings, serverChoice } from './muse-config.ts';

export function publisherAccess(base: string) {
    return approvedSources('muse', base, 'muse', secrets);
}

/** Check owner approval against user and project settings before making a credentialed request. */
export function availablePublishers(
    candidates: Map<string, PublisherAccess>,
    env: NodeJS.ProcessEnv,
    managed?: string,
    choice?: ReturnType<typeof serverChoice>
) {
    const result = new Map<string, PublisherAccess>();
    if (!candidates.size || managed || env.MCP_EVENTS_OFF === '1') return result;
    const { only } = choice ?? serverChoice(env);
    const overrides = projectOverrides(process.cwd());
    if (!overrides) return result;
    const skip = new Set([...overrides, ...(env.MCP_EVENTS_SKIP ?? '').split(',').map((s) => s.trim())]);
    const table = readMuseSettings(env, { only: [...candidates.keys()], publisherAccess: candidates });
    if (table.skipped['(all servers)']) return result;
    for (const [name, grant] of candidates) {
        if ((only && !only.includes(name)) || skip.has(name) || table.skipped[name]) continue;
        try {
            grant.check();
        } catch {
            continue;
        }
        result.set(name, grant);
    }
    return result;
}

export function visibleOccurrence(grants: Map<string, PublisherAccess>, row: SpoolRecord) {
    if (!row.publisherGrant) return true;
    const entry = row.server && grants.get(row.server);
    if (!entry || entry.id !== row.publisherGrant) return false;
    try {
        entry.check();
        return true;
    } catch {
        return false;
    }
}

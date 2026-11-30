import { readFileSync } from 'node:fs';
import { applyPluginSettings, museStateDir, SESSION_ID } from './muse.ts';
import { findMuse, museManaged, serverEnabled } from './muse-config.ts';
import { availablePublishers, publisherAccess } from './publisher-access.ts';
import { remindUnread } from './monitor-reminder.ts';

function main() {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    if (input.hook_event_name !== 'Stop' || typeof input.session_id !== 'string' || !SESSION_ID.test(input.session_id)) return;
    const env = process.env;
    const base = museStateDir(env);
    applyPluginSettings(env, base);
    if (env.MCP_EVENTS_OFF === '1' || !serverEnabled(env, env.MUSE_PLUGIN_ID || 'mcp-event-monitor', 'events')) return;
    const session = input.session_id.toLowerCase();
    const remind = remindUnread(base, session, (source, id) => {
        const grants = publisherAccess(base);
        const managed = museManaged(findMuse(env, env.MCP_EVENTS_MUSE_BIN), env);
        return availablePublishers(grants, env, managed).get(source)?.id === id;
    });
    if (remind) process.stdout.write(JSON.stringify(remind));
}
try { main(); } catch { /* An unavailable Events plugin must never hold the conversation open. */ }

import { readFileSync } from 'node:fs';
import { LINE_PREFIX } from '../../core/src/format.ts';
import {availablePublishers, publisherAccess, visibleOccurrence} from './publisher-access.ts';
import {findMuse,museManaged,serverEnabled} from './muse-config.ts';
import { confirmFromPrompt, monitorStarted } from './muse-confirm.ts';
import { applyPluginSettings, INBOX_MAX_CHARS, museStateDir, SESSION_ID, takeStored } from './muse.ts';
import { WAKE_HEADER } from './header.ts';

async function main(): Promise<void> {
    let input: { session_id?: unknown; prompt?: unknown };
    try {
        input = JSON.parse(readFileSync(0, 'utf8')) as typeof input;
    } catch {
        return;
    }
    const session = typeof input.session_id === 'string' && SESSION_ID.test(input.session_id) ? input.session_id.toLowerCase() : undefined;
    if (!session) return;
    const env = process.env;
    // With the plugin's MCP server not turned on in Muse (rejected, or never approved), nothing of it runs: neither does this.
    const plugin = env.MUSE_PLUGIN_ID || 'mcp-event-monitor';
    const recurring = serverEnabled(env, plugin, 'mcp-events');
    const immediate = serverEnabled(env, plugin, 'events');
    if (!recurring && !immediate) return;
    const base = museStateDir(env);
    // The same settings file as the helper's: Muse passes hooks no variables of the person's either.
    applyPluginSettings(env, base);
    if (env.MCP_EVENTS_OFF === '1') return;
    const prompt = typeof input.prompt === 'string' ? input.prompt : '';
    const parts: string[] = [];
    let systemMessage: string | undefined;
    const immediateReply = /^(?:wait|monitor)\s/.test(prompt.trim());
    const yes = (immediateReply ? immediate : recurring) ? confirmFromPrompt(base, session, prompt) : undefined;
    if (yes?.verb === 'watch' || yes?.verb === 'unwatch') {
        const tool = yes.verb === 'watch' ? 'watch_event' : 'unwatch_event';
        parts.push(`${LINE_PREFIX} The user's own message is the confirmation ${tool} asked for: they approve "${yes.summary}". Call ${tool} again with the same arguments to ${yes.verb === 'watch' ? 'start it' : 'stop it'}.`);
        systemMessage = `mcp-events: you approved: ${yes.summary}`;
    }
    if (yes?.verb === 'monitor' && yes.monitorKey) {
        const started = await monitorStarted(base, session, prompt.trim().replace(/\s+/g, ' '), yes.monitorKey);
        systemMessage = started ? 'mcp-events: the approved monitor started.' : 'mcp-events: the listener did not acknowledge this approval.';
        parts.push(started
            ? `${LINE_PREFIX} The approved Events monitor started polling automatically. Acknowledge it and end this turn. When the native monitor wakes, call read_notice and report the event.`
            : `${LINE_PREFIX} The listener did not acknowledge this approval. Report that the watch could not be verified. A new listener needs a fresh confirmation.`);
    } else if (yes?.verb === 'wait') {
        parts.push(`${LINE_PREFIX} The user approved "${yes.summary}". Call wait_for_event again with the same arguments.`);
        systemMessage = `mcp-events: you approved: ${yes.summary}`;
    }
    const candidates = publisherAccess(base);
    const managed = candidates.size ? museManaged(findMuse(env,env.MCP_EVENTS_MUSE_BIN),env) : undefined;
    const grants = availablePublishers(candidates,env,managed);
    // Only suggest a tool. The publisher grant and the session's exact confirmation still gate reads.
    if (!yes && immediate && grants.size &&
        /\b(?:notify me|alert me|tell me|let me know|keep an eye (?:out|on)|watch for)\b/i.test(prompt) &&
        /\b(?:when|next|arrives?|comes? in|as soon as|watch for)\b/i.test(prompt)) {
        parts.push(`${LINE_PREFIX} For a request to notify the user when an event arrives, use the installed Events monitor. Approved publisher names: ${JSON.stringify([...grants.keys()])}. Call prepare_watch with the matching source first. Omit event if you do not know its name. The tool can select a sole event or return available names. If several match, ask the person to choose. Immediately attach Muse's native monitor to the returned ws. Once the native tool has started, call read_notice and show the exact confirmation phrase from the attached listener. Their reply starts polling automatically. When the monitor wakes, call read_notice and tell the user what arrived.`);
    }
    const lines = recurring && takeStored(base, session, { max: INBOX_MAX_CHARS, visible: row => visibleOccurrence(grants,row) });
    if (lines) parts.push([WAKE_HEADER, ...lines].join('\n'));
    if (!parts.length) return;
    process.stdout.write(JSON.stringify({ ...(systemMessage ? { systemMessage } : {}), hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: parts.join('\n\n') } }));
}

try {
    await main();
} catch {
    // a hook that fails must not stop the person's message
}

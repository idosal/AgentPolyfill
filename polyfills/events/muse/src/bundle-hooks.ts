import { confirmFromPrompt, monitorStarted, pendingMonitorQuestion } from './muse-confirm.ts';
import { monitorAttachment, shellPolicyNotice } from './monitor-attachment.ts';
import { remindUnread } from './monitor-reminder.ts';
import { INBOX_MAX_CHARS, takeStored } from './muse.ts';
import { WAKE_HEADER } from './header.ts';
import type { Member } from './bundle-inventory.ts';

export async function hookOutput(event: string, input: Record<string, unknown>, session: string, members: Member[]) {
    if (event === 'PostToolUseFailure') {
        const ws = (input.tool_input as { ws?: unknown } | undefined)?.ws;
        if (input.tool_name !== 'monitor' || input.error !== 'tool failed: tool policy denied shell execution' ||
            typeof ws !== 'string' || !ws.startsWith('ws://127.0.0.1:')) return;
        if (members.some(member => monitorAttachment(member.base, session, ws).deny())) return { systemMessage: shellPolicyNotice };
        return;
    }
    const messages: string[] = [],
        context: string[] = [];
    for (const member of members) {
        const { base, owner } = member;
        if (event === 'PostToolUse') {
            const question = pendingMonitorQuestion(base, session);
            if (question) messages.push('[' + owner + '] ' + question);
        } else if (event === 'Stop') {
            const remind = remindUnread(
                base,
                session,
                (source, id) => source === id && Object.hasOwn(member.table.servers, source)
            );
            if (remind?.decision) return { ...remind, reason: '[' + owner + '] ' + remind.reason };
            if (remind?.systemMessage) messages.push('[' + owner + '] ' + remind.systemMessage);
        } else {
            const prompt = typeof input.prompt === 'string' ? input.prompt : '';
            const yes = confirmFromPrompt(base, session, prompt);
            if (yes) {
                const started =
                    yes.monitorKey && (await monitorStarted(base, session, prompt.trim().replace(/\s+/g, ' '), yes.monitorKey));
                const result = yes.monitorKey
                    ? started
                        ? 'The approved monitor started.'
                        : 'The monitor did not acknowledge the approval.'
                    : 'You approved ' +
                      yes.summary +
                      '. Repeat the ' +
                      { watch: 'watch_event', unwatch: 'unwatch_event', wait: 'wait_for_event', monitor: 'prepare_watch' }[
                          yes.verb
                      ] +
                      ' call with the same arguments.';
                messages.push('[' + owner + '] ' + result);
                context.push('[' + owner + '] ' + result);
            }
            const lines = takeStored(base, session, { max: INBOX_MAX_CHARS, visible: (row) => !row.publisherGrant });
            if (lines) context.push([WAKE_HEADER, 'Declaring plugin: ' + owner, ...lines].join('\n'));
        }
    }
    if (messages.length || context.length)
        return {
            ...(messages.length && { systemMessage: messages.join('\n') }),
            ...(context.length && { hookSpecificOutput: { hookEventName: event, additionalContext: context.join('\n\n') } })
        };
}

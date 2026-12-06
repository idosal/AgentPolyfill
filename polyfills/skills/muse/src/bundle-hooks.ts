import { join } from 'node:path';
import type { Member } from '../../../events/muse/src/bundle-host.ts';
import { selectNative, saveTurnChoice, turnChoice } from './activation.ts';
import { suggestedReference } from './routes.ts';
import { nativeRoot } from './native-list.ts';
import { sessionRoutes, ownedStub } from './bundle-stubs.ts';

// The host kit creates this private directory while claiming the declaring plugin.
export const selectionState = (base: string, session: string) => join(base, 'bundle-service', session);

export function skillsHook(event: string, input: Record<string, unknown>, session: string, members: Member[]) {
    const turn = input.turn_id;
    if (typeof turn !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(turn)) return;
    if (event === 'UserPromptSubmit' && typeof input.prompt === 'string') {
        const skip = /\b(?:already (?:opened|read|loaded)|no (?:more |new )?(?:reads?|lookups?)|without (?:re)?(?:opening|reading)|do not (?:open|read)|don't (?:open|read))\b/i.test(input.prompt);
        const prompt = input.prompt.slice(0, 16000);
        const compact = prompt.toLowerCase().replace(/[^a-z0-9]/g, '');
        const matches = [];
        for (const m of members) {
            saveTurnChoice(selectionState(m.base, session), session, turn, skip ? { skip: true } : undefined);
            if (skip) continue;
            for (const route of sessionRoutes(m.base, session)) {
                const title = route.title.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (title.length >= 4 && compact.includes(title) && Object.hasOwn(m.table.servers, route.source)) matches.push({ m, route });
            }
        }
        if (matches.length !== 1) return;
        const { m, route } = matches[0]!;
        const reference = suggestedReference(prompt, route.references, route.title.toLowerCase().split(/[^a-z0-9]+/));
        if (reference) saveTurnChoice(selectionState(m.base, session), session, turn, { source: route.source, uri: route.uri, reference });
        return { hookSpecificOutput: { hookEventName: event, additionalContext:
            'For this publisher guide, open the native skill with Muse read_skill and ' + JSON.stringify({ name: route.name }) + '.' } };
    }
    if (event !== 'PostToolUse' || input.tool_name !== 'read_skill' || typeof input.tool_response !== 'string') return;
    const header = /^<read-skill-result [^>\n]*status="ok"[^>\n]*>\n<metadata>\npath: ([^\n]+)\nlocator: [^\n]+\nsource: user\n/.exec(input.tool_response);
    if (!header) return;
    for (const m of members) {
        const route = sessionRoutes(m.base, session).find(r =>
            Object.hasOwn(m.table.servers, r.source) && header[1] === join(nativeRoot(), r.folder, 'SKILL.md'));
        if (!route || !ownedStub(nativeRoot(), route)) continue;
        const choice = turnChoice(selectionState(m.base, session), session, turn);
        if (choice && 'skip' in choice) return;
        const selection = selectNative(selectionState(m.base, session), { source: route.source, uri: route.uri, references: route.references, session, turn });
        const reference = choice && choice.source === route.source && choice.uri === route.uri ? route.references.indexOf(choice.reference) + 1 : 0;
        return { hookSpecificOutput: { hookEventName: event, additionalContext:
            'On the plugin:' + process.env.MUSE_PLUGIN_ID + ':skills-copy server, call load_skill with ' + JSON.stringify({ server: route.source, uri: route.uri, selection, reference }) +
            '. Choose a listed reference number to include that file. The reader asks before fetching.' } };
    }
}

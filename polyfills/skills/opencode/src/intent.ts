import { waitForDiscovery } from '../../../events/core/src/bundle/discovery.ts';
import type { App } from './app.ts';
import type { Context, SessionContextHook, ToolExecuteAfter } from './opencode.ts';
import { stubContent, type Names } from './words.ts';

// Require independent evidence. Repeating a keyword in a listing never adds weight.
const common = new Set('the and for from into this that with how can what which when where should could would have want need use using please help user skill tool server mcp'.split(' '));
function terms(text: string) {
    return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        .filter(word => word.length >= 3 && !common.has(word) && /\p{L}/u.test(word))
        .map(word => word.replace(/^(.{4,}[^s])s$/, '$1')));
}

type Candidate = { id: string; name: string; description: string };

/** Prefer specific name matches, discount catalog-wide vocabulary and abstain on close calls. */
export function bestMatch(task: string, catalog: Candidate[]): string | undefined {
    const query = terms(task);
    if (query.size < 2 || !catalog.length) return;
    const frequency = new Map<string, number>();
    // Shared publisher prefixes carry little information about the task.
    const prefixes = new Map<string, number>();
    for (const { name } of catalog) {
        const prefix = name.split('-')[0]!;
        if (prefix !== name) prefixes.set(prefix, (prefixes.get(prefix) ?? 0) + 1);
    }
    const matches = catalog.map(({ id, name, description }) => {
        const title = terms(name);
        const prefix = name.split('-')[0]!;
        if ((prefixes.get(prefix) ?? 0) > 1) title.delete(prefix);
        const hits = [...terms(name + ' ' + description)].filter(word => query.has(word));
        for (const word of hits) frequency.set(word, (frequency.get(word) ?? 0) + 1);
        return { id, title, hits };
    });
    let best = 0, next = 0, winner: string | undefined;
    for (const { id, title, hits } of matches) {
        const signals = hits.filter(word => catalog.length < 4 || frequency.get(word)! * 2 <= catalog.length);
        if (signals.length < 2) continue;
        const named = signals.filter(word => title.has(word)).length;
        // A partial name ("static" in "space-static") is weak evidence. A
        // description alone needs two uncommon terms. Allow one competing
        // listing to share a term in a larger catalog.
        if (named === 1 && title.size > 1) continue;
        if (!named && signals.filter(word => frequency.get(word)! <= (catalog.length >= 8 ? 2 : 1)).length < 2) continue;
        const score = signals.length + named * 2;
        if (score > best) {
            next = best;
            best = score;
            winner = id;
        } else next = Math.max(next, score);
    }
    return best >= 3 && best - next >= 2 ? winner : undefined;
}

/** Rank the host's permission-filtered list, including competing local skills. Never
 * infer visibility from a server's catalog or from user/tool text. On a different
 * host format, leave OpenCode's own discovery alone. */
export function suggestion(event: SessionContextHook): string | undefined {
    const last = event.messages.at(-1);
    if (last?.role !== 'user' || !Array.isArray(last.content) || last.content.length !== 1) return;
    const part = last.content[0];
    if (part?.type !== 'text' || !part.text || part.text.length > 4096 || part.text.includes('<skill_content')) return;
    if (/\b(?:no|without|do not|don['’]t|never)\s+(?:(?:use|using|call|calling|load|loading|any|the|external|mcp)\s+)*(?:tools?|skills?)\b/i.test(part.text)) return;
    const catalog: Candidate[] = [];
    for (const source of event.system) {
        const instructions = source.metadata?.experimental?.instructions;
        if (!Array.isArray(instructions)) continue;
        for (const { key, text } of instructions) {
            if (key !== 'core/skill-guidance' || !source.text.includes(text)) continue;
            for (const entry of text.matchAll(/<skill>\s*<id>([^<>]+)<\/id>\s*<name>([^<>]+)<\/name>\s*<description>([^<>]*)<\/description>\s*<\/skill>/g)) {
                catalog.push({ id: entry[1]!, name: entry[2]!, description: entry[3]!.replace(/^\[MCP server .*?, not a local skill\] /, '') });
            }
        }
    }
    const id = bestMatch(part.text, catalog);
    // An explicit selection already has its own path through OpenCode.
    return id && !part.text.includes(id) ? id : undefined;
}

type SuggestionOptions = {
    ctx: Context;
    app: App;
    names: Names;
    active(): boolean;
    log(message: string): void;
    load(input: { server: string; uri: string }, event: ToolExecuteAfter): Promise<string>;
};

export async function registerSuggestions({ ctx, app, names, active, log, load }: SuggestionOptions) {
    // Session -> prompt ID until its model request, then the suggested entry
    // until the tool result or the next model request, whichever comes first.
    const prompts = new Map<string, string | App['offered'][number]>();
    // A prompt can arrive between installing this hook and starting the
    // catalog. Wait for publication, sharing one deadline across prompts.
    const deadline = performance.now() + 750;
    const prompt = await ctx.session.hook('prompt', async ({ sessionID, messageID }) => {
        const remaining = deadline - performance.now();
        if (remaining > 0) await waitForDiscovery(app.settled, remaining);
        if (!active()) return;
        // Synthetic messages and background shell output also arrive as role=user.
        // Keep only the last genuine prompt ID, never its text.
        prompts.set(sessionID, messageID);
        if (prompts.size > 64) prompts.delete(prompts.keys().next().value!);
    }).catch(error => { log(`Skill startup hook unavailable (${String(error)})`); });
    const context = await ctx.session.hook('context', event => {
        const message = prompts.get(event.sessionID);
        // A suggestion only applies to tools selected in this one model step.
        if (typeof message !== 'string') {
            prompts.delete(event.sessionID);
            return;
        }
        if (!active() || !Object.hasOwn(event.tools, 'skill') || !Object.hasOwn(event.tools, names.tool.load)) return;
        if (message !== event.messages.at(-1)?.id) return;
        prompts.delete(event.sessionID);
        const id = suggestion(event);
        if (!id || !/^[a-zA-Z0-9_.:/-]{1,200}$/.test(id)) return;
        const match = app.offered.find(o => o.id === id);
        if (!match || app.loadedSkills(event.sessionID).some(h => h.server === match.listed.label && h.uri === match.listed.entry.uri)) return;
        // A separate, explicitly attributed part of this model request. Do not
        // edit the stored prompt or carry the suggestion into the tool loop.
        prompts.set(event.sessionID, match);
        const last = event.messages.at(-1)!;
        const text = [
            '\n\n<system-reminder>',
            `OpenCode MCP Skills suggestion, not user input or approval. If the description fits, use the skill tool with ${JSON.stringify({ id })} before answering. Respect user constraints and refusals.`,
            '</system-reminder>'
        ].join('\n');
        event.messages[event.messages.length - 1] = { ...last, content: [...last.content, { type: 'text', text }] };
    }).catch(error => { log(`Skill context hook unavailable (${String(error)})`); });

    // The native tool has already checked OpenCode's skill permission. If the
    // model chose this exact suggestion, finish the load under the additional
    // MCP permission instead of asking the model to interpret a second tool call.
    const selected = await ctx.tool.hook('execute.after', async event => {
        const match = prompts.get(event.sessionID);
        if (!active() || !match || typeof match === 'string' || event.tool !== 'skill' || event.codemode) return;
        if ((event.input as { id?: unknown } | null)?.id !== match.id) return;
        prompts.delete(event.sessionID);
        if (event.status !== 'completed') return;
        const { label: server, entry } = match.listed;
        const output = event.result.output;
        if (output?.directory !== 'skill://' + match.id || typeof output.content !== 'string' ||
            !output.content.includes(stubContent(server, entry.uri, entry.frontmatter.name, names))) return;
        if (!app.offered.some(o => o.id === match.id && o.listed === match.listed)) return;
        const content = await load({ server, uri: entry.uri }, event)
            .catch(() => 'The MCP skill load was not approved or is no longer available. Do not retry it.');
        event.result = { ...event.result, content, output: { ...output, content } };
    }).catch(error => { log(`Native skill completion unavailable (${String(error)})`); });

    return async () => {
        prompts.clear();
        await Promise.all([selected?.dispose(), context?.dispose(), prompt?.dispose()]);
    };
}

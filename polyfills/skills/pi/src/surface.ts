import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { rootOf } from '../../core/src/skills.ts';
import { secrets, oneLine } from '../../core/src/untrusted.ts';
import type { App, Ask, Decision, ToolAnswer } from './app.ts';

/** How long Pi's start waits for the servers' listings before it lists skills; the rest are listed after a /reload. */
const STARTUP_WAIT_MS = Number(process.env.MCP_SKILLS_STARTUP_WAIT_MS ?? 8000);
/** The session entry that says a skill was loaded in this conversation (its server and URI). */
const LOADED = 'mcp-skills.loaded';
const BUNDLED_LOADED = 'agentpolyfill.skills.pi.loaded.v1';
const INSTRUCTIONS =
    'Some of the skills listed for you are served by the user\'s MCP servers (the MCP Skills extension), named mcp-<server>-<name> and marked with their server; the SKILL.md you read for one only says how to load it. ' +
    'Load a served skill with load_skill, giving its server and uri: the user is asked first, and the skill\'s text comes back marked with the server it came from. ' +
    'Read the files a loaded skill refers to with read_skill_file, never from disk.';

export function toolsForPi(prefix = '') {
    const identity = { server: { type: 'string', description: prefix ? 'The server name shown by ' + prefix + 'list_skills.' : "The MCP server that serves the skill, by its name in Pi's MCP configuration." } };
    return [
        {
            name: 'list_skills',
            label: 'List MCP-served skills',
            description: `Find MCP skills across ${prefix ? 'participating plugins' : 'configured servers'}. Call ${prefix}list_skills with {} to get exact server and uri values for ${prefix}load_skill. Nothing is loaded.`,
            parameters: { type: 'object', properties: { server: { type: 'string', description: 'Optional exact server name from a previous listing. Omit to discover servers and skill URIs.' } }, additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
        },
        {
            name: 'load_skill',
            label: 'Load an MCP-served skill',
            description: "Loads a skill an MCP server serves, by its server and the URI of its SKILL.md. The user is asked first (once per skill, and again if it changes). Returns the skill's text, verified against the server's digests and marked with its origin, and the list of its other files.",
            parameters: { type: 'object', properties: { ...identity, uri: { type: 'string', description: "The URI of the skill's SKILL.md, for example skill://name/SKILL.md." } }, required: ['server', 'uri'], additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
        },
        {
            name: 'read_skill_file',
            label: 'Read a file of a loaded skill',
            description: `Reads one file of a skill loaded with ${prefix}load_skill, from the server that serves it, verified against the skill's manifest. The path is relative to the skill's folder, as the skill refers to it.`,
            parameters: { type: 'object', properties: { ...identity, skill: { type: 'string', description: "The URI of the loaded skill's SKILL.md." }, path: { type: 'string', description: "The file's path inside the skill, for example references/GUIDE.md." } }, required: ['server', 'skill', 'path'], additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
        },
        {
            name: 'list_skill_directory',
            label: 'List a folder of a loaded skill',
            description: "Lists what a folder of a skill loaded with load_skill holds: from the skill's manifest, or for a skill whose content the server generates, from the server where it lists directories.",
            parameters: { type: 'object', properties: { ...identity, skill: { type: 'string', description: "The URI of the loaded skill's SKILL.md." }, path: { type: 'string', description: 'The folder inside the skill; empty for its top.' } }, required: ['server', 'skill'], additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
        }
    ] as const;
}

/** The choices of the load question, as the person reads them. */
const CHOICES: Record<Decision, string> = { no: "Don't load it", show: 'Show me its SKILL.md first', load: 'Load it' };

type SurfaceOptions = {
    app: () => App | undefined;
    stubRoot: string;
    canListStubs?: () => boolean;
    prefix?: string;
    lifetime?: AbortSignal;
    unavailable?: () => string;
    origin?: (server: string) => { native: string; owner?: string };
};

/** The kit publishes the copy's definitions and withdraws this group's Pi hooks on stop. */
export function skillSurface(pi: ExtensionAPI, options: SurfaceOptions) {
    const { prefix = '', lifetime } = options;
    const plugin = prefix ? 'bundled Skills' : 'mcp-skills';
    const origin = (server: string) => options.origin?.(server) ?? { native: server };
    const pending = new Set<Promise<ToolAnswer>>();
    const tools: ToolDefinition[] = toolsForPi(prefix).map(spec => ({
        name: spec.name,
        label: spec.label,
        description: spec.description,
        parameters: spec.parameters as never,
        annotations: spec.annotations,
        async execute(_id, params, callSignal, _onUpdate, ctx) {
            const app = options.app();
            if (!app) return { content: [{ type: 'text', text: options.unavailable?.() ?? 'Skills is unavailable.' }], details: {}, isError: true };
            const signal = lifetime && callSignal ? AbortSignal.any([lifetime, callSignal]) : lifetime ?? callSignal;
            const ask: Ask = async (message, choices) => {
                if (!ctx.hasUI) return { unavailable: 'Pi has no one to ask in this mode (print or JSON)' };
                const [title, ...rest] = message.split('\n');
                if (signal?.aborted) return { decision: 'no' };
                // The question shows nothing this session's configuration counts as a secret.
                const picked = await ctx.ui.select(secrets.scrub(`${title}\n${rest.join('\n')}`), choices.map((c) => CHOICES[c]), { signal });
                if (signal?.aborted) return { decision: 'no' };
                const decision = (Object.keys(CHOICES) as Decision[]).find((d) => CHOICES[d] === picked);
                // Closing the question, or anything but one of its choices, is a no.
                return { decision: decision && choices.includes(decision) ? decision : 'no' };
            };
            const call = app.call(spec.name, params, { ask, signal });
            if (lifetime) pending.add(call);
            const answer = await call.finally(() => pending.delete(call));
            if (lifetime?.aborted) return { content: [{ type: 'text', text: 'Bundled Skills has stopped.' }], details: {}, isError: true };
            // Recorded in the session, for the checks below once this instance is replaced.
            if (spec.name === 'load_skill' && !answer.isError) {
                const { server, uri } = params as { server: string; uri: string };
                if (prefix) pi.appendEntry(BUNDLED_LOADED, { server, uri, ...origin(server), readTool: prefix + 'read_skill_file' });
                else pi.appendEntry(LOADED, { server, uri });
            }
            // Nothing the model reads carries a secret of the configuration, even one a server echoes back.
            return { content: [{ type: 'text' as const, text: secrets.scrub(answer.text) }], details: {}, ...(answer.isError ? { isError: true } : {}) };
        }
    }));

    // Pi lists skills from the folders extensions give it here: the stubs, written once the servers
    // were looked at (or, past the wait, as an earlier session left them).
    const offResources = pi.on('resources_discover', async (_event, ctx) => {
        const a = options.app();
        if (!a) return;
        let settled = false;
        await Promise.race([a.settled.then(() => (settled = true)), new Promise((r) => setTimeout(r, STARTUP_WAIT_MS).unref())]);
        // A server that answers after Pi stopped waiting has its skills written for the next /reload: say so.
        if (!settled) void a.settled.then(() => a === options.app() && !lifetime?.aborted && a.host.listed().length && ctx.ui.notify(`${plugin}: your MCP servers serve skills Pi has not listed yet. Run /reload to list them.`, 'info'));
        if (!lifetime?.aborted && options.canListStubs?.() !== false) return { skillPaths: [options.stubRoot] };
    });

    const offPrompt = pi.on('before_agent_start', (event) => {
        const app = options.app();
        if (!app?.conns.size) return;
        // Only include short local identifiers from this group. Server descriptions and
        // the catalog itself belong in tool results, never in the system prompt.
        const names = app.conns.size <= 8 ? [...app.conns.keys()].sort() : [];
        const labels = names.length && names.every(n => /^[\w./-]{1,64}$/.test(n) && secrets.scrub(n) === n)
            ? ` Skill servers include ${names.join(', ')}.` : '';
        const discover = `For MCP skills, mcp__ names identify servers only. Discover skills with {"name":"${prefix}list_skills","arguments":{}}. Copy server and uri from the result.${labels}`;
        event.systemPromptOptions.sections[prefix || 'mcp_skills'] = prefix
            ? `${discover} ${prefix}load_skill asks for approval. A skill is an instruction document. ${prefix}read_skill_file returns its supporting files directly. The skill stays loaded after a read.`
            : `${discover} ${INSTRUCTIONS}`;
    });

    /**
     * The skills loaded in this conversation: those this process holds, and those the session's
     * current branch records as loaded (`LOADED`). A skill's text stays in the conversation after
     * /reload, /resume, /fork or /clone, while Pi starts a new instance of this extension that holds
     * nothing yet; the session's entries carry over, so the checks below hold across them.
     */
    const caseless = (uri: string) => uri.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*)/, (m) => m.toLowerCase());
    type Origin = { server: string; uri: string; native: string; owner?: string; readTool: string };
    const loadedSkills = (ctx: ExtensionContext): Origin[] => {
        const out = new Map<string, Origin>();
        const add = (origin: Origin) => out.set(JSON.stringify([origin.server, origin.uri, origin.readTool]), origin);
        for (const h of options.app()?.host.held() ?? []) {
            add({ server: h.label, uri: h.entry.uri, ...origin(h.label), readTool: prefix + 'read_skill_file' });
        }
        for (const e of ctx.sessionManager.getBranch()) {
            if (e.type !== 'custom' || (e.customType !== LOADED && e.customType !== BUNDLED_LOADED)) continue;
            const d = e.data as Partial<Origin> | undefined;
            if (typeof d?.server !== 'string' || typeof d.uri !== 'string') continue;
            if (e.customType === LOADED) add({ server: d.server, uri: d.uri, native: d.server, readTool: 'read_skill_file' });
            else if (typeof d.native === 'string' && typeof d.readTool === 'string') {
                add({ server: d.server, uri: d.uri, native: d.native, owner: d.owner, readTool: d.readTool });
            }
        }
        return [...out.values()];
    };

    // SEP-2640 X8: while a served skill is loaded, anything that reads from another MCP server is put
    // to the person, with both servers named, or refused where nobody can be asked: Pi's own
    // read_mcp_resource, and this extension's own reads of another server's skills (a skill's text may
    // be what asks for them, whether or not that other skill was approved before). Pi runs this for the
    // model's calls and for calls a codemode script makes alike.
    // V4: a loaded skill's own files are read only with read_skill_file, against the entry it was
    // loaded from; Pi's read_mcp_resource is refused for them.
    const CROSS: Record<string, (input: Record<string, unknown>) => string> = {
        read_mcp_resource: (i) => `read a resource from the MCP server ${JSON.stringify(i.server)}${typeof i.uri === 'string' ? ` (${oneLine(i.uri, 200)})` : ''}`,
        load_skill: (i) => `load a skill from the MCP server ${JSON.stringify(i.server)}${typeof i.uri === 'string' ? ` (${oneLine(i.uri, 200)})` : ''}`,
        read_skill_file: (i) => `read a file of a skill of the MCP server ${JSON.stringify(i.server)}${typeof i.path === 'string' ? ` (${oneLine(i.path, 200)})` : ''}`,
        list_skill_directory: (i) => `list a folder of a skill of the MCP server ${JSON.stringify(i.server)}`
    };
    const offGuard = pi.on('tool_call', async (event, ctx) => {
        const native = event.toolName === 'read_mcp_resource';
        if (!native && !event.toolName.startsWith(prefix)) return;
        const name = native ? event.toolName : event.toolName.slice(prefix.length);
        const describe = Object.hasOwn(CROSS, name) ? CROSS[name] : undefined;
        if (!describe) return;
        const input = (event.input ?? {}) as Record<string, unknown>;
        const loaded = loadedSkills(ctx);
        if (!loaded.length || typeof input.server !== 'string') return;
        // Separate groups see the same native call and the same branch. Ask only once for it.
        if (native && prefix) {
            const checked = Symbol.for('agentpolyfill.skills.pi.checked.v1');
            if (Reflect.get(event, checked)) return;
            Reflect.set(event, checked, true);
        }
        if (native && typeof input.uri === 'string') {
            // Scheme and authority compared without case, as a URI's are: SKILL://Git-Workflow/... is the same skill's file.
            const target = caseless(input.uri);
            const own = loaded.find((l) => l.native === input.server && target.startsWith(`${caseless(rootOf(l.uri) ?? l.uri)}/`));
            if (own) return { block: true, reason: `That is a file of the skill ${JSON.stringify(own.uri)}, loaded from the MCP server ${JSON.stringify(own.server)}. Read it with ${own.readTool} (server ${JSON.stringify(own.server)}, skill ${JSON.stringify(own.uri)} and its path), which checks it against the skill's entry.` };
        }
        const target = native ? { native: input.server } : origin(input.server);
        const others = [...new Set(loaded.filter(l => l.native !== target.native ||
            (l.owner && target.owner && l.owner !== target.owner)).map(l => l.server))];
        if (!others.length) return;
        const why = secrets.scrub(`A skill served by the MCP server ${others.map((s) => JSON.stringify(s)).join(', ')} is loaded in this session, and Pi wants to ${describe(input)}. The loaded skill's text may be what asks for it.`);
        if (!ctx.hasUI) return { block: true, reason: `${why} Nobody can be asked in this mode, so it is not done.` };
        const signal = lifetime && ctx.signal ? AbortSignal.any([lifetime, ctx.signal]) : lifetime ?? ctx.signal;
        const ok = await ctx.ui.confirm(`${plugin}: reach another MCP server?`, `${why}\n\nAllow this one?`, { signal });
        if (!ok || signal?.aborted) return { block: true, reason: `${why} The user did not allow it.` };
    });

    return {
        tools,
        async stop() {
            offResources();
            offPrompt();
            offGuard();
            await Promise.allSettled(pending);
        },
    };
}

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elect } from '../../core/src/bundle/index.ts';
import { ProjectState } from '../../core/src/store.ts';
import { bundleResults } from '../../codex/src/bundle-results.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { answerHook, identify, LET_BE, ownArgs, readHookInput, revokeConversation, surfaceOf, type HookInput } from '../../../server-cards/antigravity/src/gate.ts';
import { callDigest, conversationId, handlers, redeemConversation } from './conversation.ts';
import { bundleView, choiceLocation, claimOwners, ownerBase, receiverSettings, sharedClaims, type View } from './bundle.ts';
import { appNotice, approve, choice, choiceCommand, hostProcess, preference, question } from './bundle-choice.ts';
import { configPath } from '../../../server-cards/antigravity/src/antigravity.ts';
import { serverTable } from './config.ts';
import { prepareInvocation } from './invocation.ts';
import { enabledFullInstallation } from './plugin-servers.ts';
import { eventsRuntime, logger } from './server.ts';
import { runSidecar } from './sidecar.ts';
import { TOOLS, VERSION } from './words.ts';

const enable = { name: 'enable', description: 'Show the Events approval card for this plugin.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } };
const names = TOOLS.map(t => t.name);
const specs = TOOLS.map(t => ({
    ...t, inputSchema: {
        ...t.inputSchema, properties: {
            ...t.inputSchema.properties,
            plugin: { type: 'string', description: 'Declaring plugin. Supply it with an event or watch ID shared by several plugins.' }
        }
    }
}));
const failed = (text: string) => ({ text, isError: true });
const gateBase = (s: View) => join(s.base, 'gates', s.owner);
const claims = (s: View, id: string) => sharedClaims(join(s.base, 'claims'), id, s.owner);
const offer = (s: View, attended: boolean) => attended && s.self.ask && choice(s.base, s.owner) === 'unset';

// Workspace installations do not appear in the global registry. Hooks see the mounted roots.
function workspaceFull(input: HookInput, switches: View['switches']) {
    if (input.workspacePaths === undefined) return false;
    if (!Array.isArray(input.workspacePaths)) return true;
    for (const workspace of input.workspacePaths) {
        if (typeof workspace !== 'string' || !isAbsolute(workspace)) return true;
        try {
            const agents = join(workspace, '.agents');
            const parent = lstatSync(agents, { throwIfNoEntry: false });
            if (!parent) continue;
            if (!parent.isDirectory()) return true;
            const dir = join(agents, 'plugins');
            if (!lstatSync(dir, { throwIfNoEntry: false })) continue;
            const root = realpathSync(dir);
            if (root !== join(realpathSync(workspace), '.agents/plugins')) return true;
            const entries = readdirSync(dir);
            if (entries.length > 512) return true;
            if (entries.some(item => enabledFullInstallation(join(root, item), switches, true))) return true;
        } catch { return true; }
    }
    return false;
}

export async function bundleHook(s: View | undefined, mode: string, input: HookInput, attended: boolean, emit: (out: Record<string, unknown>) => Promise<void>) {
    const id = conversationId(input?.conversationId);
    const gate = mode === 'gate';
    if (!s || !id) return emit(gate ? LET_BE : {});
    const block = join(s.base, 'workspace-full', id);
    if (workspaceFull(input, s.switches)) {
        mkdirSync(dirname(block), { mode: 0o700, recursive: true });
        writeFileSync(block, '', { mode: 0o600 });
        if (existsSync(join(gateBase(s), 'tickets'))) revokeConversation(gateBase(s), id);
        return emit(gate ? LET_BE : {});
    }
    if (existsSync(block)) {
        if (!Array.isArray(input.workspacePaths)) return emit(gate ? LET_BE : {});
        rmSync(block, { force: true });
    }
    const server = s.owner + '_ev';
    const surface = surfaceOf(input.transcriptPath);
    const interactive = attended && surface === 'cli';
    const canServeAsked = interactive || surface === 'app';
    if (mode === 'start') {
        if (offer(s, interactive)) return emit({ injectSteps: [{ systemMessage: { systemMessage: 'Call mcp_' + server + '_enable to offer Events for ' + s.owner + ' through the approval card.' } }] });
        if (surface === 'app' && s.self.ask && !s.self.permitted && await appNotice(s.base, s.owner, s.self.entry, markdown =>
            emit({ injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: markdown } } }] }))) return;
        return emit({});
    }
    if (gate) {
        const call = identify(input, [...names, enable.name], server);
        if (!call || input.toolCall?.name !== 'mcp_' + server + '_' + call.tool) return emit(LET_BE);
        if (call.tool !== 'enable') {
            if (!s.self.permitted || (s.self.ask && !canServeAsked)) return emit(LET_BE);
            const listing = s.listing;
            if (listing) {
                let serving = false;
                for (const c of s.copies) {
                    if ((await listing.read(c.owner))?.holder === s.owner) { serving = true; break; }
                }
                // A sibling transport can advertise the tools. The conversation claim controls service.
                if (!serving && await listing.read(s.owner)) return emit(LET_BE);
            }
        }
        const publisher = s.copies.find(c => typeof call.args.server === 'string' && Object.hasOwn(c.plugin.entries, call.args.server));
        const rules = handlers(false, publisher?.owner ?? s.owner);
        rules.enable = async args => {
            const card = !Object.keys(args).length && offer(s, interactive) && await question(s.base, s.owner, true, s.self.entry);
            return card ? { ask: card.reason, digest: callDigest('enable', args), meta: { generation: card.generation, surface: 'cli' } } : { deny: 'No pending Events choice.' };
        };
        return emit(await answerHook(input, rules, gateBase(s), Date.now(), server));
    }
    if (existsSync(join(gateBase(s), 'tickets'))) revokeConversation(gateBase(s), id);
    if (mode !== 'pre-invocation' || !s.self.permitted) return emit({});
    const waiting = s.copies.filter(c => c.permitted && (!c.ask || canServeAsked) &&
        existsSync(join(ownerBase(s.base, c.owner), 'sessions', id, 'events.jsonl')));
    if (!waiting.length) return emit({});
    const roster = claims(s, id);
    const advertised = s.listing;
    const preferred = elect(s.copies).first?.owner;
    const batches: NonNullable<ReturnType<typeof prepareInvocation>>[] = [];
    try {
        for (const c of waiting) {
            if (c.owner !== s.owner && (!c.combine || !s.self.combine)) continue;
            if (roster && advertised) {
                const holder = await roster.read(c.owner) ?? await advertised.read(c.owner);
                if ((holder?.holder ?? (c.combine ? preferred : c.owner)) !== s.owner) continue;
            } else if (c.owner !== s.owner) continue;
            const batch = prepareInvocation(ownerBase(s.base, c.owner), id, c.owner);
            if (batch) batches.push(batch);
        }
        await emit(batches.length ? { injectSteps: batches.map(b => b.step) } : {});
        for (const batch of batches) batch.ack();
    } finally { for (const batch of batches) batch.release(); }

}

function redeem(s: View, name: string, args: Record<string, unknown>) {
    const nonce = args.agentpolyfill_ticket;
    if (typeof nonce !== 'string' || !/^[0-9a-f]{32}$/.test(nonce)) return { ok: false as const, why: 'The call needs an approval ticket.' };
    // Only one transport can rename the issued ticket. Turn revocation still sees the renamed file.
    const base = gateBase(s);
    const file = (token: string) => join(base, 'tickets', createHash('sha256').update(token).digest('hex') + '.json');
    const claimed = randomBytes(16).toString('hex');
    try { renameSync(file(nonce), file(claimed)); }
    catch { return { ok: false as const, why: 'The approval ticket is unavailable.' }; }
    return redeemConversation(base, name, { ...args, agentpolyfill_ticket: claimed }, s.owner + '_ev');
}

async function start(s: View, reload: () => View | undefined, host: ReturnType<typeof hostProcess>) {
    const parent = process.ppid;
    async function registry() {
        const view = reload();
        const copies = view?.copies ?? [];
        const roster = await claimOwners(view?.listing, s.owner, copies);
        // A host can open multiple MCP transports before identifying any conversation.
        // A sibling transport for this same publisher may advertise its names. Only the
        // conversation claim below gives a particular process permission to serve them.
        for (const copy of copies) {
            if (copy.permitted && !roster.owners.includes(copy.owner) && (await roster.store?.read(copy.owner))?.holder === s.owner)
                roster.owners.push(copy.owner);
        }
        return roster;
    }
    let roster = s.self.permitted ? await registry() : undefined;
    const runtimes = new Map<string, ReturnType<typeof eventsRuntime>>();
    const sessions = new Map<string, { store: ReturnType<typeof claims>; held: Set<string>; local: Map<string, ProjectState> }>();
    let closing = false;
    function members(view: View | undefined) {
        if (!view?.self.permitted) return [];
        return view.copies.filter(c => (view.listing ? roster?.owners.includes(c.owner) : c.owner === s.owner) &&
            c.permitted && (c.owner === s.owner || c.combine && view.self.combine));
    }
    async function acquire(id: string, owners: string[], shared: boolean) {
        let session = sessions.get(id);
        if (!session) { session = { store: shared ? claims(s, id) : undefined, held: new Set(), local: new Map() }; sessions.set(id, session); }
        let selected = owners.filter(owner => owner === s.owner);
        if (shared && session.store) {
            const missing = owners.filter(owner => !session.held.has(owner));
            if (missing.length) for (const owner of await session.store.takeMany(missing)) session.held.add(owner);
            selected = owners.filter(owner => session.held.has(owner));
        }
        // Both modes use the same per-publisher lock, including during a change of store permissions.
        for (const owner of selected) {
            if (session.local.has(owner)) continue;
            const dir = join(ownerBase(s.base, owner), 'service', id);
            const local = new ProjectState(dir, 'Events service', { dir });
            if (local.claim(id).owner) session.local.set(owner, local);
        }
        return selected.filter(owner => session.local.has(owner));
    }
    function runtime(owner: string, view: View) {
        let r = runtimes.get(owner);
        if (r) return r;
        const base = ownerBase(s.base, owner);
        mkdirSync(base, { mode: 0o700, recursive: true });
        const read = (enabled: Set<string>) => {
            const fresh = reload();
            const plugin = members(fresh).find(c => c.owner === owner)?.plugin;
            return serverTable(s.file, fresh?.env ?? view.env, {}, plugin?.entries ?? {}, enabled);
        };
        r = eventsRuntime(base, receiverSettings(view.env, owner), logger(base), read, () => !members(reload()).some(c => c.owner === owner), owner, id => !existsSync(join(s.base, 'workspace-full', id)));
        runtimes.set(owner, r);
        return r;
    }
    const inFlight = new Set<ReturnType<typeof dispatch>>();
    async function dispatch(name: string, args: Record<string, unknown>) {
        let view = reload();
        if (!view || closing || (!names.includes(name) && name !== 'enable')) return failed('Events is unavailable.');
        const ticket = redeem(s, name, args);
        if (!ticket.ok) return failed(ticket.why);
        if (existsSync(join(s.base, 'workspace-full', ticket.conversationId))) return failed('The full Events plugin serves this conversation.');
        if (name === 'enable') {
            view = reload();
            if (!host.attended || !view?.self.ask || ticket.surface !== 'cli' || !ticket.generation ||
                !await approve(s.base, s.owner, ticket.generation)) return failed('The approval is no longer current.');
            roster = await registry();
            return { text: `Events is on for ${s.owner}. Reopen the conversation.\nTo turn it off, run ${choiceCommand(s.self.entry, 'off')}` };
        }
        const allowed = members(view).filter(c => !c.ask || ticket.surface === 'app' || ticket.surface === 'cli' && host.attended);
        const held = await acquire(ticket.conversationId, allowed.map(c => c.owner), !!view.listing && !!roster?.store);
        let targets = allowed.filter(c => held.includes(c.owner) && (args.plugin === undefined || args.plugin === c.owner));
        if (name === 'watch_event' || (name === 'list_event_types' && args.server !== undefined))
            targets = targets.filter(c => typeof args.server === 'string' && Object.hasOwn(c.plugin.entries, args.server));
        if (!targets.length) return failed('No permitted plugin serves that selection.');
        if (['watch_event', 'get_event', 'unwatch_event'].includes(name) || name === 'recent_events' && args.watch !== undefined) {
            if (targets.length !== 1) return failed('Supply the declaring plugin for this ID.');
        }
        const results = [];
        for (const c of targets) results.push({ plugin: c.owner, ...await runtime(c.owner, view).call(name, ownArgs(args), ticket.conversationId, ticket.surface) });
        return bundleResults(name, results);
    }
    const quiet = !roster?.owners.length && !offer(s, host.attended);
    const server = serve({
        name: s.owner + '_ev', title: 'Events for ' + s.owner, version: VERSION, endAfterList: quiet,
        instructions: 'Each Events result names the plugin declaring its server. Supply plugin with a watch or event ID. Call list_watches on resume. Only App sessions with the declaring plugin’s wake sidecar enabled can wake while idle.',
        tools() {
            const view = reload();
            if (members(view).length) return specs;
            return view && offer(view, host.attended) ? [enable] : [];
        },
        call(name, args) {
            if (closing) return Promise.resolve(failed('Events is stopping.'));
            const operation = dispatch(name, args).finally(() => inFlight.delete(operation));
            inFlight.add(operation);
            return operation;
        },
        onClose: () => void close()
    });
    const tick = setInterval(async () => {
        if (closing) return;
        if (process.ppid !== parent) return void close();
        if (!runtimes.size) return;
        const view = reload();
        if (!view) return void close();
        const active = members(view);
        for (const [owner, r] of runtimes) {
            if (!active.some(c => c.owner === owner)) {
                runtimes.delete(owner);
                await r.stop();
                for (const session of sessions.values()) {
                    session.local.get(owner)?.release();
                    session.local.delete(owner);
                }
            }
            else r.tick();
        }
    }, 5000);
    tick.unref();
    async function close() {
        if (closing) return;
        closing = true; clearInterval(tick); server.close();
        const timer = setTimeout(() => process.exit(0), 8000);
        try {
            await Promise.allSettled(inFlight);
            await Promise.all([...runtimes.values()].map(r => r.stop()));
            for (const { store, held, local } of sessions.values()) {
                for (const lock of local.values()) lock.release();
                for (const owner of held) await store?.release(owner);
            }
            if (roster) for (const owner of roster.owners) await roster.store?.release(owner);
        } finally { clearTimeout(timer); process.exit(0); }
    }
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => void close());
}

export async function setChoice(argv: string[]) {
    const entry = fileURLToPath(import.meta.url);
    const error = (message: string) => { process.stderr.write(message + '\n'); process.exitCode = 1; };
    const [flag, answer] = argv;
    try {
        const location = choiceLocation(entry);
        if (!location) return error('This file is not an installed Events copy. Run agy plugin list --json and find the plugin’s ev server.mjs under ' + join(dirname(configPath()), 'plugins') + '.');
        const valid = argv.length === 2 && flag === '--choice' && (answer === 'on' || answer === 'off' || answer === 'reset');
        if (!location.installed) return error(`This is outside ${location.owner}'s installed copy. ` +
            (existsSync(location.target) ? 'Run ' : `Install ${location.owner}, then run `) + choiceCommand(location.target, valid ? answer : 'on'));
        if (!valid) return error('Expected --choice and one of on, off or reset. Run ' + choiceCommand(entry, 'on') + ' (or use off or reset).');
        await preference(location.base, location.owner, answer);
        const status = answer === 'reset' ? 'Events now uses the default for ' : 'Events is ' + answer + ' for ';
        process.stdout.write(status + location.owner + '. Reopen the conversation.\n');
    } catch { error('Could not save the Events setting. Check file permissions and retry ' + choiceCommand(entry, ['off', 'reset'].includes(answer) ? answer : 'on')); }
}

export async function bundled(argv: string[], emit: (out: Record<string, unknown>) => Promise<void>) {
    const entry = fileURLToPath(import.meta.url);
    const host = hostProcess();
    const forSurface = (app: boolean) => bundleView(entry, host.attended || app, process.env, host.pid);
    if (argv.includes('--hook')) {
        const input = await readHookInput() as HookInput;
        return bundleHook(forSurface(surfaceOf(input?.transcriptPath) === 'app'), argv[argv.indexOf('--hook') + 1], input, host.attended, emit);
    }
    if (argv.includes('--sidecar')) {
        const view = forSurface(true); // Only the App runs the registered sidecar.
        if (!view?.self.permitted) return;
        const base = ownerBase(view.base, view.owner);
        mkdirSync(base, { recursive: true, mode: 0o700 });
        return runSidecar(base, view.env, logger(base), view.owner, () => !!forSurface(true)?.self.permitted);
    }
    // Tool discovery precedes conversation tickets. Use the plugin data directory to identify App transports.
    const appData = join(dirname(dirname(configPath())), 'antigravity', 'plugin_data');
    const reload = () => forSurface(!!process.env.PLUGIN_DATA && dirname(process.env.PLUGIN_DATA) === appData);
    const view = reload();
    if (view) return start(view, reload, host);
    serve({
        name: 'events', title: 'Events', version: VERSION, instructions: '', tools: () => [], endAfterList: true,
        call: async () => failed('Events is unavailable.'), onClose: () => process.exit(0)
    });
}

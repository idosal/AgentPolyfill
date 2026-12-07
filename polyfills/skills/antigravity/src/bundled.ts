import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleHost } from '../../../events/antigravity/src/bundle-host.ts';
import { createBundleKit, defineFamily, type Call, type Handler, type HookInput, type OwnerScope, type Service } from '../../../events/antigravity/src/bundle-kit/index.ts';
import { ownerScope } from '../../../events/antigravity/src/bundle-kit/view.ts';
import { hostProcess } from '../../../events/antigravity/src/bundle-kit/host-process.ts';
import { digestOf, LET_BE, TICKET_ARG } from '../../../server-cards/antigravity/src/gate.ts';
import { DEFAULT_IDENTITY } from '../../core/src/identity.ts';
import { toolsFor } from '../../codex/src/mcp.ts';
import { Store } from '../../codex/src/store.ts';
import { App } from './app.ts';
import { crossServerRead, entryDigest, handlers, preparedEntry, readDigest } from './approval.ts';
import { bundleTable } from './bundle-table.ts';
import { homeOf, VERSION } from './config.ts';
import { stubRootOf, syncStubs, type StubIdentity } from './stubs.ts';

const family = defineFamily({
    id: 'skills', key: 'skills', label: 'Skills', full: 'mcp-skills', off: 'MCP_SKILLS_DISABLED',
    offAliases: ['MCP_SKILLS_OFF'], marker: 'mcp-skills-antigravity', askDefault: false,
    names: { bundles: 'mcp-skills/bundles', settings: 'mcp-skills/settings.json', copy: 'lib/skills', version: 'version.json' }
});
export const flag = '--agentpolyfill-skills-bundle';
const specs = toolsFor({ ...DEFAULT_IDENTITY, serverDescription: 'The server label shown by list_skills.' }).map(t =>
    ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties,
        [TICKET_ARG]: { type: 'string', description: 'Added by the Antigravity approval hook.' } } } }));
const detail = 'The plugin can list skills from its declared servers. Loading a new or changed skill asks for approval.';
export const kit = createBundleKit({ family, flag, serverKey: 'sk', pluginServers: true, tools: specs,
    questionDetail: () => detail, appDetail: () => detail }, bundleHost);

export function skillsService(owner: string, dir: string, folder: string): Service {
    const serverName = owner + '_sk';
    const client = { name: serverName, version: VERSION };
    const identity = { ...DEFAULT_IDENTITY, pluginName: serverName, clientName: client.name };
    const root = stubRootOf(homeOf(process.env));
    const accepted = new WeakMap<object, string>();
    type Runtime = { app: App; signature: string; call: Call; stubs: StubIdentity; lock: ReturnType<typeof bundleHost.localLock>; writer: boolean };
    let runtime: Runtime | undefined;
    function current(call: Call) {
        return call.conversationEnabled(call.conversationId) ? call.currentScopes() : [];
    }
    // Serialize changes to the group catalog with calls that still use its connections.
    let pending = Promise.resolve();
    function serial<T>(action: () => Promise<T>) {
        const result = pending.then(action);
        pending = result.then(() => {}, () => {});
        return result;
    }
    function signature(owners: OwnerScope[], surface: Call['surface']) {
        return digestOf({ surface, combine: kit.copySettings(folder).combine, owners: owners.map(o => [o.name, o.servers, o.skipped]) });
    }
    async function clear() {
        if (!runtime) return;
        const prior = runtime;
        runtime = undefined;
        try {
            if (prior.writer) syncStubs(root, [], new Set(), prior.stubs);
        } finally {
            prior.lock.release();
            await prior.app.stop();
        }
    }
    return {
        version: VERSION, instructions: 'List skills from participating plugins with list_skills. Use load_skill with the listed server and URI. Read supporting files with read_skill_file and list_skill_directory.',
        handlers(_publisher, owners) {
            const store = new Store(dir, Date.now, identity);
            const rules: Record<string, Handler> = {};
            for (const { name } of specs) rules[name] = async (args, input) => {
                const surface = bundleHost.surfaceOf(input.transcriptPath);
                const source = bundleTable(owners, surface);
                const verdict = name === 'list_skills'
                    ? { pass: 'List skills from the participating plugins.', digest: bundleHost.callDigest(name, args) }
                    : await handlers(process.env, store, { serverName, client, table: () => source.table,
                        fingerprint: source.fingerprint, publisher: server => source.sourceOf(server)?.owner })[name]!(args, input);
                return 'deny' in verdict ? verdict : { ...verdict, meta: { surface },
                    digest: digestOf({ name, args, operation: verdict.digest }) };
            };
            return rules;
        },
        ticketDigest(name, args, owners) {
            const source = bundleTable(owners);
            let operation = bundleHost.callDigest(name, args);
            if (name !== 'list_skills') {
                const server = String(args.server), cfg = source.table.servers[server];
                if (!cfg) return 'unavailable';
                const fingerprint = source.fingerprint(server, cfg);
                try {
                    operation = name === 'load_skill'
                        ? entryDigest(server, preparedEntry(dir, server, String(args.uri), fingerprint), fingerprint)
                        : readDigest(name, args, fingerprint);
                } catch { return 'unavailable'; }
            }
            // The kit passes this same argument object to serveOwners only after redeeming its ticket.
            accepted.set(args, operation);
            return digestOf({ name, args, operation });
        },
        serveOwners(_owners, call) {
            return serial(async () => {
                const owners = current(call), digest = accepted.get(call.args);
                if (!owners.length || !digest) return { isError: true, text: 'This Skills call is no longer available.' };
                const stamp = signature(owners, call.surface), id = call.conversationId;
                if (runtime?.signature !== stamp) {
                    await clear();
                    const source = bundleTable(owners, call.surface);
                    const active = () => runtime && signature(current(runtime.call), runtime.call.surface) === stamp;
                    const liveTable = () => active() ? source.table : bundleTable([]).table;
                    const group = kit.copySettings(folder).combine ? 'shared' : 'plugin-' + owner;
                    const lock = bundleHost.localLock(join(dirname(dirname(dir)), 'stub-writers', group), 'Skills stub writer');
                    const stubs: StubIdentity = { plugin: owner, server: serverName, prefix: 'skills-copy-' + digestOf(group).slice(0, 12) };
                    const app = new App({ env: process.env, store: new Store(dir, Date.now, identity), table: liveTable,
                        client, serverName, fingerprint: source.fingerprint, stubRoot: root,
                        stubs: { ...stubs, canWrite: () => !!runtime?.writer && !!active() },
                        heldName: label => { const s = source.sourceOf(label)!; return s.owner + '_' + s.name; } });
                    runtime = { app, signature: stamp, call, lock, stubs, writer: false };
                } else runtime.call = call;
                if (!runtime.writer) runtime.writer = runtime.lock.claim(owner).owner;
                const result = await runtime.app.call(call.name, call.args, { conversationId: id, digest });
                if (signature(current(call), call.surface) === stamp) return result;
                await clear();
                return { isError: true, text: 'The participating Skills servers changed during this call.' };
            });
        },
        background: {
            owners: () => runtime ? [owner] : [],
            tick: () => void serial(async () => {
                if (runtime && signature(current(runtime.call), runtime.call.surface) !== runtime.signature) await clear();
            }).catch(() => {}),
            stop: () => serial(clear)
        }
    };
}

async function run(entry: string, argv: string[]) {
    if (kit.isChoice(entry, argv)) return kit.setChoice(entry, argv);
    if (argv[0] !== flag) return;
    const location = kit.choiceLocation(entry);
    if (!location?.installed) return kit.run(entry, argv, {
        version: VERSION, instructions: '', handlers: () => ({}),
        serveOwners: async () => ({ text: 'Skills is unavailable.', isError: true })
    });
    const owner = location.owner, dir = join(location.base, 'owners', owner);
    const service = skillsService(owner, dir, dirname(entry));
    if (argv.includes('--hook') && argv.includes('resource')) {
        const parent = hostProcess(), input = await bundleHost.readHookInput() as HookInput;
        const view = kit.bundleView(entry, parent.attended || bundleHost.surfaceOf(input?.transcriptPath) === 'app', process.env, parent.pid);
        const id = bundleHost.conversationId(input?.conversationId);
        // The kit records workspace takeovers before the host's native resource-read check.
        await kit.hook(service, view, 'gate', input, parent.attended, async () => {});
        const eligible = id && view?.self.permitted && !existsSync(join(view.base, 'workspace-full', id));
        const output = eligible && input?.toolCall?.name === 'read_resource' && existsSync(join(dir, 'held'))
            ? crossServerRead(input, new Store(dir), process.env, () => bundleTable(view.copies.filter(c => c.permitted &&
                (c.owner === owner || c.combine && view.self.combine)).map(c => ownerScope(view, c))).table) : undefined;
        process.stdout.write(JSON.stringify(output ?? LET_BE) + '\n');
        return;
    }
    return kit.run(entry, argv, service);
}

const entry = fileURLToPath(import.meta.url);
if (entry === process.argv[1]) await run(entry, process.argv.slice(2));

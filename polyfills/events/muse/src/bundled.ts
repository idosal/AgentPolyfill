import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { CallResult, ToolSpec } from '../../codex/src/mcp-server.ts';
import { bundleResults } from '../../codex/src/bundle-results.ts';
import { withPluginRelay } from '../../core/src/relay.ts';
import { runMuseBundle, type OwnerScope, type Service } from './bundle-host.ts';
import { eventsCopy } from './bundle-family.ts';
import { TOOLS } from '../../codex/src/words.ts';
import { hookOutput } from './bundle-hooks.ts';
import { choicePermits } from './bundle-policy.ts';
import { inbox } from './inbox.ts';
import { monitorTools } from './monitor-tools.ts';

type Json = Record<string, unknown>;
const file = fileURLToPath(import.meta.url);
const failure = (text: string) => ({ text, isError: true });

function runPublisher(member: OwnerScope) {
    const table = { servers: member.servers, skipped: member.skipped ?? {}, pluginNames: Object.keys(member.servers) };
    const recurring = inbox(process.env, member.state, table);
    const monitor = monitorTools(process.env, member.state, table);
    const port = parentPort!;
    port.postMessage({ tools: [...recurring.api.tools(), ...monitor.tools.map(({ run, ...spec }) => spec)] });
    port.on('message', async ({ id, name, args }: { id: number; name: string; args: Json }) => {
        if (name === 'close') {
            monitor.close();
            await recurring.stop();
            port.close();
            return;
        }
        let result;
        try {
            const tool = monitor.tools.find((t) => t.name === name);
            result = tool
                ? await tool.run(args, {
                      canElicit: false,
                      elicit: async () => ({ action: 'cancel' }),
                      meta: {},
                      protocol: '2025-06-18'
                  })
                : await recurring.api.call(name, args, {});
        } catch {
            result = failure('Events could not complete this call.');
        }
        port.postMessage({ id, result });
    });
}

function publisher(member: OwnerScope) {
    const data = member.dataDir;
    const env = {
        ...withPluginRelay(process.env, member.folder, member.owner),
        MUSE_PLUGIN_ID: member.owner,
        MUSE_PLUGIN_ROOT: member.root,
        PLUGIN_ROOT: member.root,
        CLAUDE_PLUGIN_ROOT: member.root,
        MUSE_PLUGIN_DATA_DIR: data,
        PLUGIN_DATA: data,
        CLAUDE_PLUGIN_DATA: data
    };
    const worker = new Worker(new URL(import.meta.url), { workerData: member, env });
    let id = 0,
        stopped = false;
    const pending = new Map<number, (r: CallResult) => void>();
    let resolveTools: (tools: ToolSpec[]) => void;
    const ready = new Promise<ToolSpec[]>((resolve) => {
        resolveTools = resolve;
    });
    const unavailable = failure('Events is unavailable for ' + member.owner + '.');
    const ended = () => {
        stopped = true;
        resolveTools([]);
        for (const resolve of pending.values()) resolve(unavailable);
        pending.clear();
    };
    worker.on('message', (m) => {
        if (m.tools) resolveTools(m.tools);
        else {
            pending.get(m.id)?.(m.result);
            pending.delete(m.id);
        }
    });
    worker.on('error', ended);
    const exit = new Promise<void>((resolve) =>
        worker.once('exit', () => {
            ended();
            resolve();
        })
    );
    let closing = false;
    function close() {
        if (!closing && !stopped) worker.postMessage({ name: 'close' });
        closing = true;
        return exit;
    }
    const permitted = () => choicePermits(member.state, member.ask);
    const check = setInterval(() => {
        if (!permitted()) void close();
    }, 500).unref();
    void exit.then(() => clearInterval(check));
    return {
        member,
        ready,
        close,
        exit,
        active: () => !stopped && !closing,
        call(name: string, args: Json): Promise<CallResult> {
            if (stopped || closing || !permitted()) return Promise.resolve(unavailable);
            const key = ++id;
            return new Promise((resolve) => {
                pending.set(key, resolve);
                worker.postMessage({ id: key, name, args });
            });
        }
    };
}

async function serveOwners(members: OwnerScope[], _session: string, release: (owner: string) => Promise<void>): Promise<Service> {
    const owners = members.map(m => m.owner);
    const clients = members.map(publisher);
    const releases = clients.map(c => c.exit.then(() => release(c.member.owner)));
    async function close() {
        await Promise.all(clients.map(c => c.close()));
        await Promise.allSettled(releases);
    }
    const lists = await Promise.all(clients.map((c) => c.ready));
    const sources = clients.flatMap((c) => Object.keys(c.member.servers));
    const specs = new Map<string, ToolSpec>();
    for (const list of lists)
        for (const spec of list) {
            const schema = spec.inputSchema;
            const fields = {
                ...(schema.properties as Json),
                plugin: { type: 'string', enum: owners, description: 'The declaring plugin.' }
            };
            if ('source' in fields) Object.assign(fields, { source: { type: 'string', enum: sources } });
            specs.set(spec.name, { ...spec, inputSchema: { ...schema, properties: fields } });
        }
    return {
        tools: () => [...specs.values()],
        close,
        instructions:
            'Recurring notices accompany the next prompt. For an idle alert, use prepare_watch, attach muse.monitor to its ws, then call read_notice with the declaring plugin. If Muse denies shell execution, tell the person the watch cannot wake this session and to start Muse without --disable-shell. Only show a typed approval phrase after the monitor connects. Report the event after the monitor wakes. Use plugin with event and watch IDs.',
        async call(tool, args) {
            if (!specs.has(tool)) return failure('Unknown Events tool.');
            let targets = clients.filter((c) => args.plugin === undefined || args.plugin === c.member.owner);
            const source = args.source ?? args.server;
            if (source !== undefined)
                targets = targets.filter((c) => typeof source === 'string' && Object.hasOwn(c.member.servers, source));
            if (!targets.length) return failure('Unknown declaring plugin or server.');
            if (targets.length > 1 && !['list_event_types', 'list_watches', 'recent_events'].includes(tool))
                return failure('Supply the declaring plugin with this call: ' + owners.join(', '));
            if (targets.length > 1) targets = targets.filter(c => c.active());
            if (!targets.length) return failure('Events has no active publishers.');
            const rows = await Promise.all(targets.map(async (c) => ({ plugin: c.member.owner, ...(await c.call(tool, args)) })));
            return bundleResults(tool, rows);
        }
    };
}

export async function runBundle() {
    if (!isMainThread) return runPublisher(workerData);
    await runMuseBundle(eventsCopy.family, {
        ...eventsCopy.options,
        executable: file,
        tools: [...TOOLS.map(t => t.name), 'list_events', 'wait_for_event', 'prepare_watch', 'read_notice', 'stop_watch'],
        serve: serveOwners,
        hook: hookOutput
    });
}

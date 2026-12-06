import { readFileSync, writeSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { serve, type CallResult, type ToolSpec } from '../../codex/src/mcp-server.ts';
import { bundleResults } from '../../codex/src/bundle-results.ts';
import { inventory, type Member } from './bundle-inventory.ts';
import { bundleClaims } from './bundle-claims.ts';
import { hookOutput } from './bundle-hooks.ts';
import { bundleChoice, choicePermits, helpNotice } from './bundle-policy.ts';
import { inbox } from './inbox.ts';
import { monitorTools } from './monitor-tools.ts';
import { VERSION } from './version.ts';

type Json = Record<string, unknown>;
const file = fileURLToPath(import.meta.url);
const actions = new Map([
    ['--prompt', 'UserPromptSubmit'],
    ['--stop', 'Stop'],
    ['--question', 'PostToolUse']
]);
const failure = (text: string) => ({ text, isError: true });

function runPublisher(member: Member) {
    const recurring = inbox(process.env, member.base, member.table);
    const monitor = monitorTools(process.env, member.base, member.table);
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

function publisher(member: Member) {
    const data = dirname(member.base);
    const env = {
        ...process.env,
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
    const permitted = () => choicePermits(member.base, member.ask);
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

export async function runBundle() {
    if (!isMainThread) return runPublisher(workerData);
    const argv = process.argv.slice(2);
    const event = actions.get(argv[1]);
    function usageError() {
        writeSync(2, 'This Events command needs a Muse Code session and its startup arguments. In Muse Code, type events help.\n');
        process.exit(1);
    }
    if (!process.env.MUSE_PLUGIN_ID || !argv[0]?.startsWith('--events=') || argv.length !== (event ? 2 : 1) ||
        (basename(process.argv[1] ?? '') === 'events-prompt.mjs' && event !== 'UserPromptSubmit')) return usageError();
    if (argv[0] !== '--events=' + VERSION) {
        // Older hook commands may also omit the flag that silences Node's SQLite warning.
        if (event && process.env.MUSE_SESSION_ID) process.exit(0);
        return usageError();
    }
    let input: Json = {};
    if (event) {
        try {
            input = JSON.parse(readFileSync(0, 'utf8'));
        } catch {
            return usageError();
        }
        if (!input || typeof input !== 'object' || Array.isArray(input)) return usageError();
        if (input.hook_event_name !== event || !process.env.MUSE_SESSION_ID || input.session_id !== process.env.MUSE_SESSION_ID)
            return;
        const prefix = ('plugin:' + process.env.MUSE_PLUGIN_ID + ':events-copy').replace(/[^a-zA-Z0-9_]/g, '_');
        if (event === 'PostToolUse' && input.tool_name !== 'mcp__' + prefix + '__read_notice') return;
    }
    let view;
    try {
        view = inventory(process.env, file);
    } catch {
        /* An unknown host profile cannot authorize service. */
    }
    const name = (process.env.MUSE_PLUGIN_ID || 'plugin') + '-events';
    const quiet = () =>
        serve({
            name,
            title: name,
            version: VERSION,
            instructions: '',
            tools: () => [],
            endAfterList: true,
            call: async () => failure('Events is inactive.'),
            onClose: () => process.exit(0)
        });
    if (!view) {
        if (!event) quiet();
        return;
    }
    const { self, session, members } = view;
    if (event === 'UserPromptSubmit' && process.env.MUSE_THREAD_ID === session && view.interactive) {
        if (String(input.prompt ?? '').trim().toLowerCase() === 'events help') {
            // Muse clips status notices to one terminal line. A requested explanation wraps in the transcript.
            if (members.some(m => m.owner < self.owner)) return;
            const reason = members.map(m => helpNotice(m.owner, m.permitted)).join('\n\n');
            process.stdout.write(JSON.stringify({ decision: 'block', reason }));
            return;
        }
        const notice = bundleChoice(
            self.base,
            self.owner,
            String(input.prompt ?? ''),
            view.interactive,
            members.map(m => m.owner),
            self.ask
        );
        if (notice) {
            process.stdout.write(JSON.stringify(notice));
            return;
        }
    }
    // A leader whose own permission was withdrawn still hands over the other owners' notices
    // until Muse reloads its tool catalog. An unanswered copy has no such claims.
    if (!self.permitted && (!event || !view.interactive || !members.some((m) => m.permitted))) {
        if (!event) quiet();
        return;
    }
    const claims = bundleClaims(view);
    if (event) {
        const out = await hookOutput(event, input, session, await claims.held());
        if (out) process.stdout.write(JSON.stringify(out));
        return;
    }
    let owners: string[];
    try { owners = await claims.acquire(); }
    catch { quiet(); return; }
    if (!owners.length) {
        quiet();
        return;
    }
    const clients = members.filter((m) => owners.includes(m.owner)).map(publisher);
    const parent = process.ppid;
    let stopping = false;
    const releases = clients.map(c => c.exit.then(() => claims.release(c.member.owner)));
    for (const release of releases) void release.catch(() => close());
    async function close() {
        if (stopping) return;
        stopping = true;
        setTimeout(() => process.exit(0), 8000).unref();
        await Promise.all(clients.map((c) => c.close()));
        await Promise.allSettled(releases);
        process.exit(0);
    }
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => void close());
    setInterval(() => {
        if (process.ppid !== parent) void close();
    }, 3000).unref();
    const lists = await Promise.all(clients.map((c) => c.ready));
    const sources = clients.flatMap((c) => Object.keys(c.member.table.servers));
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
    serve({
        name,
        title: name,
        version: VERSION,
        tools: () => [...specs.values()],
        onClose: () => void close(),
        instructions:
            'Recurring notices accompany the next prompt. For an idle alert, use prepare_watch, attach muse.monitor to its ws, then call read_notice with the declaring plugin and show its typed approval phrase. Report the event after the monitor wakes. Use plugin with event and watch IDs.',
        async call(tool, args) {
            if (!specs.has(tool)) return failure('Unknown Events tool.');
            let targets = clients.filter((c) => args.plugin === undefined || args.plugin === c.member.owner);
            const source = args.source ?? args.server;
            if (source !== undefined)
                targets = targets.filter((c) => typeof source === 'string' && Object.hasOwn(c.member.table.servers, source));
            if (!targets.length) return failure('Unknown declaring plugin or server.');
            if (targets.length > 1 && !['list_event_types', 'list_watches', 'recent_events'].includes(tool))
                return failure('Supply the declaring plugin with this call: ' + owners.join(', '));
            if (targets.length > 1) targets = targets.filter(c => c.active());
            if (!targets.length) return failure('Events has no active publishers.');
            const rows = await Promise.all(targets.map(async (c) => ({ plugin: c.member.owner, ...(await c.call(tool, args)) })));
            return bundleResults(tool, rows);
        }
    });
}

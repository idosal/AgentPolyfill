import { configureHost } from '../../core/src/host.ts';
import { withPluginRelay } from '../../core/src/relay.ts';
import { LET_BE, readHookInput, revokeConversation, runHook, runStop, stateDir } from '../../../server-cards/antigravity/src/gate.ts';
import { handlers } from './conversation.ts';
import { preInvocation } from './invocation.ts';
import { runSidecar } from './sidecar.ts';
import { logger, runServer } from './server.ts';
import { settings } from './settings.ts';
import { ANTIGRAVITY, BUNDLE_FLAG, SERVER, TOOLS } from './words.ts';

import { bundled, setChoice } from './bundle-main.ts';
import { fileURLToPath } from 'node:url';
import { eventsBundle } from './events-bundle.ts';
export { publisherRuntime } from './bundle-main.ts';

if (!new URL(import.meta.url).searchParams.has('publisher')) await main();

async function main() {
    configureHost(ANTIGRAVITY);
    const argv = process.argv.slice(2);
    const manual = eventsBundle.isChoice(fileURLToPath(import.meta.url), argv);
    const hook = !manual && argv.includes('--hook');
    const mode = hook ? argv[argv.indexOf('--hook') + 1] : undefined;
    if (hook) process.stdout.on('error', () => { process.exitCode = 0; });
    const emit = (out: Record<string, unknown>) => new Promise<void>((resolve, reject) => {
        process.stdout.write(`${JSON.stringify(out)}\n`, e => e ? reject(e) : resolve());
    });
    /** The state folder and settings. A hook opens them only for what is this plugin's (gate.ts). */
    const open = () => { const base = stateDir('mcp-events'); return { base, env: settings(base) }; };
    try {
        if (manual) await setChoice(argv);
        else if (argv.includes(BUNDLE_FLAG)) await bundled(argv,emit);
        else if (mode === 'pre-invocation') {
            const input = await readHookInput();
            let state: ReturnType<typeof open> | undefined;
            try { state = open(); } catch {}
            // No ticket is legitimately waiting at a model call: the step's tool calls have all run.
            const id = input && typeof input === 'object' ? (input as { conversationId?: unknown }).conversationId : undefined;
            if (state && typeof id === 'string' && id) try { revokeConversation(state.base, id); } catch {}
            if (state) await preInvocation(input, state.base, emit, state.env.MCP_EVENTS_OFF === '1');
            else await emit({});
        } else if (mode === 'stop') await runStop(() => stateDir('mcp-events'));
        else if (hook) await runHook({ server: SERVER, tools: TOOLS.map(t => t.name), gate: () => { const s = open(); return { handlers: handlers(s.env.MCP_EVENTS_OFF === '1'), dir: s.base }; } });
        else if (argv.includes('--sidecar')) { const s = open(); await runSidecar(s.base, process.env, logger(s.base)); }
        else { const s = open(); runServer(s.base, withPluginRelay(s.env, undefined), logger(s.base)); }
    } catch {
        // runHook answers for itself; this is only for a failure around it. Another server's call is never denied.
        if (hook) await emit(mode === 'pre-invocation' || mode === 'stop' || mode === 'start' ? {} : { ...LET_BE }).catch(() => {});
        else process.exitCode = 1;
    }
    if (hook) process.exitCode = 0;
}

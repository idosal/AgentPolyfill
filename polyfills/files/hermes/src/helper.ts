// mcp-files for Hermes: the helper, one per Hermes session. The plugin (plugin/__init__.py, in Hermes's gateway)
// starts it with Node and asks it things over the shared bridge (tools/hermes/shared/bridge.ts). What the tools do is
// in ../../core/src/app.ts; the question goes back to the plugin, in parts, which it puts in Hermes's own chooser.

import { Bridge } from '../../../../tools/hermes/shared/bridge.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, PLUGIN, type Answer, type TargetMemory } from '../../core/src/app.ts';
import type { Identity } from '../../core/src/identity.ts';
import { pages } from '../../../tasks/core/src/pages.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';

// The full build omits the bundled command's names and owner inventory.
declare const BUNDLED_FILES: boolean;

const VERSION = '0.2.2';
/**
 * How long a call may take in all: nine minutes for the question, then five for each of the server's answers and ten
 * for a transfer, which the client limits itself. The plugin (CALL_WAIT) waits a minute longer.
 */
const CALL_MS = 29 * 60 * 1000;
/**
 * How much of the question one chooser shows. Hermes's chooser draws the question as one paragraph in a box about 72
 * columns wide; a part of at most 10 lines of 64 stays whole with the choices in a terminal of 80 by 24.
 */
const PAGE = { columns: 64, rows: 10 };

// Python restores the newest targets first using json.dumps (ASCII escapes and ", " separators).
// Reserve the rest of the 4 MiB frame for the RPC envelope and the result traveling back with the history.
const TARGET_BYTES = 1024 * 1024;
class SessionMemory implements TargetMemory {
    #targets: string[] = [];
    get targets(): string[] {
        return this.#targets;
    }
    set targets(newestFirst: string[]) {
        let bytes = 2; // []
        let count = 0;
        for (const target of newestFirst) {
            if (count === 1200 || target.length > TARGET_BYTES - bytes) break;
            // Python escapes DEL and each non-ASCII UTF-16 code unit as six ASCII bytes.
            const quoted = JSON.stringify(target).replace(/[\x7f-\uffff]/g, '\\u0000');
            bytes += quoted.length + (count ? 2 : 0);
            if (bytes > TARGET_BYTES) break;
            count++;
        }
        this.#targets = newestFirst.slice(0, count);
    }
}

let current: { read: string; app: FilesApp } | undefined;
const apps = new Set<FilesApp>();
// What the session's earlier results held stays hidden when its servers change and a new client is made.
const memory = new SessionMemory();
let sequence = 0;
let log: ((s: string) => void) | undefined;

/** The client for the servers and settings the plugin gives now. A call that runs on an earlier one is finished there. */
function appFor(params: Record<string, unknown>): FilesApp {
    const base = String(params.base);
    const table = params.table as ServerTable;
    const env = (params.settings ?? {}) as NodeJS.ProcessEnv;
    const read = JSON.stringify({ base, table, env });
    if (current?.read === read) return current.app;
    if (!BUNDLED_FILES) log ??= openLog(base);
    const given = settings(env, BUNDLED_FILES ? params.identity as Identity & { stateBase: string } : base, log);
    keepSecret(table, given.downloads);
    const app = new FilesApp({
        ...given,
        table,
        host: 'Hermes',
        // A local server is started as Hermes starts one: with the MCP SDK's default environment and its own `env`.
        clientInfo: { name: BUNDLED_FILES ? `${given.identity!.logBaseName}-hermes` : `${PLUGIN}-hermes`, version: VERSION },
        ownCheck: () => "Hermes's own approval of the server's tools doesn't apply to it: this question takes its place.",
        off: env.MCP_FILES_OFF === '1',
        log: BUNDLED_FILES ? given.log : log,
        scrub: (t) => secrets.scrub(t),
        memory
    });
    apps.add(app);
    const old = current?.app;
    current = { read, app };
    void old?.finish().then(() => apps.delete(old));
    return app;
}

const bridge: Bridge = new Bridge(async (method, params): Promise<unknown> => {
    if (method === 'initialize') {
        memory.targets = params.targets as string[];
        return {};
    }
    if (method !== 'call') throw Error(BUNDLED_FILES ? 'Unexpected bundled Files request' : 'Unexpected mcp-files request');
    if (BUNDLED_FILES) {
        const { bundleRequest } = require('./bundle.ts') as typeof import('./bundle.ts');
        params = bundleRequest(params);
    }
    const app = appFor(params.config as Record<string, unknown>);
    const result = await app.call(String(params.tool), params.args as Record<string, unknown>, {
        cwd: typeof params.cwd === 'string' ? params.cwd : undefined, meta: {},
        revision: '2025-11-25',
        signal: AbortSignal.timeout(CALL_MS),
        async ask(message): Promise<Answer> {
            // A secret from the configuration, or one remembered from an earlier result's download, is never shown.
            if (secrets.scrub(message) !== message || app.holdsSecret(message)) return { unavailable: 'the question holds a value that cannot be shown' };
            return (await bridge.request('ask', { id: params.id, pages: pages(message, PAGE.columns, PAGE.rows) }, 9 * 60 * 1000)) as Answer;
        }
    });
    return { ...result, sequence: ++sequence, targets: memory.targets };
});
bridge.onClose = () => void Promise.allSettled([...apps].map((a) => a.stop())).finally(() => process.exit(0));

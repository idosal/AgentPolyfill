import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../../codex/src/mcp-server.ts';
import { inbox } from './inbox.ts';
import { eventsFamily } from './bundle-family.ts';
import { museStateDir } from './muse.ts';

const owner = process.env.MUSE_PLUGIN_ID;
if ((owner && owner !== eventsFamily.full) || process.argv[2]?.startsWith('--' + eventsFamily.key + '=') ||
    basename(fileURLToPath(import.meta.url)) === eventsFamily.marker) {
    const { runBundle } = await import('./bundled.ts');
    await runBundle();
} else {
    const runtime = inbox(process.env, museStateDir());
    let stopping = false;
    const parent = process.ppid;
    const timer = setInterval(() => { if (process.ppid !== parent) void stop(); }, 5000);
    timer.unref();
    const server = serve({ ...runtime.api, onClose: () => void stop() });
    async function stop() {
        if (stopping) return;
        stopping = true;
        clearInterval(timer);
        server.close();
        setTimeout(() => process.exit(0), 8000).unref();
        await runtime.stop();
        process.exit(0);
    }
    for (const signal of ['SIGTERM','SIGHUP','SIGINT']) process.once(signal, () => void stop());
}

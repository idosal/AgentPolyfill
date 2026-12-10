import { mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { captureAppSnapshot as render } from '../app-snapshot.mjs';
import { appendFileSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import './capture-bubble.mjs';

const dir = process.env.TEST_THUMBNAIL_DIR;
let failed = false;
function trace(event, source, ordinal) {
    appendFileSync(join(dir,'renders.jsonl'), JSON.stringify({event, source, ordinal}) + '\n');
}
mock.module(new URL('../app-snapshot.mjs', import.meta.url), {namedExports:{
    async captureAppSnapshot(app, source, signal) {
        trace('start',source,app.args.ordinal);
        try {
            const deadline = Date.now()+180000;
            while (!signal?.aborted) {
                try { await access(join(dir,'release')); break; } catch (error) {
                    if (error.code !== 'ENOENT' || Date.now() >= deadline) throw error;
                    await wait(50);
                }
            }
            if (signal?.aborted) return;
            if (app.args.ordinal === 12 && !failed && process.env.TEST_BROWSER_RETRY) {
                failed = true;
                throw Error('Fixture browser startup interrupted');
            }
            if (process.env.TEST_RENDER_ORIGINAL) return await render(app,source,signal);
            return {mimeType:'image/png', data:'c25hcHNob3Q='};
        } finally { trace('finish',source,app.args.ordinal); }
    },
}});

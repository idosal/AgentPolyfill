import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {runViewer} from './lifecycle.mjs';

export default function discordApps(pi: ExtensionAPI) {
  let stop: (() => Promise<void>) | undefined;
  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode === 'tui' && !stop) stop = runViewer('pi', text => ctx.ui.notify(text, 'warning'));
  });
  pi.on('session_shutdown', async () => { await stop?.(); stop = undefined; });
}

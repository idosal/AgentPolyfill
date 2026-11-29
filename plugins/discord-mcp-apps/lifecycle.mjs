import {spawn} from 'node:child_process';
import {isAbsolute, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {connect, credential, readConnection} from './connection.mjs';
import {configuredGateway, existingGuide} from './deployment.mjs';
import {withoutSecrets} from './credentials.mjs';
import {fileURLToPath} from 'node:url';
import {runtimeDirectory} from './runtime.mjs';

// Both plugin hosts and Pi use the same worker, bound to the owning agent.
export function runViewer(host, report = text => console.error(text)) {
  let stopped = false, child, timer, retryMs = 2000;
  function schedule(ms) {
    if (!stopped) { timer = setTimeout(start, ms); timer.unref(); }
  }
  async function start() {
    if (stopped || process.env.AGENTPOLYFILL_DISCORD_SESSION === '1') return;
    try {
      let connection = await readConnection(host);
      if (await configuredGateway(host)) { report(existingGuide('custom')); schedule(60000); return; }
      if (!connection && host === 'claude-code' && isAbsolute(process.env.AGENTPOLYFILL_DISCORD_HOST_PROJECT || '')
        && process.env.AGENTPOLYFILL_DISCORD_HOST_TOKEN && !process.env.AGENTPOLYFILL_DISCORD_HOST_TOKEN.startsWith('${')) {
        ({config:connection} = await connect(host, process.env.AGENTPOLYFILL_DISCORD_HOST_PROJECT, {source:'host'}));
      }
      if (!connection) { schedule(5000); return; }
      const runtime = await runtimeDirectory();
      const secret = await credential(connection);
      if (stopped) return;
      const env = {...withoutSecrets(),
        DISCORD_ACTIVITY_PORT: String(connection.port), AGENTPOLYFILL_DISCORD_LIFECYCLE: '1'};
      child = spawn(process.execPath, [fileURLToPath(new URL('./worker.mjs',import.meta.url)), join(runtime,'start.mjs'), host], {
        cwd: connection.project, env, detached: process.platform !== 'win32', stdio: ['ignore','ignore','inherit','ipc']
      });
      child.on('message', message => { if (message === 'discord-ready') retryMs = 2000; });
      child.once('error', () => report('The Discord viewer could not start in the connected project.'));
      child.send({token:secret, application:connection.application}, () => {});
      child.once('close', () => {
        child = undefined;
        if (!stopped) {
          report('The Discord viewer stopped. Check the bot connection and whether another gateway is active.');
          schedule(retryMs); retryMs = Math.min(60000, retryMs * 2);
        }
      });
    } catch (error) { report(error.message); schedule(30000); }
  }
  void start();
  return async function stop() {
    stopped = true; clearTimeout(timer);
    const worker = child;
    if (!worker || worker.exitCode !== null || worker.signalCode) return;
    const closed = new Promise(ok => worker.once('close', ok));
    if (worker.connected) worker.disconnect();
    const timeout = new AbortController();
    try {
      await Promise.race([closed, delay(8000, undefined, {signal: timeout.signal}).then(() => worker.kill('SIGTERM'))]);
    } finally { timeout.abort(); }
  };
}

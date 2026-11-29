import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {validToken} from './credentials.mjs';

const [, , entry, host] = process.argv;
const abort = new AbortController();
process.once('disconnect', () => abort.abort());
if (!process.connected) throw Error('The owning agent session has closed.');
const [{token,application}] = await once(process, 'message', {signal:abort.signal});
validToken(token);
if (application) {
  const res = await fetch('https://discord.com/api/v10/oauth2/applications/@me',{headers:{Authorization:'Bot '+token},redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(8000)])});
  if (!res.ok || (await res.json()).id !== application) throw Error('The credential no longer identifies the paired bot. Reconnect the intended application.');
}
abort.signal.throwIfAborted();
// The pinned engine consumes and removes this variable before starting any
// installers, renderers or agent subprocesses. It never appears in exec argv/env.
process.env.DISCORD_BOT_TOKEN = token;
process.argv = [process.execPath, entry, host];
await import(pathToFileURL(entry));

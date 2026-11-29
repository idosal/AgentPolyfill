import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {runtimeDirectory} from './runtime.mjs';
import {withoutSecrets} from './credentials.mjs';

export async function attachDiscordApps({client, host, channels = {}, port = 8787, signal}) {
  if (!client?.isReady() || !client.token) throw Error('Attach the connected Discord client from your existing gateway.');
  const runtime = await runtimeDirectory();
  await promisify(execFile)(process.execPath, [join(runtime,'prepare.mjs')], {cwd:runtime,env:withoutSecrets()});
  const {startBot} = await import(pathToFileURL(join(runtime, 'runtime/apps/discord/native/bot.mjs')));
  return startBot({host, token:client.token, channels, port, signal, existingClient:client});
}

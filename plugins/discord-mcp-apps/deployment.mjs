import {createHash} from 'node:crypto';
import {readFile, access} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runtimeDirectory} from './runtime.mjs';

export async function inspectBot(token) {
  const runtime = await runtimeDirectory();
  const {inspectDeployment} = await import(pathToFileURL(join(runtime,'setup.mjs')));
  const viewer = await readFile(join(runtime,'runtime/apps/discord/dist/activity.js'));
  return inspectDeployment(token, createHash('sha256').update(viewer).digest('hex'));
}
export async function configuredGateway(host) {
  if (host !== 'claude-code') return false;
  const dirs = process.env.DISCORD_STATE_DIR ? [process.env.DISCORD_STATE_DIR] :
    [join(homedir(),'.claude','channels/discord'), ...(process.env.CLAUDE_CONFIG_DIR ? [join(process.env.CLAUDE_CONFIG_DIR,'channels/discord')] : [])];
  for (const dir of new Set(dirs)) {
    try { await access(join(dir,'.env')); return true; }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  return false;
}
export function existingGuide(kind) {
  if (kind === 'hermes') return 'Use the Hermes Discord Apps plugin inside your running gateway. It reuses its credential and conversation. See the Existing bots section of the install guide.';
  return 'Keep your running bot. A discord.js gateway with a completed MCP tool-result hook can attach gateway.mjs using its connected client. If the connector has no such hook, it needs an adapter before apps can appear in its existing conversation.';
}
export async function localViewer(config) {
  try {
    const reply = await fetch('http://127.0.0.1:'+config.port+'/config',{redirect:'error',signal:AbortSignal.timeout(2000)});
    const value = await reply.json();
    return reply.ok && value.app === config.application && value.componentLaunch === true;
  } catch { return false; }
}
// Native Claude settings are available only to the plugin process. A status
// command can still check the exact published viewer using the saved bot ID.
export async function publicReport(id) {
  const runtime = await runtimeDirectory();
  const expected = await readFile(join(runtime,'runtime/apps/discord/dist/activity.js'));
  let mappedViewer = 'unconfirmed';
  try {
    const res = await fetch('https://'+id+'.discordsays.com/activity.js',{redirect:'error',signal:AbortSignal.timeout(8000)});
    if (res.ok) {
      let bytes = 0;
      const hash = createHash('sha256');
      for await (const chunk of res.body) {
        bytes += chunk.length;
        if (bytes > expected.length) break;
        hash.update(chunk);
      }
      mappedViewer = bytes === expected.length && hash.digest('hex') === createHash('sha256').update(expected).digest('hex') ? 'matches this build' : 'different build';
    }
  } catch {}
  return {application:id, activity:null, mappedViewer, portal:'https://discord.com/developers/applications/'+id};
}
export function describe(report, config, listening) {
  const portal = report.portal;
  const lines = ['Discord bot '+report.application+' · '+config.project];
  if (report.activity !== true) lines.push((report.activity === false ? 'Enable Activities in ' : 'Confirm Activities are enabled in ')+portal+'/embedded');
  if (!listening) lines.push('Start the agent in your selected project and wait for the viewer on 127.0.0.1:'+config.port+'.');
  if (report.mappedViewer !== 'matches this build') lines.push('Map / to your stable HTTPS hostname at '+portal+'/embedded/url-mappings. Forward HTTP and WebSockets to 127.0.0.1:'+config.port+'.');
  if (report.activity !== false && listening && report.mappedViewer === 'matches this build') lines.push('Viewer checks passed. Open the bot profile at https://discord.com/users/'+report.application+', choose Message, ask for an app and tap Open app.');
  lines.push('For Android, enable Android under Supported Platforms in '+portal+'/embedded. Confirm by opening and interacting with the app on your phone.');
  lines.push('Channel readers can see mirrored previews. New connections use owner DMs by default.');
  return lines.join('\n');
}

import {isAbsolute} from 'node:path';
import {connect, credential, readConnection} from './connection.mjs';
import {promptToken} from './credentials.mjs';
import {configuredGateway, describe, existingGuide, inspectBot, localViewer, publicReport} from './deployment.mjs';

const [host, action, project, port, ...rest] = process.argv.slice(2);
try {
  if (!['codex','claude-code','pi'].includes(host) || rest.length) throw Error('Choose codex, claude-code, or pi. Use --status, --existing, --secure, --env, or a private token-file path.');
  if (action === '--existing') {
    console.log(existingGuide(project));
  } else if (action === '--https') {
    const hostname = project?.toLowerCase();
    if (!hostname || hostname.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostname)) throw Error('Supply only the HTTPS hostname you control.');
    const saved = await readConnection(host);
    const listen = saved?.port || 8787;
    console.log('For Caddy on the agent machine, use this site block:\n\n'+hostname+' {\n  reverse_proxy 127.0.0.1:'+listen+'\n}\n\nPoint DNS at your server. In Discord map / to '+hostname+'.');
    if (saved?.application) console.log('https://discord.com/developers/applications/'+saved.application+'/embedded/url-mappings');
  } else if (action === '--status' || !action) {
    const saved = await readConnection(host);
    if (!saved) {
      if (await configuredGateway(host)) console.log(existingGuide('custom'));
      else console.log('If this bot already answers in Discord, select its existing gateway. For a new personal gateway, use --secure in your terminal, --env with a service-managed credential, or a private token-file path.');
    } else {
      const report = saved.source === 'host' && !process.env.AGENTPOLYFILL_DISCORD_HOST_TOKEN
        ? await publicReport(saved.application) : await inspectBot(await credential(saved));
      if (saved.application && saved.application !== report.application) throw Error('The credential identifies a different bot. Restore the original credential.');
      console.log(describe(report, saved, await localViewer({...saved, application:report.application})));
    }
  } else {
    if (action.startsWith('--') && !['--secure','--env'].includes(action)) throw Error('Unknown connection option.');
    if (await configuredGateway(host)) throw Error(existingGuide('custom'));
    if (project && !isAbsolute(project)) throw Error('Select the absolute directory of the project your bot should use.');
    const selection = action === '--secure' ? {source:'vault'} : action === '--env' ? {source:'environment'} : {source:'file', tokenFile:action};
    const secret = action === '--secure' ? await promptToken() : undefined;
    const {config,report} = await connect(host, project || process.cwd(), selection, port === undefined ? 8787 : Number(port), secret);
    console.log('Paired the bot to this project. Run --status after the viewer starts.');
    console.log(describe(report, config, await localViewer(config)));
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }

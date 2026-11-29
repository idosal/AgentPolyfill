import {link, mkdtemp, readFile, realpath, rm, stat, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, isAbsolute, join, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import {privateDirectory, runtimeDirectory} from './runtime.mjs';
import {validToken, vaultRead, vaultSave} from './credentials.mjs';
import {inspectBot} from './deployment.mjs';

export function connectionFile(host) {
  const profiles = {
    codex: process.env.CODEX_HOME || join(homedir(), '.codex'),
    'claude-code': process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
    pi: process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent')
  };
  if (!Object.hasOwn(profiles, host)) throw Error('Choose codex, claude-code, or pi.');
  return join(resolve(profiles[host]), 'discord-mcp-apps', 'connection.json');
}

export async function readConnection(host) {
  const file = connectionFile(host);
  try {
    const config = JSON.parse(await readFile(file, 'utf8'));
    const source = config.source || 'file';
    if (!['file','environment','host','vault'].includes(source) || (source === 'host' && host !== 'claude-code')
      || (source === 'file' && (typeof config.tokenFile !== 'string' || !isAbsolute(config.tokenFile)))
      || (config.application !== undefined && !/^[1-9]\d{15,19}$/.test(config.application))
      || (!config.application && source !== 'file') || !isAbsolute(config.project) || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
      throw Error('Invalid Discord MCP Apps connection at ' + file);
    }
    return config;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function credential(config) {
  if (config.source === 'environment') return validToken(process.env.AGENTPOLYFILL_DISCORD_BOT_TOKEN);
  if (config.source === 'host') return validToken(process.env.AGENTPOLYFILL_DISCORD_HOST_TOKEN);
  if (config.source === 'vault') return vaultRead(config.application);
  const tokenFile = config.tokenFile;
  if (typeof tokenFile !== 'string' || !tokenFile.trim() || /^[\w-]{12,}\.[\w-]+\.[\w-]{12,}$/.test(tokenFile.trim())) {
    throw Error('Supply the path to your private bot token file.');
  }
  const {privateToken} = await import(pathToFileURL(join(await runtimeDirectory(), 'setup.mjs')));
  try { return await privateToken(tokenFile); }
  catch (error) {
    if (error.code) throw Error('The private bot token file could not be opened. Check its path and permissions.');
    throw error;
  }
}

export async function connect(host, project, selection, port = 8787, enteredToken) {
  const file = connectionFile(host);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Choose a port from 1 to 65535.');
  const config = {project: await realpath(project), port, source: selection.source};
  if (!(await stat(config.project)).isDirectory()) throw Error('Choose the project directory your agent uses.');
  if (config.source === 'file') {
    if (!selection.tokenFile || /^[\w-]{12,}\.[\w-]+\.[\w-]{12,}$/.test(selection.tokenFile.trim())) throw Error('Supply the path to your private bot token file.');
    config.tokenFile = resolve(selection.tokenFile);
  }
  if (!['file','environment','vault','host'].includes(config.source) || (config.source === 'host' && host !== 'claude-code')) throw Error('Unknown credential source.');
  const token = config.source === 'vault' ? validToken(enteredToken) : await credential(config);
  const report = await inspectBot(token);
  config.application = report.application;
  const saved = await readConnection(host);
  const same = prior => prior && (isDeepStrictEqual(prior, config) || (!prior.source && config.source === 'file' && prior.project === config.project && prior.port === port && prior.tokenFile === config.tokenFile));
  if (saved && !same(saved)) throw Error('This profile already has a different Discord connection at '+file);
  const folder = dirname(file);
  await privateDirectory(folder);
  if (config.source === 'vault') await vaultSave(report.application, token);
  const temp = await mkdtemp(join(folder, '.connect-'));
  try {
    const draft = join(temp, 'connection.json');
    await writeFile(draft, JSON.stringify(config) + '\n', {mode: 0o600});
    try { await link(draft, file); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!same(await readConnection(host))) throw Error('This profile already has a different Discord connection at ' + file);
    }
  } finally { await rm(temp, {recursive: true, force: true}); }
  return {config,report};
}

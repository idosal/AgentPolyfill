import {execFile, spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {promisify} from 'node:util';
import {Writable} from 'node:stream';

const exec = promisify(execFile);
const service = 'org.agentpolyfill.discord-mcp-apps';
export function validToken(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^[\w-]{12,}\.[\w-]+\.[\w-]{12,}$/.test(value)) {
    throw Error('A valid Discord bot credential is required.');
  }
  return value;
}
function account(id) {
  if (!/^[1-9]\d{15,19}$/.test(id)) throw Error('Invalid Discord application identity.');
  return id;
}
export async function promptToken() {
  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    try {
      if (process.platform === 'darwin') {
        const dialog = 'text returned of (display dialog "Save the bot token in the Keychain on this agent machine." with title "Connect Discord" default answer "" with hidden answer)';
        return validToken((await exec('/usr/bin/osascript',['-e',dialog])).stdout.trim());
      }
      if (process.platform === 'linux') return validToken((await exec('/usr/bin/zenity',['--password','--title=Connect Discord'])).stdout.trim());
    } catch {}
    throw Error('Private entry was cancelled or unavailable. Run --secure in a terminal on the agent machine, or use a service-managed credential.');
  }
  process.stderr.write('Discord bot token (hidden): ');
  const muted = new Writable({write(_data, _encoding, done) { done(); }});
  const input = createInterface({input:process.stdin, output:muted, terminal:true, historySize:0});
  try { return validToken((await input.question('')).trim()); }
  finally { input.close(); process.stderr.write('\n'); }
}
export async function vaultRead(id, keychain) {
  const name = account(id);
  try {
    const result = process.platform === 'darwin'
      ? await exec('/usr/bin/security', ['find-generic-password','-s',service,'-a',name,'-w',...(keychain ? [keychain] : [])])
      : await exec('/usr/bin/secret-tool',['lookup','service',service,'account',name]);
    return validToken(result.stdout.trim());
  } catch { throw Error('Unlock the credential store on the agent machine or reconnect using your service manager.'); }
}
export async function vaultSave(id, secret, keychain) {
  const name = account(id), token = validToken(secret);
  const mac = process.platform === 'darwin';
  if (!mac && process.platform !== 'linux') throw Error('Use a host-supplied credential or a private token file on this platform.');
  // The restricted token and numeric account alphabets also delimit the security
  // interactive command. Its stdin is a pipe, never a terminal or process argument.
  if (keychain && !/^\/[A-Za-z0-9_./-]+$/.test(keychain)) throw Error('Invalid isolated keychain path.');
  const child = mac ? spawn('/usr/bin/security',['-i'],{stdio:['pipe','ignore','ignore']})
    : spawn('/usr/bin/secret-tool',['store','--label=Discord MCP Apps','service',service,'account',name],{stdio:['pipe','ignore','ignore']});
  const done = new Promise((ok, fail) => { child.once('error', fail); child.once('close', code => code === 0 ? ok() : fail(Error())); });
  child.stdin.on('error', () => {});
  child.stdin.end(mac ? 'add-generic-password -U -s '+service+' -a '+name+' -w '+token+(keychain ? ' '+keychain : '')+'\n' : token);
  try { await done; if (await vaultRead(name, keychain) !== token) throw Error(); }
  catch { throw Error('Could not save to the OS credential store. Use a running keychain or supply the credential through your service manager.'); }
}
export function withoutSecrets(environment = process.env) {
  const env = {...environment};
  for (const key of ['DISCORD_BOT_TOKEN','DISCORD_APPS_TOKEN_FILE','DISCORD_TOKEN','DISCORD_CLIENT_SECRET','AGENTPOLYFILL_DISCORD_BOT_TOKEN','AGENTPOLYFILL_DISCORD_HOST_TOKEN','CLAUDE_PLUGIN_OPTION_BOTTOKEN']) delete env[key];
  return env;
}

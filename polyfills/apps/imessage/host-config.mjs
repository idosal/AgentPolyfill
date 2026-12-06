// Print one entry for the existing host configuration. Installation stays under operator control.
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import { hostNames } from './portable-channel.mjs';

const [host, socket] = process.argv.slice(2);
if (!hostNames.includes(host) || !socket || !isAbsolute(socket)) {
    console.error('Usage: node host-config.mjs HOST ABSOLUTE_SOCKET\nHosts: ' + hostNames.join(', '));
    process.exit(1);
}
const command = process.execPath;
const args = [fileURLToPath(new URL('host-channel.mjs', import.meta.url)), socket, host];
if (host === 'codex' || host === 't3-codex') {
    console.log('[mcp_servers.messages]\ncommand = ' + JSON.stringify(command) + '\nargs = ' + JSON.stringify(args));
} else if (host === 'opencode') {
    console.log(JSON.stringify({mcp:{messages:{type:'local', command:[command,...args]}}}, null, 2));
} else {
    const entry = {command, args};
    if (host === 'pi') entry.exposure = 'direct';
    if (host === 'copilot') Object.assign(entry, {type:'local', tools:['*']});
    console.log(JSON.stringify({mcpServers:{messages:entry}}, null, 2));
}

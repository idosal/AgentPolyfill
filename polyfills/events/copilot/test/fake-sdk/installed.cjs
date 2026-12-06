// A settings command reads the host inventory outside a session, over a one-request pipe.
const childProcess = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
let binary = 'copilot';
if (process.platform === 'win32') {
    binary = join(process.env.COPILOT_HOME, 'copilot.exe');
    writeFileSync(binary, '');
    process.env.PATH = process.env.COPILOT_HOME + ';' + process.env.PATH;
}
const original = childProcess.execFileSync;
childProcess.execFileSync = (command, args, options) => {
    if (command !== binary || !args.includes('--stdio')) return original(command, args, options);
    const request = JSON.parse(options.input.split('\r\n\r\n')[1]);
    if (request.method !== 'plugins.list') throw Error('Unexpected inventory request');
    const plugins = JSON.parse(readFileSync(process.env.TEST_ROWS));
    const body = JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { plugins } });
    return Buffer.from('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
};
require('node:module').syncBuiltinESMExports();

if (process.env.TEST_NO_SQLITE) {
    const builtin = process.getBuiltinModule;
    process.getBuiltinModule = id => id === 'node:sqlite' ? undefined : builtin(id);
}

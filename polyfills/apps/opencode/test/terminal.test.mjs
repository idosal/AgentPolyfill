// Drives a stock OpenCode 2.5 terminal through session.py: the app opens in the
// session's panel and its calls go through OpenCode, and with MCP Apps off the
// person is told how to turn them on.
import { execFile } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openCodeBin } from '../../../../tools/opencode/harness.ts';

const run = promisify(execFile);
const session = fileURLToPath(new URL('session.py', import.meta.url));
const skip = process.platform === 'win32' && 'The terminal fixture uses a POSIX PTY.';

for (const [scenario, flags] of [['with MCP Apps on', []], ['with MCP Apps off', ['--off']]]) {
    test('a real OpenCode terminal ' + scenario, {skip, timeout:240_000}, async () => {
        const {stdout} = await run('python3', [session, process.execPath, openCodeBin('2.5'), ...flags], {timeout:220_000});
        process.stdout.write(stdout.split('\n').map(line => line && '# ' + line).join('\n'));
    });
}

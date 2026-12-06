import type { Family } from '../../mod/hooks/kit/policy.js';

export async function claimsCli(family: Family, run: () => Promise<unknown>) {
    // Claude Code sends requests on stdin.
    if (process.argv.length !== 2 || process.stdin.isTTY || !process.env.CLAUDE_CODE_SESSION_ID || !process.env.CLAUDE_PLUGIN_DATA) {
        console.error(`This helper needs a request from Claude Code. At the Claude Code prompt, type /<plugin>-${family.key} using your plugin’s name.`);
        process.exitCode = 1;
    } else {
        try {
            await run();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(message.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' '));
            process.exitCode = 1;
        }
    }
}

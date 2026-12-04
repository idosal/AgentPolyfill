import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('Muse hook stays silent on idle, rejects untrusted responses, and wakes once per valid offer', (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'muse-hook-test-'));
    t.after(() => rmSync(temp, { recursive: true, force: true }));
    const url = 'https://muse-worker.example/wake';
    const hook = join(temp, 'hook.sh');
    const runtime = join(temp, 'runtime.sh');
    writeFileSync(hook, readFileSync(new URL('../scripts/muse-hook.sh', import.meta.url), 'utf8').replace('__MUSE_WAKE_URL__', url));
    writeFileSync(runtime, [
        'silent() { printf "silent %s\\n" "$1"; }',
        'wake() { printf "wake %s\\n" "$2"; }'
    ].join('\n'));
    writeFileSync(join(temp, 'curl'), [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '[[ "$1" == --disable && "${*: -1}" == "' + url + '" ]]',
        '[[ " $* " == *" --proto =https "* && " $* " != *" --location "* ]]',
        '[[ " $* " == *" --max-time 22 "* && " $* " == *" --get --data-urlencode wait=${MUSE_WAKE_WAIT:-15} "* ]]',
        'while [[ "$1" != --output ]]; do shift; done',
        'printf "%s" "$MOCK_BODY" > "$2"',
        'printf "%s" "$MOCK_STATUS"'
    ].join('\n'), { mode: 0o700 });

    const run = (status: number, body = '', dryRun = false, wait = '') => {
        const result = spawnSync('bash', [hook], {
            encoding: 'utf8',
            env: {
                ...process.env,
                HOME: temp,
                PATH: temp + ':' + process.env.PATH,
                HATCH_HOOK_RUNTIME: runtime,
                HATCH_HOOK_DRY_RUN: dryRun ? '1' : '0',
                MUSE_WAKE_WAIT: wait,
                MOCK_BODY: body,
                MOCK_STATUS: String(status)
            }
        });
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
    };
    const a = 'a'.repeat(32);
    const b = 'b'.repeat(32);
    const payload = (signal: string) => JSON.stringify({ signal });
    assert.match(run(204), /^silent No MCP Events/);
    assert.match(run(204, '', false, '0'), /^silent No MCP Events/);
    assert.match(run(302, payload(a)), /^silent .*HTTP 302$/);
    assert.match(run(503, payload(a)), /^silent .*HTTP 503$/);
    assert.match(run(200, '{"signal":"invalid"}'), /^silent .*invalid$/);
    assert.match(run(200, JSON.stringify({ signal: a, event: 'unexpected' })), /^silent .*invalid$/);
    assert.equal(run(200, payload(a), true), 'wake ' + payload(a));
    assert.equal(existsSync(join(temp, 'hooks/state/mcp-events', a)), false);
    assert.equal(run(200, payload(a)), 'wake ' + payload(a));
    assert.match(run(200, payload(a)), /^silent .*already seen$/);
    assert.equal(run(200, payload(b)), 'wake ' + payload(b));
});

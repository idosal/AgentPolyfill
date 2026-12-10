import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

test('all includes the five standard plugins and unions explicit Files requests once', () => {
    const home = mkdtempSync(join(tmpdir(), 'muse-install-'));
    try {
        const shim = join(home, 'muse');
        writeFileSync(shim, `#!/usr/bin/env node
            const args = process.argv.slice(2);
            if (process.env.MUSE_TEST_LOG) require('node:fs').appendFileSync(process.env.MUSE_TEST_LOG, JSON.stringify(args) + '\\n');
            if (args[1] === 'list') console.log(JSON.stringify({plugins: []}));
        `);
        chmodSync(shim, 0o755);
        const log = join(home, 'commands');
        const env = { PATH: home + ':' + dirname(process.execPath), HOME: home, XDG_DATA_HOME: join(home, 'data'), XDG_CONFIG_HOME: join(home, 'config'), MUSE_TEST_LOG: log };
        for (const args of [['all'], ['all', 'files', 'skills', 'files']]) {
            writeFileSync(log, '');
            execFileSync(process.execPath, [join(root, 'tools/muse-grok/install-muse.mjs'), ...args, '--approve'], { env, stdio: 'pipe' });
            const calls: string[][] = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
            const expected = ['mcp-server-cards', 'ard-discovery', 'mcp-skill-reference', 'mcp-event-monitor', 'mcp-task-monitor'];
            if (args.includes('files')) expected.push('mcp-files');
            assert.equal(calls.filter(a => a[1] === 'install').length, expected.length);
            assert.deepEqual(calls.filter(a => a[1] === 'approve').map(a => a[2]).sort(), expected.sort());
        }
    } finally { rmSync(home, { recursive: true, force: true }); }
});

test('the Files and recurring Events guides document the named, automatic and empty selection commands', () => {
    for (const [path, feature] of [['polyfills/files/muse/README.md', 'files'], ['site/guide/events.md', 'events']]) {
        const guide = readFileSync(join(root, path), 'utf8');
        const section = feature === 'events' ? guide.split('### In Muse Code\n')[1].split('\n### ')[0] : guide;
        for (const choice of ['--auto', '--clear', '[a-z]+']) {
            assert.match(section, new RegExp('select-muse-sources\\.mjs ' + feature + ' ' + choice + '\\b'), feature + ' ' + choice);
        }
    }
});

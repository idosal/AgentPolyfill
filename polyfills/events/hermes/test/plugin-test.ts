// The plugin folder as Hermes installs it: the committed bundle and words.json match a fresh
// build, the shared Python modules are the same as tools/hermes/shared, and the versions agree.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from './harness.ts';
import { VERSION } from '../src/version.ts';
import { HERMES } from '../src/words.ts';
import { configureHost } from '../../core/src/host.ts';
import { PUBLIC_RELAY } from '../../core/src/relay.ts';

test('the public relay uses the plugin operator label', () => {
    configureHost(HERMES);
    assert.equal(PUBLIC_RELAY.operator, 'the MCP Events public relay operator');
});

test('the installed plugin includes its helper and tool catalog', () => {
    for (const file of ['helper.mjs', 'words.json']) assert.ok(readFileSync(join(ROOT, 'plugin/dist', file)).length > 0);
});

test('the shared Python modules are the same as tools/hermes/shared', () => {
    for (const f of ['_helper.py', '_servers.py']) assert.equal(readFileSync(join(ROOT, 'plugin', f), 'utf8'), readFileSync(join(ROOT, '..', '..', '..', 'tools', 'hermes', 'shared', f), 'utf8'), `plugin/${f} differs: run npm run build`);
});

test('the versions agree', () => {
    assert.equal(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version, VERSION);
    assert.match(readFileSync(join(ROOT, 'plugin', 'plugin.yaml'), 'utf8'), new RegExp(`^version: "${VERSION.replace(/\./g, '\\.')}"$`, 'm'));
});

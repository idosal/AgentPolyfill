import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { antigravityCopy, codexCopy, copilotCopy, museCopy } from '../src/bundle/index.ts';
import { launcherFile } from '../../codex/src/plugin-inventory.ts';

function manifest(host: string) {
    return JSON.parse(readFileSync(new URL('../../' + host + '/bundle-manifest.json', import.meta.url), 'utf8'));
}

test('Codex recognises the declared launcher and agrees with launcherFile on path variants', () => {
    const server = manifest('codex').entry.codexServers['{owner}-events'];
    assert.deepEqual(codexCopy(server), {});
    for (const path of ['helper.js', './helper.js', 'nested/helper.js/', 'lib\\helper.js', 'wrong-helper.js', 12]) {
        const value = { ...server, args: [path, '--bundled'] };
        assert.deepEqual(codexCopy(value), launcherFile(value) === undefined ? undefined : {});
    }
    for (const value of [{ ...server, cwd: './lib' }, { ...server, command: 'bun' },
        { ...server, args: [...server.args, 'extra'] }, { ...server, args: [server.args[0]] },
        { ...server, args: ['lib/helper.mjs', '--bundled'] }]) {
        assert.equal(codexCopy(value), undefined);
    }
});

test('Antigravity extracts the family from a whole bundle argument anywhere in args', () => {
    const server = manifest('antigravity').entry['mcp_config.json'].mcpServers.ev;
    assert.deepEqual(antigravityCopy(server), { key: 'events' });
    assert.deepEqual(antigravityCopy({ args: ['a', '--agentpolyfill-example-key-bundle=2', 'b'] }), { key: 'example-key' });
    for (const flag of ['--agentpolyfill-events-bundled', 'x--agentpolyfill-events-bundle', '--agentpolyfill--bundle', 2]) {
        assert.equal(antigravityCopy({ ...server, args: [server.args[0], flag] }), undefined);
    }
});

test('Muse recognises the declared capability and takes the family from its last argument', () => {
    const entries = manifest('muse').entry.json;
    const cap = entries.find((item: { path: string[] }) => item.path.at(-1) === 'mcpServers').append[0];
    assert.deepEqual(museCopy(cap), { key: 'events' });
    const cmd = ['node', '--no-warnings', 'lib/any-bundle.mjs', '--cards=2.0.0'];
    assert.deepEqual(museCopy({ id: 'publisher-copy', command: cmd }), { key: 'cards' });
    for (const value of [{ ...cap, id: 'events-copy-hook' }, { ...cap, command: [...cmd, '--extra'] },
        { ...cap, command: ['node', 'lib/bundle.mjs', cmd.at(-1)] },
        { ...cap, command: [...cmd.slice(0, -1), '--cards='] }]) {
        assert.equal(museCopy(value), undefined);
    }
});

test('Copilot extension entries are distinct from a server declared under the plugin lib folder', () => {
    const { entry, folder, files } = manifest('copilot');
    assert.equal(entry.json['plugin.json'].extensions, 'extensions/');
    for (const declaration of Object.values(entry.json)) assert.equal(copilotCopy(declaration), undefined);
    const bundle = files.find((file: { to: string }) => file.to === 'bundle.mjs');
    const script = '${PLUGIN_ROOT}/' + folder + '/' + bundle.to;
    const args = [script, '--bundled'];
    assert.deepEqual(copilotCopy({ args }), {});
    assert.deepEqual(copilotCopy({ args: ['--no-warnings', ...args] }), {});
    assert.deepEqual(copilotCopy({ args: ['${PLUGIN_ROOT}/lib/./bundle.mjs', '--bundled'] }), {});
    for (const bad of [[...args, '--extra'], [script, '--bundle'], ['${PLUGIN_ROOT}/library/bundle.mjs', '--bundled'],
        ['${PLUGIN_ROOT}/lib/../other.mjs', '--bundled'], ['${PLUGIN_ROOT}/lib/', '--bundled'],
        ['elsewhere.mjs', script, '--bundled']]) {
        assert.equal(copilotCopy({ args: bad }), undefined);
    }
});

test('malformed declarations do not identify a copy', () => {
    for (const recognise of [codexCopy, antigravityCopy, museCopy, copilotCopy]) {
        for (const value of [null, false, 1, 'node', [], {}, { args: 'x', command: {} }]) {
            assert.equal(recognise(value), undefined);
        }
    }
});

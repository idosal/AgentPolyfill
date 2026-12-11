import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { elect, parseSettings, readList, readSettings } from '../src/bundle/index.ts';

const defaults = { ask: false, combine: true };
const restricted = { ask: true, combine: false };

test('family defaults apply independently to absent flags and absent files', t => {
    const root = mkdtempSync(join(tmpdir(), 'bundle-defaults-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json');
    assert.deepEqual(readSettings(file, { ask: true }), { ask: true, combine: true });
    assert.deepEqual(readSettings(file, { combine: false }), { ask: false, combine: false });
    writeFileSync(file, '{"combine":true}');
    assert.deepEqual(readSettings(file, restricted), { ask: true, combine: true });
    assert.deepEqual(parseSettings({ ask: false }, restricted), { ask: false, combine: false });
    assert.deepEqual(parseSettings(Object.create(null), { ask: true }), { ask: true, combine: true });
    assert.deepEqual(parseSettings(runInNewContext('({})'), restricted), restricted);
});

test('invalid settings ignore family defaults', () => {
    const family = { combine: true, ask: true };
    for (const value of [[], 1, null, new Date(), Object.create({}), Object.create(Object.create(null)),
        { ask: null }, { ask: 1 }, { combine: undefined }]) {
        assert.deepEqual(parseSettings(value, family), restricted);
    }
});

test('author lists preserve order and reject the whole list on any bad entry', t => {
    const root = mkdtempSync(join(tmpdir(), 'bundle-list-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json');
    const read = () => readList(file, 'publishers', 2);
    assert.deepEqual(read(), []);
    const entries = ['🌊'.repeat(2048), 'é'];
    writeFileSync(file, JSON.stringify({ ignored: 3, publishers: entries }));
    assert.deepEqual(read(), entries);
    assert.deepEqual(readList(file, 'other', 2), []);
    for (const publishers of [null, 'one', {}, ['one', 1], ['one', ''], ['one', 'one'], ['a', 'b', 'c'],
        ['one', '🌊'.repeat(2049)], ['one', 'line\nbreak'], ['one', '\x00'], ['one', '\x7f'], ['one', '\u0085']]) {
        writeFileSync(file, JSON.stringify({ publishers }));
        assert.deepEqual(read(), []);
    }
});

test('settings and lists reject the same invalid files', t => {
    const root = mkdtempSync(join(tmpdir(), 'bundle-files-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json');
    const family = { ask: true, combine: true };
    function rejected(path: string) {
        assert.deepEqual(readSettings(path, family), restricted);
        assert.deepEqual(readList(path, 'items', 1), []);
    }
    const json = '{"items":["ok"]}';
    writeFileSync(file, json.padEnd(16_384));
    assert.deepEqual(readList(file, 'items', 1), ['ok']);
    for (const value of [json.padEnd(16_385), '["ok"]', 'null', '{',
        Buffer.concat([Buffer.from('{"items":["'), Buffer.from([0xff]), Buffer.from('"]}')])]) {
        writeFileSync(file, value);
        rejected(file);
    }
    writeFileSync(file, json);
    if (process.getuid && process.getuid() !== 0) {
        chmodSync(file, 0);
        try { rejected(file); }
        finally { chmodSync(file, 0o600); }
    }
    if (process.getuid) {
        const link = join(root, 'link');
        symlinkSync(file, link);
        rejected(link);
        const dangling = join(root, 'dangling');
        symlinkSync(join(root, 'missing'), dangling);
        rejected(dangling);
    }
    rejected(root);
});

test('missing flags default independently and boolean flags keep their values', () => {
    for (const ask of [undefined, false, true]) {
        for (const combine of [undefined, false, true]) {
            const value = { other: 1, ...(ask !== undefined && { ask }), ...(combine !== undefined && { combine }) };
            assert.deepEqual(parseSettings(value), { ask: ask ?? false, combine: combine ?? true });
        }
    }
});

test('only JSON objects with boolean flags can enable combined service', () => {
    for (const value of [null, [], false, 1, 'enabled', undefined, new Date(0)]) {
        assert.deepEqual(parseSettings(value), restricted);
    }
    for (const value of ['true', null, 1, [], {}, undefined]) {
        assert.deepEqual(parseSettings({ ask: value, combine: true }), restricted);
        assert.deepEqual(parseSettings({ ask: false, combine: value }), restricted);
    }
    assert.deepEqual(parseSettings(JSON.parse('{"__proto__":{"ask":true}}')), defaults);
    assert.deepEqual(parseSettings(runInNewContext('JSON.parse("{}")')), defaults);
});

test('bundle.json distinguishes absence, valid settings and unreadable content', t => {
    const root = mkdtempSync(join(tmpdir(), 'bundle-settings-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'bundle.json');
    assert.deepEqual(readSettings(file), defaults);
    for (const contents of ['{}', '{"ask":true}', '{"combine":false}', 'null', '[]', '{"combine":1}']) {
        writeFileSync(file, contents);
        assert.deepEqual(readSettings(file), parseSettings(JSON.parse(contents)));
    }
    writeFileSync(file, '{}'.padEnd(16_384));
    assert.deepEqual(readSettings(file), defaults);
    for (const contents of ['{}'.padEnd(16_385), '', '{', Buffer.from([123, 34, 255, 34, 58, 49, 125])]) {
        writeFileSync(file, contents);
        assert.deepEqual(readSettings(file), restricted);
    }
    writeFileSync(file, '{}');
    if (process.getuid && process.getuid() !== 0) {
        chmodSync(file, 0);
        try { assert.deepEqual(readSettings(file), restricted); }
        finally { chmodSync(file, 0o600); }
    }
    if (process.getuid) {
        symlinkSync(file, join(root, 'link'));
        symlinkSync(join(root, 'absent'), join(root, 'dangling'));
        assert.deepEqual(readSettings(join(root, 'link')), restricted);
        assert.deepEqual(readSettings(join(root, 'dangling')), restricted);
    }
    mkdirSync(join(root, 'directory'));
    assert.deepEqual(readSettings(join(root, 'directory')), restricted);
});

const copy = (owner: string, version: string, combine = true, permitted = true) => ({ owner, version, combine, permitted });

for (const [description, versions, order] of [
    ['numeric minor versions', ['1.9.0', '1.10.0'], [1, 0]],
    ['two equal versions', ['1.0.0', '1.0.0'], [1, 0]],
    ['three equal versions', ['1.0.0', '1.0.0', '1.0.0'], [1, 2, 0]],
    ['release and numeric prereleases', ['1.0.0-rc.10', '1.0.0-rc.2', '1.0.0'], [2, 0, 1]],
    ['prerelease prefixes and text', ['1.0.0-1.a', '1.0.0-alpha', '1.0.0-1'], [1, 0, 2]],
    ['large numbers', ['9007199254740993.0.0', '9007199254740992.0.0'], [0, 1]],
    ['build metadata ties', ['1.0.0+9', '1.0.0+1'], [1, 0]],
    ['bad versions rank last', ['0.0.0-0', 'bad', '1.0.0-01'], [0, 1, 2]],
    ['all bad versions tie', ['01.0.0', '1.2', '0.0.1+'], [1, 2, 0]]
] as [string, string[], number[]][]) {
    test('election orders ' + description, () => {
        const copies = versions.map((v, i) => copy(['sea', 'air', 'land'][i]!, v));
        const combined = order.map(i => copies[i]);
        for (const input of [copies, [...copies].reverse()]) {
            const before = [...input];
            assert.deepEqual(elect(input), { combined, first: combined[0] });
            assert.deepEqual(input, before);
        }
    });
}

test('separate and unpermitted copies can neither join nor lead', () => {
    const eligible = copy('sea', '1.0.0');
    const excluded = [copy('air', '3.0.0', false), copy('land', '2.0.0', true, false)];
    assert.deepEqual(elect([eligible, ...excluded]), { combined: [eligible], first: eligible });
    assert.deepEqual(elect(excluded), { combined: [], first: undefined });
    assert.deepEqual(elect([]), { combined: [], first: undefined });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { defineFamily, familyOff, type Family } from '../src/bundle/index.ts';

const events: Family = {
    id: 'events', key: 'events', label: 'Events', full: 'mcp-events', off: 'MCP_EVENTS_OFF',
    marker: 'mcp-events-codex', askDefault: false, names: { choices: 'bundled-events' }
};

test('a validated family and its state folder names are frozen snapshots', () => {
    const names = { ...events.names };
    const family = defineFamily({ ...events, names });
    names.choices = '../elsewhere';
    assert.deepEqual(family, { ...events, offAliases: [] });
    assert.ok(Object.isFrozen(family));
    assert.ok(Object.isFrozen(family.offAliases));
    assert.ok(Object.isFrozen(family.names));
});

for (const [field, invalid] of Object.entries({
    id: ['', '9tasks', 'Bad', 'a'.repeat(33)], key: ['a.b', 1, 'z'.repeat(33)],
    label: ['', 'Events\n', 'é', 'a'.repeat(33)], full: ['-plugin', 'a/b', 'a'.repeat(65)],
    off: ['1_OFF', 'mcp_off', 'A'.repeat(65)], marker: ['.mcp', 'CAPS', 'x'.repeat(65)],
    askDefault: [1, undefined], names: [null, [], 'claims', new Date(), { state: 1 }, { state: '' },
        { state: '../state' }, { state: '/a' }, { state: 'a/' }, { state: 'a//b' }, { state: 'a\\b' }, { state: 'a..b' }, { state: '\u0085' }],
    offAliases: ['MCP_OFF', [1], ['lower'], ['A', 'B', 'C', 'D', 'E']]
})) {
    test('invalid ' + field + ' is named in the validation error', () => {
        for (const value of invalid) assert.throws(() => defineFamily({ ...events, [field]: value }), new RegExp('\\b' + field + '\\b'));
    });
}

test('a state name can be a relative path of folders', () => {
    assert.equal(defineFamily({ ...events, names: { state: 'mcp-events/bundled' } }).names.state, 'mcp-events/bundled');
});

test('the off switch is read under its name and each alias, and only the value 1 counts', () => {
    const skills = defineFamily({ ...events, off: 'MCP_SKILLS_DISABLED', offAliases: ['MCP_SKILLS_OFF'] });
    assert.deepEqual(skills.offAliases, ['MCP_SKILLS_OFF']);
    assert.equal(familyOff(skills, {}), false);
    assert.equal(familyOff(skills, { MCP_SKILLS_DISABLED: '1' }), true);
    assert.equal(familyOff(skills, { MCP_SKILLS_OFF: '1' }), true);
    assert.equal(familyOff(skills, { MCP_SKILLS_OFF: 'true', MCP_EVENTS_OFF: '1' }), false);
    assert.equal(familyOff(events, { MCP_EVENTS_OFF: '1' }), true);
});

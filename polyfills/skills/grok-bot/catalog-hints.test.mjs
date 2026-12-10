import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogHints } from './catalog-hints.ts';

function fixture(list, budget) {
    const urls = new Map();
    const describe = catalogHints({
        labels: () => [...urls.keys()],
        identity: key => urls.get(key),
        resource: key => urls.get(key)
    }, list, budget);
    return { urls, describe };
}
test('a running reader advertises the new publisher on its next tool listing', async () => {
    let probes = 0;
    const { urls, describe } = fixture(async labels => {
        probes++;
        return labels.map(name => ({ skills: [{ name }, { name: 'invalid. directive' }] }));
    });
    assert.equal(await describe(), '');
    urls.set('kiln', 'https://studio.example/mcp');
    assert.match(await describe(), /studio\.example.*kiln\./);
    assert.doesNotMatch(await describe(), /directive/);
    assert.equal(probes, 1);
    urls.delete('kiln');
    urls.set('loom', 'https://weaver.example/mcp');
    assert.doesNotMatch(await describe(), /studio|kiln/);
    assert.equal(probes, 2);
});
test('a removed publisher cannot contribute a late description', async () => {
    let finish;
    const { urls, describe } = fixture(() => new Promise(ok => { finish = ok; }));
    urls.set('old', 'https://one.example/mcp');
    const pending = describe();
    urls.set('old', 'https://two.example/mcp');
    finish([{ skills: [{ name: 'stale' }] }]);
    assert.equal(await pending, '');
});
test('slow publishers leave discovery available and simultaneous requests share metadata', async () => {
    let probes = 0, finish;
    const { urls, describe } = fixture(() => { probes++; return new Promise(ok => { finish = ok; }); }, 10);
    urls.set('p', 'https://publisher.example/mcp');
    const first = await Promise.all([describe(), describe()]);
    assert.deepEqual(first, [' Connected publishers: publisher.example.', ' Connected publishers: publisher.example.']);
    finish([{ skills: [{ name: 'current' }] }]);
    assert.match(await describe(), /current/);
    assert.equal(probes, 1);
});

// A publisher named in chat must be on the public internet, whatever its name says.
import assert from 'node:assert/strict';
import test from 'node:test';
import { publicHost } from '../src/public-host.ts';

const dns = (table: Record<string, string[]>) => async (host: string) => (table[host] ?? []).map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

test('names that point to private addresses are refused', async () => {
    const lookup = dns({
        'jobs.example.com': ['93.184.216.34', '2606:2800:220:1::1'],
        '10.0.0.5.nip.io': ['10.0.0.5'],
        'metadata.example': ['169.254.169.254'],
        'cgnat.example': ['100.64.1.2'],
        'mixed.example': ['93.184.216.34', '192.168.1.1'],
        'mapped.example': ['::ffff:127.0.0.1'],
        'hexmapped.example': ['::ffff:7f00:1'],
        'ula.example': ['fd00::1'],
    });
    assert.equal(await publicHost('jobs.example.com', lookup), true);
    for (const host of ['10.0.0.5.nip.io', 'metadata.example', 'cgnat.example', 'mixed.example', 'mapped.example', 'hexmapped.example', 'ula.example', 'unknown.example'])
        assert.equal(await publicHost(host, lookup), false, host);
});

test('private names and literal private addresses are refused without a lookup', async () => {
    const lookup = async () => { throw Error('no lookup expected'); };
    for (const host of ['localhost', 'printer.local', 'db.internal', 'nas.home.arpa', '127.0.0.1', '[::1]', '[fe80::1]', '2130706433', '0.0.0.0', '172.16.0.1'])
        assert.equal(await publicHost(host, lookup), false, host);
    assert.equal(await publicHost('8.8.8.8', lookup), true);
});

test('a fake-IP resolver answer is accepted for a name, not as a literal address', async () => {
    // Grok Bot's computer resolves every name to an address in 198.18.0.0/15 and routes by name.
    const lookup = dns({
        'huggingface.co': ['198.18.0.1'],
        'fake-and-private.example': ['198.19.255.254', '10.0.0.5'],
    });
    assert.equal(await publicHost('huggingface.co', lookup), true);
    assert.equal(await publicHost('fake-and-private.example', lookup), false);
    for (const host of ['198.18.0.53', '198.19.0.1', '[::ffff:198.18.0.1]'])
        assert.equal(await publicHost(host, async () => { throw Error('no lookup expected'); }), false, host);
});

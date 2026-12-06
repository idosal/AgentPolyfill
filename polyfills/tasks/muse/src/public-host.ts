// Whether a publisher a user names in chat is on the public internet: its name, and every address
// it resolves to, are outside private, loopback, link-local, shared and reserved ranges. Checked at
// each use, so a name that later points somewhere private is refused then.
//
// Fake-IP resolvers, such as the one on Grok Bot's computer, answer every name with an address in
// 198.18.0.0/15 and route the connection by name, so that answer says nothing about where the name
// points. It is accepted when a name resolves to it; a URL that names such an address is refused.
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const PRIVATE_NAME = /(^|\.)(localhost|local|internal|home\.arpa)$/i;
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const)
    blocked.addSubnet(net, bits, 'ipv4');
// (BlockList also checks an IPv4 address against IPv4-mapped IPv6 ranges, so ::ffff:0:0/96 is left out.)
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const)
    blocked.addSubnet(net, bits, 'ipv6');

const fakeIP = new BlockList();
fakeIP.addSubnet('198.18.0.0', 15, 'ipv4');

type Lookup = (host: string) => Promise<{ address: string; family: number }[]>;
const resolve: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

/** An IPv4-mapped IPv6 address as its IPv4 address, in either form (::ffff:127.0.0.1 or ::ffff:7f00:1). */
function mappedIPv4(address: string): string | undefined {
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
    if (dotted) return dotted;
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
    if (!hex) return undefined;
    const [hi, lo] = [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16)];
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

function publicAddress(address: string, resolved = false): boolean {
    const v4 = mappedIPv4(address) ?? (isIP(address) === 4 ? address : undefined);
    if (v4) return !blocked.check(v4, 'ipv4') || (resolved && fakeIP.check(v4, 'ipv4'));
    return isIP(address) === 6 && !blocked.check(address, 'ipv6');
}

export async function publicHost(hostname: string, lookup: Lookup = resolve): Promise<boolean> {
    const host = hostname.replace(/^\[|\]$/g, '');
    if (!host || PRIVATE_NAME.test(host) || /^\d+$/.test(host)) return false;
    if (isIP(host)) return publicAddress(host);
    const addresses = await lookup(host).catch(() => []);
    return addresses.length > 0 && addresses.every(({ address }) => publicAddress(address, true));
}

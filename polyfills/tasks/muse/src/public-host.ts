// Whether a publisher a user names in chat is on the public internet: its name, and every address
// it resolves to, are outside private, loopback, link-local, shared and reserved ranges. Checked at
// each use, so a name that later points somewhere private is refused then.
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

function publicAddress(address: string): boolean {
    const mapped = mappedIPv4(address);
    if (mapped) return !blocked.check(mapped, 'ipv4');
    const family = isIP(address);
    return family !== 0 && !blocked.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export async function publicHost(hostname: string, lookup: Lookup = resolve): Promise<boolean> {
    const host = hostname.replace(/^\[|\]$/g, '');
    if (!host || PRIVATE_NAME.test(host) || /^\d+$/.test(host)) return false;
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host).catch(() => []);
    return addresses.length > 0 && addresses.every(({ address }) => publicAddress(address));
}
